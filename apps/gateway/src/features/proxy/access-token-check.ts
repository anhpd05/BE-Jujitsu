import { HttpStatus, Logger } from '@nestjs/common';
import type { AccessTokenVerifier } from '@org/guards/auth.guard';
import { BEARER_TOKEN_PATTERN } from '@org/guards/auth.model';
import { KeySetUnavailableError } from '@org/guards/jwks.verifier';
import type { NextFunction, Request, Response } from 'express';
import { sendGatewayError } from '../../common/gateway-error';

const logger = new Logger('AccessTokenCheck');

// Tạo middleware chặn ở cửa request mang access token giả/hết hạn; không có Authorization thì cho qua (guard của service xử lý).
// Kiểm mọi path có Authorization chứ không đoán path giống proxy, nên token giả không lọt tới service. Không kiểm quyền.
export function createAccessTokenCheck(verifier: AccessTokenVerifier) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const authorization = req.headers.authorization;
    if (authorization === undefined) {
      next();
      return;
    }
    const match = BEARER_TOKEN_PATTERN.exec(authorization);
    if (!match) {
      sendUnauthorized(res);
      return;
    }
    try {
      const payload = await verifier.verifyAccessToken(match[1]);
      res.locals.userId = payload.sub;
    } catch (err) {
      if (err instanceof KeySetUnavailableError) {
        logger.warn(`${err.message} [${res.locals.requestId}]`);
        sendGatewayError(
          res,
          HttpStatus.SERVICE_UNAVAILABLE,
          'SERVICE_UNAVAILABLE',
          'Chưa kiểm được đăng nhập, thử lại sau.',
        );
        return;
      }
      sendUnauthorized(res);
      return;
    }
    next();
  };
}

// Trả 401 chung cho mọi kiểu token sai: không cho client biết sai ở chữ ký, hạn hay claim.
function sendUnauthorized(res: Response): void {
  sendGatewayError(
    res,
    HttpStatus.UNAUTHORIZED,
    'UNAUTHORIZED',
    'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
  );
}
