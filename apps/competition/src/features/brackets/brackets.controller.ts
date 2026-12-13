import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { AdminRoute, Public } from '@org/guards/auth.guard';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import {
  getRegistrationPerson,
  toMatchResponse,
} from '../matches/matches.utils';
import type { Registration } from '../registrations/entities/registration.entity';
import { BracketsService } from './brackets.service';
import { CreateBracketDto } from './dto/create-bracket.dto';
import { SaveKnockoutSlotsDto } from './dto/save-knockout-slots.dto';
import { SwapRoundRobinCornersDto } from './dto/swap-round-robin-corners.dto';
import type { IBracketSetup, IBracketView } from './types/brackets.types';

// Trang công khai của fan: sơ đồ đã công bố của hạng mục, không cần đăng nhập.
@Controller('public/categories')
export class PublicBracketsController {
  constructor(private readonly brackets: BracketsService) {}

  // Trả sơ đồ như route admin; chưa công bố hoặc giải ẩn thì body rỗng, hạng mục không có thì 404.
  @Public()
  @Get(':id/bracket')
  async getBracket(@Param('id', ParseDbIdPipe) id: number) {
    return toBracketResponse(await this.brackets.getPublicBracket(id));
  }
}

// CMS của BTC: sơ đồ thi đấu của hạng mục (xem, bốc thăm, bốc lại, xếp tay, đổi góc, công bố). Thao tác ghi trả sơ đồ
// sau khi ghi. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin')
export class AdminBracketsController {
  constructor(private readonly brackets: BracketsService) {}

  // Trả sơ đồ của hạng mục, chưa bốc thì body rỗng; hạng mục không có thì 404.
  @AdminRoute('BRACKETS_DETAIL')
  @Get('categories/:id/bracket')
  async getBracket(@Param('id', ParseDbIdPipe) id: number) {
    return toBracketResponse(await this.brackets.getBracket(id));
  }

  // Trả người đủ điều kiện bốc thăm, số CLB, luật bốc thăm bị vi phạm (chỉ cảnh báo); hạng mục không có thì 404.
  @AdminRoute('BRACKETS_SETUP')
  @Get('categories/:id/bracket/setup')
  async getBracketSetup(@Param('id', ParseDbIdPipe) id: number) {
    return toBracketSetupResponse(await this.brackets.getBracketSetup(id));
  }

  // Bốc thăm sơ đồ nháp từ hồ sơ đã duyệt, trả sơ đồ mới.
  @AdminRoute('BRACKETS_CREATE')
  @Post('categories/:id/bracket')
  @HttpCode(200)
  async createBracket(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: CreateBracketDto,
  ) {
    return toBracketResponse(
      await this.brackets.createBracket(id, dto.type, dto.avoid_same_club),
    );
  }

  // Bốc lại (tách CLB), sơ đồ quay về nháp; trả sơ đồ mới.
  @AdminRoute('BRACKETS_REDRAW')
  @Post('categories/:id/bracket/redraw')
  @HttpCode(200)
  async redrawBracket(@Param('id', ParseDbIdPipe) id: number) {
    return toBracketResponse(await this.brackets.redrawBracket(id));
  }

  // Công bố sơ đồ nháp, trả sơ đồ.
  @AdminRoute('BRACKETS_PUBLISH')
  @Post('categories/:id/bracket/publish')
  @HttpCode(200)
  async publishBracket(@Param('id', ParseDbIdPipe) id: number) {
    return toBracketResponse(await this.brackets.publishBracket(id));
  }

  // Xếp tay sơ đồ loại trực tiếp nháp theo thứ tự ô, trả sơ đồ mới.
  @AdminRoute('BRACKETS_UPDATE_SLOTS')
  @Put('categories/:id/bracket/slots')
  async saveKnockoutSlots(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: SaveKnockoutSlotsDto,
  ) {
    return toBracketResponse(
      await this.brackets.saveKnockoutSlots(id, dto.slots),
    );
  }

  // Đổi góc đỏ ↔ xanh của các trận vòng tròn chưa đấu và chưa có trong lịch công bố, trả sơ đồ.
  @AdminRoute('BRACKETS_SWAP_CORNERS')
  @Put('categories/:id/bracket/corners')
  async swapRoundRobinCorners(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: SwapRoundRobinCornersDto,
  ) {
    return toBracketResponse(
      await this.brackets.swapRoundRobinCorners(id, dto.match_ids),
    );
  }
}

// Đổi sơ đồ sang response (snake_case); chưa có sơ đồ thì null.
function toBracketResponse(view: IBracketView | null) {
  if (!view) return null;
  const { category, champion } = view;
  return {
    category_id: category.id,
    type: view.isKnockout ? 'KO' : 'RR',
    state: category.bracketState.toLowerCase(),
    rounds: view.rounds.map((round) => ({
      label: round.label,
      matches: round.matches.map(toMatchResponse),
    })),
    participants: view.participants.map(toParticipantResponse),
    champion: champion
      ? {
          name: getRegistrationPerson(champion).name,
          club: champion.athlete.club.name,
        }
      : null,
    final_fighting: view.finalFighting,
    same_club_pairs: view.sameClubPairs,
  };
}

// Đổi phần chuẩn bị bốc thăm sang response (snake_case).
function toBracketSetupResponse(setup: IBracketSetup) {
  return {
    participants: setup.participants.map(toParticipantResponse),
    club_count: setup.clubCount,
    violations: setup.violations,
  };
}

// Một người tham gia (hồ sơ đã nạp VĐV + CLB): người theo bản chụp của giải, CLB và màu CLB.
function toParticipantResponse(registration: Registration) {
  const { name, year } = getRegistrationPerson(registration);
  const { club } = registration.athlete;
  return {
    registration_id: registration.id,
    name,
    year,
    club: club.name,
    club_short: club.shortName,
    club_id: club.id,
    color: club.color,
  };
}
