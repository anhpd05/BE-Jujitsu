import { Body, Controller, HttpCode, Post } from '@nestjs/common';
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
}
