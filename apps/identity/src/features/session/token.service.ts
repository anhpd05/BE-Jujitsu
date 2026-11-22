import { readFile } from 'node:fs/promises';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AccessTokenVerifier } from '@org/guards/auth.guard';
import {
  ACCOUNT_TYPES,
  JWT_ALG,
  JWT_AUDIENCE,
  JWT_ISSUER,
  ROLE_CODES,
  SUPER_ADMIN,
  type IAccessTokenPayload,
  type AccountType,
  type IPermissionClaim,
  type RoleCode,
} from '@org/guards/auth.model';
import {
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
  importPKCS8,
  importSPKI,
  jwtVerify,
  type CryptoKey,
  type JWK,
} from 'jose';
import { ACCESS_TOKEN_TTL_SECONDS } from '../../common/constants';

export interface IAccessTokenInput {
  sub: string;
  type: AccountType;
  sid: string;
  roles?: RoleCode[];
  perms?: IPermissionClaim[];
}

// Chỉ identity giữ khóa bí mật để ký; service khác lấy khóa công khai qua /api/.well-known/jwks.json để kiểm.
// implements AccessTokenVerifier: guard của lib gọi verifyAccessToken của class này để kiểm token (đăng ký ở app.module).
@Injectable()
export class TokenService implements OnModuleInit, AccessTokenVerifier {
  private privateKey!: CryptoKey;
  private publicKey!: CryptoKey;
  private kid!: string;
  private publicJwk!: JWK;

  constructor(private readonly config: ConfigService) {}

  // Nạp khóa ký JWT lúc app khởi động.
  // NestJS tự gọi hàm tên onModuleInit lúc khởi động. Khóa hỏng thì app dừng ngay, không đợi tới request đầu tiên.
  async onModuleInit() {
    await this.loadSigningKeys();
  }

  // Đọc 2 file khóa PEM, tạo kid + JWKS công khai, rồi ký thử một token để kiểm cặp khóa khớp nhau; sai thì ném lỗi.
  private async loadSigningKeys() {
    const privatePem = await this.readKeyFile('JWT_PRIVATE_KEY_PATH');
    const publicPem = await this.readKeyFile('JWT_PUBLIC_KEY_PATH');
    this.privateKey = await importPKCS8(privatePem, JWT_ALG);
    this.publicKey = await importSPKI(publicPem, JWT_ALG, {
      extractable: true,
    });

    const { kty, n, e } = await exportJWK(this.publicKey);
    // kid = dấu vân tay của khóa công khai (RFC 7638): đổi khóa thì kid tự đổi.
    this.kid = await calculateJwkThumbprint({ kty, n, e }, 'sha256');
    this.publicJwk = { kty, n, e, kid: this.kid, alg: JWT_ALG, use: 'sig' };

    // Ký thử rồi kiểm thử: bắt lỗi chép nhầm khóa công khai của cặp khác.
    const testToken = await this.signAccessToken({
      sub: 'test',
      type: 'user',
      sid: 'test',
    });
    await this.verifyAccessToken(testToken).catch(() => {
      throw new Error('Khóa bí mật và khóa công khai không cùng cặp');
    });
  }

  // Ký access token (JWT) từ id, loại tài khoản, sid, roles, perms và trả chuỗi token.
  // Hàm này chỉ ký, không kiểm: service khác kiểm chữ ký bằng khóa công khai.
  signAccessToken(input: IAccessTokenInput): Promise<string> {
    const claims: Record<string, unknown> = {
      type: input.type,
      sid: input.sid,
    };
    if (input.roles) claims.roles = input.roles;
    // SUPER_ADMIN được qua mọi kiểm quyền (Q5) nên không cần mang danh sách quyền.
    if (input.perms && !input.roles?.includes(SUPER_ADMIN)) {
      claims.perms = input.perms;
    }
    return new SignJWT(claims)
      .setProtectedHeader({ alg: JWT_ALG, kid: this.kid, typ: 'JWT' })
      .setSubject(input.sub)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
      .sign(this.privateKey);
  }

  // Kiểm bằng khóa công khai (giống service khác), chỉ khác là identity đọc sẵn từ file, không tải qua JWKS.
  async verifyAccessToken(token: string): Promise<IAccessTokenPayload> {
    const { payload, protectedHeader } = await jwtVerify(
      token,
      this.publicKey,
      {
        algorithms: [JWT_ALG],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        requiredClaims: ['exp', 'iat', 'sub', 'sid', 'type'],
      },
    );
    if (protectedHeader.kid !== this.kid) throw new Error('kid không khớp');
    if (!ACCOUNT_TYPES.some((t) => t === payload.type)) {
      throw new Error('type không hợp lệ');
    }
    if (typeof payload.sub !== 'string') throw new Error('sub không hợp lệ');
    if (typeof payload.sid !== 'string') throw new Error('sid không hợp lệ');
    // roles phải là mảng: chuỗi "XSUPER_ADMIN" mà để lọt thì .includes() thành tìm chuỗi con.
    const roles: unknown = payload.roles;
    if (
      roles !== undefined &&
      !(Array.isArray(roles) && roles.every((r) => ROLE_CODES.includes(r)))
    ) {
      throw new Error('roles không hợp lệ');
    }
    if (payload.perms !== undefined && !isPermissionList(payload.perms)) {
      throw new Error('perms không hợp lệ');
    }
    // Các trường trên vừa kiểm xong; jose chỉ biết payload là JWTPayload chung.
    const checked = payload as unknown as IAccessTokenPayload;
    return checked;
  }

  // Trả cho JwksController: chỉ n, e (khóa công khai), không có d, p, q... của khóa bí mật.
  getPublicJwks() {
    return { keys: [this.publicJwk] };
  }

  // Đọc nội dung file khóa theo tên biến cấu hình (JWT_PRIVATE_KEY_PATH...); không đọc được thì ném lỗi chỉ có mã lỗi.
  private async readKeyFile(name: string): Promise<string> {
    const path = this.config.getOrThrow<string>(name);
    try {
      return await readFile(path, 'utf8');
    } catch (err) {
      // Chỉ in mã lỗi (ENOENT, EACCES...), không in nội dung file.
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? err.code
          : 'lỗi lạ';
      throw new Error(`Không đọc được ${name}: ${String(code)}`);
    }
  }
}

// Kiểm giá trị có đúng dạng danh sách quyền ({ method, path } đều là chuỗi) không; trả true/false.
function isPermissionList(value: unknown): value is IPermissionClaim[] {
  return (
    Array.isArray(value) &&
    value.every(
      (p) =>
        typeof p === 'object' &&
        p !== null &&
        typeof p.method === 'string' &&
        typeof p.path === 'string',
    )
  );
}
