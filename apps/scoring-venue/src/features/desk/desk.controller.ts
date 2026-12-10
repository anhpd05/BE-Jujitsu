import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { DESK_TOKEN_HEADER } from '../../common/constants';
import { DeskService } from './desk.service';
import { DeskLoginDto } from './dto/desk-login.dto';

@Controller('desk')
export class DeskController {
  constructor(private readonly deskService: DeskService) {}

  // Nhập mã bàn → token phiên bàn (24 giờ). Sai mã → 401 DESK_CODE_INVALID.
  @Post('login')
  @HttpCode(200)
  login(@Body() body: DeskLoginDto): Promise<{ token: string }> {
    return this.deskService.login(body.code);
  }

  // "Rời bàn": thu hồi token ngay (socket đang mở bằng token này bị từ chối lệnh kế tiếp). Token hết hạn hoặc không
  // có cũng trả 204, gọi lại không sao.
  @Post('logout')
  @HttpCode(204)
  async logout(@Headers(DESK_TOKEN_HEADER) token?: string): Promise<void> {
    await this.deskService.logout(token);
  }
}
