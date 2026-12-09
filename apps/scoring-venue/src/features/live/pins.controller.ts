import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { DeskGuard } from '../desk/desk.guard';
import { JudgeService } from './judge.service';

@Controller('pins')
export class PinsController {
  constructor(private readonly judgeService: JudgeService) {}

  // Bàn trọng tài chính tạo PIN 6 số (dùng một lần, 5 phút) cho một máy giám định, như create-pin.js của MMA.
  // Chưa mở trận → 409 NO_MATCH_OPEN.
  @Post()
  @HttpCode(200)
  @UseGuards(DeskGuard)
  create(): Promise<{ pin: string; judgeId: string }> {
    return this.judgeService.createPin();
  }
}
