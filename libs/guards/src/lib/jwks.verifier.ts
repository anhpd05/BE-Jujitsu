import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type FlattenedJWSInput,
  type JWTHeaderParameters,
  type JWTVerifyGetKey,
} from 'jose';
import {
  ACCESS_TOKEN_REQUIRED_CLAIMS,
  parseAccessTokenPayload,
} from './access-token-claims';
import type { AccessTokenVerifier } from './auth.guard';
import {
  JWT_ALG,
  JWT_AUDIENCE,
  JWT_ISSUER,
  type IAccessTokenPayload,
} from './auth.model';

// Chờ identity trả JWKS tối đa 5 giây; quá thì coi như không tải được khóa.
export const JWKS_FETCH_TIMEOUT_MS = 5_000;

// Không tải hoặc không đọc được bộ khóa công khai của identity. Lỗi ở phía identity chứ không phải ở token,
// nên gateway trả 503 (FE thử lại) thay vì 401 (FE đăng xuất người dùng).
export class KeySetUnavailableError extends Error {
  // Giữ lỗi gốc (ECONNREFUSED, quá giờ, HTTP 500...) trong `cause` để ghi log khi cần.
  constructor(cause: unknown) {
    super('Không tải được JWKS của identity', { cause });
    this.name = 'KeySetUnavailableError';
  }
}

// Lỗi chọn khóa do chính token: kid không có trong JWKS. Trả 401, không phải 503.
// JWKSMultipleMatchingKeys không nằm ở đây: hai khóa cùng kid là JWKS của identity hỏng, token vẫn có thể đúng.
// alg lạ không cần liệt kê: jwtVerify chỉ nhận RS256 và từ chối trước khi tìm khóa.
const TOKEN_KEY_ERRORS = [errors.JWKSNoMatchingKey];

// Kiểm access token bằng khóa công khai tải từ /api/.well-known/jwks.json của identity (gateway, service không giữ khóa).
// Khóa được nhớ sau lần tải đầu; token mang kid lạ (identity đổi khóa) thì jose tải lại, tối đa 30 giây/lần.
export class JwksVerifier implements AccessTokenVerifier {
  private readonly remoteKeySet: JWTVerifyGetKey;

  // Nhận địa chỉ JWKS_URL; `fetchTimeoutMs` chỉ đổi trong test. Chưa tải khóa ở đây, tải ở token đầu tiên.
  constructor(jwksUrl: string, fetchTimeoutMs = JWKS_FETCH_TIMEOUT_MS) {
    this.remoteKeySet = createRemoteJWKSet(new URL(jwksUrl), {
      timeoutDuration: fetchTimeoutMs,
      cacheMaxAge: Infinity, // khóa chỉ đổi khi identity đổi cặp khóa; khi đó kid đổi và jose tự tải lại
    });
  }

  // Kiểm chữ ký, iss, aud, hạn và claim của token như identity; sai thì ném lỗi, không tải được JWKS thì ném KeySetUnavailableError.
  async verifyAccessToken(accessToken: string): Promise<IAccessTokenPayload> {
    const { payload } = await jwtVerify(accessToken, this.resolveKey, {
      algorithms: [JWT_ALG],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      requiredClaims: [...ACCESS_TOKEN_REQUIRED_CLAIMS],
    });
    return parseAccessTokenPayload(payload);
  }

  // Tìm khóa công khai theo kid của token; tách lỗi tải JWKS (KeySetUnavailableError) khỏi lỗi của token.
  // Arrow function để giữ `this` khi jose gọi lại hàm này.
  private readonly resolveKey = async (
    header: JWTHeaderParameters,
    token: FlattenedJWSInput,
  ) => {
    // identity luôn ký kèm kid; thiếu kid thì jose tự chọn khóa duy nhất trong JWKS. Chặn trước khi tải JWKS,
    // để token sai dạng nhận 401 kể cả khi identity đang tắt.
    if (typeof header.kid !== 'string' || header.kid === '') {
      throw new Error('token thiếu kid');
    }
    try {
      return await this.remoteKeySet(header, token);
    } catch (err) {
      if (TOKEN_KEY_ERRORS.some((TokenError) => err instanceof TokenError)) {
        throw err;
      }
      throw new KeySetUnavailableError(err);
    }
  };
}
