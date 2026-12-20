import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { AdminRoute, CurrentUser } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { formatAgeGroup } from '../categories/category-order';
import { CccdImageService } from '../uploads/cccd-image.service';
import { CreateIndividualRegistrationDto } from './dto/create-individual-registration.dto';
import { CreateTeamRegistrationDto } from './dto/create-team-registration.dto';
import { RemoveRegistrationDto } from './dto/remove-registration.dto';
import { UpdateRegistrationSnapshotDto } from './dto/update-registration-snapshot.dto';
import type { Registration } from './entities/registration.entity';
import {
  RegistrationsService,
  toAthleteSnapshot,
} from './registrations.service';
import type { IRegistrationView } from './types/registrations.types';

// CMS của BTC: đăng ký VĐV vào hạng mục thay CLB, duyệt, từ chối, loại, gỡ, hủy, sửa bản chụp. Quyền của từng route
// nằm trong danh mục @org/contracts/permissions.
@Controller('admin')
export class AdminRegistrationsController {
  constructor(
    private readonly registrations: RegistrationsService,
    private readonly cccdImages: CccdImageService,
  ) {}

  // Trả hồ sơ chưa xóa của giải (cá nhân, trưởng đội kèm thành viên), mới nhất trước; giải không có thì 404.
  @AdminRoute('REGISTRATIONS_LIST')
  @Get('events/:eventId/registrations')
  async listEventRegistrations(
    @Param('eventId', ParseDbIdPipe) eventId: number,
  ) {
    const views = await this.registrations.listEventRegistrations(eventId);
    return views.map((view) => toRegistrationResponse(view, this.cccdImages));
  }

  // Trả hồ sơ của VĐV thuộc CLB trong giải, có cả hồ sơ đã gỡ (removed, removed_reason); giải không có thì 404.
  @AdminRoute('REGISTRATIONS_CLUB_LIST')
  @Get('events/:eventId/clubs/:clubId/registrations')
  async listClubRegistrations(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Param('clubId', ParseDbIdPipe) clubId: number,
  ) {
    const views = await this.registrations.listClubRegistrations(
      eventId,
      clubId,
    );
    return views.map((view) =>
      toClubRegistrationResponse(view, this.cccdImages),
    );
  }

  // Trả mọi dòng hồ sơ (cả thành viên đội) của VĐV thuộc CLB trong giải, để biết VĐV đã có ở hạng mục nào.
  @AdminRoute('REGISTRATIONS_CLUB_ATHLETES')
  @Get('events/:eventId/clubs/:clubId/athlete-entries')
  async listClubAthleteEntries(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Param('clubId', ParseDbIdPipe) clubId: number,
  ) {
    const rows = await this.registrations.listClubAthleteEntries(
      eventId,
      clubId,
    );
    return rows.map(toAthleteEntryResponse);
  }

  // Đăng ký một VĐV vào hạng mục cá nhân, trả hồ sơ PENDING vừa tạo (201).
  @AdminRoute('REGISTRATIONS_CREATE')
  @Post('events/:eventId/registrations/individual')
  async registerIndividual(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Body() dto: CreateIndividualRegistrationDto,
  ) {
    return toRegistrationResponse(
      await this.registrations.registerIndividual(eventId, dto),
      this.cccdImages,
    );
  }

  // Đăng ký một đội vào hạng mục đồng đội, trả hồ sơ trưởng đội kèm thành viên (201).
  @AdminRoute('REGISTRATIONS_CREATE_TEAM')
  @Post('events/:eventId/registrations/team')
  async registerTeam(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Body() dto: CreateTeamRegistrationDto,
  ) {
    return toRegistrationResponse(
      await this.registrations.registerTeam(eventId, dto),
      this.cccdImages,
    );
  }

  // Duyệt mọi hồ sơ chờ duyệt ở hạng mục chưa khóa, trả { approved, total }.
  @AdminRoute('REGISTRATIONS_APPROVE_ALL')
  @Post('events/:eventId/registrations/approve-all')
  @HttpCode(200)
  async approveAllPending(@Param('eventId', ParseDbIdPipe) eventId: number) {
    return this.registrations.approveAllPending(eventId);
  }

  // Duyệt hồ sơ (cả đội), chụp hồ sơ VĐV của giải; trả 204.
  @AdminRoute('REGISTRATIONS_APPROVE')
  @Post('registrations/:id/approve')
  @HttpCode(204)
  async approveRegistration(@Param('id', ParseDbIdPipe) id: number) {
    await this.registrations.approveRegistration(id);
  }

  // Từ chối hồ sơ chờ duyệt (cả đội); trả 204.
  @AdminRoute('REGISTRATIONS_REJECT')
  @Post('registrations/:id/reject')
  @HttpCode(204)
  async rejectRegistration(@Param('id', ParseDbIdPipe) id: number) {
    await this.registrations.rejectRegistration(id);
  }

  // Loại hồ sơ (cả đội); trả 204.
  @AdminRoute('REGISTRATIONS_DISQUALIFY')
  @Post('registrations/:id/disqualify')
  @HttpCode(204)
  async disqualifyRegistration(@Param('id', ParseDbIdPipe) id: number) {
    await this.registrations.disqualifyRegistration(id);
  }

  // Hủy hồ sơ chờ duyệt (cả đội) BTC nhập nhầm; trả 204.
  @AdminRoute('REGISTRATIONS_CANCEL')
  @Delete('registrations/:id/cancel')
  @HttpCode(204)
  async cancelRegistration(
    @Param('id', ParseDbIdPipe) id: number,
    @CurrentUser() user: IAuthUser,
  ) {
    await this.registrations.cancelRegistration(id, user.id);
  }

  // Gỡ hồ sơ (cả đội) khỏi giải, ghi lý do; trả 204.
  @AdminRoute('REGISTRATIONS_DELETE')
  @Delete('registrations/:id')
  @HttpCode(204)
  async removeRegistration(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: RemoveRegistrationDto,
    @CurrentUser() user: IAuthUser,
  ) {
    await this.registrations.removeRegistration(id, dto.reason, user.id);
  }

  // Sửa bản chụp hồ sơ VĐV của giải (hồ sơ đã duyệt); trả 204.
  @AdminRoute('REGISTRATIONS_UPDATE_SNAPSHOT')
  @Patch('registrations/:id/snapshot')
  @HttpCode(204)
  async updateSnapshot(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateRegistrationSnapshotDto,
  ) {
    await this.registrations.updateSnapshot(id, dto);
  }
}

// Hồ sơ VĐV hiển thị của một dòng: bản chụp của giải nếu đã duyệt, chưa duyệt thì hồ sơ gốc (đã nạp quan hệ athlete);
// kèm link xem ảnh CCCD (ảnh riêng tư không mở thẳng link đã lưu được).
function toPersonResponse(
  registration: Registration,
  cccdImages: CccdImageService,
) {
  const person =
    registration.snapshot ?? toAthleteSnapshot(registration.athlete);
  return {
    ...person,
    cccd_front_view_url: cccdImages.toViewUrl(person.cccd_front_url),
    cccd_back_view_url: cccdImages.toViewUrl(person.cccd_back_url),
  };
}

// Đổi hồ sơ (đã nạp giải, VĐV + CLB, hạng mục + loại hình, thành viên) sang response (snake_case).
function toRegistrationResponse(
  view: IRegistrationView,
  cccdImages: CccdImageService,
) {
  const { registration, otherEntries } = view;
  const { category } = registration;
  const club = registration.athlete.club;
  return {
    id: registration.id,
    event_id: registration.eventId,
    event_start: registration.event.startTime,
    status: registration.status,
    registered_at: registration.createdAt,
    athlete: toPersonResponse(registration, cccdImages),
    members: (registration.members ?? []).map((member) =>
      toPersonResponse(member, cccdImages),
    ),
    is_team: registration.isLead === true,
    club: {
      id: club.id,
      name: club.name,
      short_name: club.shortName,
      color: club.color,
    },
    category: {
      id: category.id,
      name: category.name,
      weight_class: category.weightClass,
      age_min: category.ageMin,
      age_max: category.ageMax,
      age_group: formatAgeGroup(category.ageMin, category.ageMax),
      discipline_id: category.disciplineId,
      discipline_name: category.discipline.name,
      is_team: category.type === 'TEAM',
      is_locked: category.isLocked,
    },
    other_entries: otherEntries.map((entry) => ({
      category_name: entry.categoryName,
      status: entry.status,
    })),
  };
}

// Như toRegistrationResponse, thêm hồ sơ đã gỡ chưa và lý do gỡ; không trả removed_by (id nội bộ của admin).
function toClubRegistrationResponse(
  view: IRegistrationView,
  cccdImages: CccdImageService,
) {
  return {
    ...toRegistrationResponse(view, cccdImages),
    removed: view.registration.deletedAt !== null,
    removed_reason: view.registration.removedReason,
  };
}

// Một dòng hồ sơ của VĐV (đã nạp hạng mục) cho màn nhập đăng ký: VĐV đã ở hạng mục nào, trạng thái, đã gỡ chưa.
function toAthleteEntryResponse(registration: Registration) {
  return {
    registration_id: registration.id,
    athlete_id: registration.athleteId,
    category_id: registration.categoryId,
    category_name: registration.category.name,
    status: registration.status,
    removed: registration.deletedAt !== null,
    is_lead: registration.isLead,
    is_team_category: registration.category.type === 'TEAM',
  };
}
