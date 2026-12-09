import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { DESK_TOKEN_HEADER } from '../../common/constants';
import { DeskService } from './desk.service';

// Route chỉ bàn trọng tài chính gọi được (mở trận, kết thúc trận): cần header x-desk-token còn hạn, không thì 401
// DESK_TOKEN_INVALID để FE xoá token và hiện lại màn nhập mã bàn.
@Injectable()
export class DeskGuard implements CanActivate {
  constructor(private readonly deskService: DeskService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (!(await this.deskService.isValid(request.header(DESK_TOKEN_HEADER))))
      throw new UnauthorizedException('DESK_TOKEN_INVALID');
    return true;
  }
}
