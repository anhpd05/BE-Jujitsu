import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type EntityManager,
  type FindOptionsRelations,
  In,
  IsNull,
  Repository,
} from 'typeorm';
import { EVENT_TIME_ZONE } from '../../common/constants';
import { isUniqueViolation } from '../../common/utils';
import { Athlete } from '../athletes/entities/athlete.entity';
import {
  Category,
  type CategoryType,
} from '../categories/entities/category.entity';
import { Event } from '../events/entities/event.entity';
import { stripCccdSignature } from '../uploads/cccd-image.service';
import { Match } from '../matches/entities/match.entity';
import type { CreateIndividualRegistrationDto } from './dto/create-individual-registration.dto';
import type { CreateTeamRegistrationDto } from './dto/create-team-registration.dto';
import type { UpdateRegistrationSnapshotDto } from './dto/update-registration-snapshot.dto';
import {
  Registration,
  type RegistrationStatus,
} from './entities/registration.entity';
import type {
  IAthleteSnapshot,
  IOtherEntry,
  IRegistrationView,
} from './types/registrations.types';

// Quan hệ nạp kèm mỗi lần đọc hồ sơ để trả response: giải, VĐV + CLB, hạng mục + loại hình, thành viên đội.
const REGISTRATION_VIEW_RELATIONS: FindOptionsRelations<Registration> = {
  event: true,
  athlete: { club: true },
  category: { discipline: true },
  members: { athlete: { club: true } },
};

// Danh sách chỉ trả hồ sơ cá nhân (is_lead null) và trưởng đội (is_lead true); thành viên nằm trong `members`.
const LEAD_ROW_FILTERS = [{ isLead: IsNull() }, { isLead: true }] as const;

// Hồ sơ đăng ký VĐV vào hạng mục của giải do BTC nhập thay CLB. Mọi thao tác ghi chạy trong transaction và việc đầu
// tiên là khóa dòng giải (thứ tự khóa chung của cả app: giải → bảng khác), nên hai thao tác cùng giải không chen nhau.
@Injectable()
export class RegistrationsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Registration)
    private readonly registrations: Repository<Registration>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
  ) {}

  // Trả hồ sơ chưa xóa của giải (cá nhân, trưởng đội), mới nhất trước, kèm hồ sơ khác của VĐV; giải không có thì 404.
  async listEventRegistrations(eventId: number): Promise<IRegistrationView[]> {
    await this.assertEventExists(eventId);
    const rows = await this.registrations.find({
      where: LEAD_ROW_FILTERS.map((filter) => ({ ...filter, eventId })),
      relations: REGISTRATION_VIEW_RELATIONS,
      order: { createdAt: 'DESC', members: { id: 'ASC' } },
    });
    return this.attachOtherEntries(rows);
  }

  // Như listEventRegistrations nhưng chỉ VĐV của một CLB, có cả hồ sơ BTC đã gỡ (bỏ hồ sơ đã hủy); giải không có thì 404.
  async listClubRegistrations(
    eventId: number,
    clubId: number,
  ): Promise<IRegistrationView[]> {
    await this.assertEventExists(eventId);
    const rows = await this.registrations.find({
      where: LEAD_ROW_FILTERS.map((filter) => ({
        ...filter,
        eventId,
        athlete: { clubId },
      })),
      relations: REGISTRATION_VIEW_RELATIONS,
      order: { createdAt: 'DESC', members: { id: 'ASC' } },
      // Hồ sơ đã gỡ là dòng xóa mềm; VĐV cũng có thể đã bị xóa mềm sau khi hồ sơ bị gỡ.
      withDeleted: true,
    });
    return this.attachOtherEntries(
      rows.filter((row) => row.removalType !== 'CANCELLED'),
    );
  }

  // Trả mọi dòng hồ sơ (cả thành viên đội, cả hồ sơ đã gỡ, bỏ hồ sơ đã hủy) của VĐV thuộc CLB trong giải, kèm hạng mục;
  // màn nhập đăng ký dùng để biết VĐV đã có trong hạng mục nào. Giải không có thì 404.
  async listClubAthleteEntries(
    eventId: number,
    clubId: number,
  ): Promise<Registration[]> {
    await this.assertEventExists(eventId);
    const rows = await this.registrations.find({
      where: { eventId, athlete: { clubId } },
      relations: { category: true, athlete: true },
      order: { id: 'ASC' },
      withDeleted: true,
    });
    return rows.filter((row) => row.removalType !== 'CANCELLED');
  }

  // Đăng ký một VĐV vào hạng mục cá nhân, trả hồ sơ PENDING vừa tạo. Lỗi theo thứ tự kiểm: giải/hạng mục không có 404,
  // giải đã kết thúc 409, sai loại hạng mục 400, hạng mục đã khóa 409, VĐV không có 404 / ngừng hoạt động hoặc không
  // đạt điều kiện 400, đã đăng ký hạng mục này 409 ALREADY_REGISTERED.
  async registerIndividual(
    eventId: number,
    dto: CreateIndividualRegistrationDto,
  ): Promise<IRegistrationView> {
    let id: number;
    try {
      id = await this.dataSource.transaction(async (manager) => {
        const event = await lockEvent(manager, eventId);
        assertEventNotEnded(event);
        const category = await this.assertCategoryOpenForRegistration(
          manager,
          eventId,
          dto.category_id,
          'INDIVIDUAL',
        );
        await this.loadEligibleAthlete(
          manager,
          dto.athlete_id,
          category,
          event,
        );
        const saved = await manager.save(
          manager.create(Registration, {
            eventId,
            categoryId: category.id,
            athleteId: dto.athlete_id,
            status: 'PENDING',
            isLead: null,
            parentId: null,
          }),
        );
        return saved.id;
      });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ConflictException('ALREADY_REGISTERED');
      throw err;
    }
    return this.getRegistrationView(id);
  }

  // Đăng ký một đội vào hạng mục đồng đội: hồ sơ trưởng đội + mỗi thành viên một hồ sơ trỏ về trưởng đội, đều PENDING;
  // trả hồ sơ trưởng đội. Lỗi như registerIndividual, thêm: thành viên trùng nhau hoặc trùng trưởng đội 400
  // TEAM_MEMBERS_INVALID, thành viên khác CLB trưởng đội 400 TEAM_CLUB_MISMATCH.
  async registerTeam(
    eventId: number,
    dto: CreateTeamRegistrationDto,
  ): Promise<IRegistrationView> {
    let id: number;
    try {
      id = await this.dataSource.transaction(async (manager) => {
        const event = await lockEvent(manager, eventId);
        assertEventNotEnded(event);
        const category = await this.assertCategoryOpenForRegistration(
          manager,
          eventId,
          dto.category_id,
          'TEAM',
        );
        const lead = await this.loadEligibleAthlete(
          manager,
          dto.lead_athlete_id,
          category,
          event,
        );
        const members: Athlete[] = [];
        for (const memberId of dto.member_athlete_ids) {
          members.push(
            await this.loadEligibleAthlete(manager, memberId, category, event),
          );
        }
        const memberIds = new Set(dto.member_athlete_ids);
        if (
          memberIds.size !== dto.member_athlete_ids.length ||
          memberIds.has(dto.lead_athlete_id)
        ) {
          throw new BadRequestException('TEAM_MEMBERS_INVALID');
        }
        if (members.some((member) => member.clubId !== lead.clubId)) {
          throw new BadRequestException('TEAM_CLUB_MISMATCH');
        }
        // Lưu trưởng đội trước để có id cho parent_id của thành viên.
        const savedLead = await manager.save(
          manager.create(Registration, {
            eventId,
            categoryId: category.id,
            athleteId: lead.id,
            status: 'PENDING',
            isLead: true,
            parentId: null,
          }),
        );
        await manager.save(
          members.map((member) =>
            manager.create(Registration, {
              eventId,
              categoryId: category.id,
              athleteId: member.id,
              status: 'PENDING',
              isLead: false,
              parentId: savedLead.id,
            }),
          ),
        );
        return savedLead.id;
      });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ConflictException('ALREADY_REGISTERED');
      throw err;
    }
    return this.getRegistrationView(id);
  }

  // Duyệt hồ sơ PENDING hoặc DISQUALIFIED (cả đội) thành CONFIRMED, chụp hồ sơ VĐV nếu chưa có bản chụp. Không có 404,
  // dòng thành viên 400, giải đã kết thúc / sai trạng thái / hạng mục đã khóa 409.
  async approveRegistration(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { registration, event } = await lockEventOfRegistration(
        manager,
        id,
      );
      assertEventNotEnded(event);
      assertStatusIn(registration, ['PENDING', 'DISQUALIFIED']);
      await assertCategoryUnlocked(manager, registration.categoryId);
      await confirmTeams(manager, [registration.id]);
    });
  }

  // Từ chối hồ sơ PENDING (cả đội): chuyển DISQUALIFIED. Không có 404, dòng thành viên 400, sai trạng thái hoặc hạng mục
  // đã khóa 409.
  async rejectRegistration(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { registration } = await lockEventOfRegistration(manager, id);
      assertStatusIn(registration, ['PENDING']);
      await assertCategoryUnlocked(manager, registration.categoryId);
      await setTeamStatus(manager, registration.id, 'DISQUALIFIED');
    });
  }

  // Loại hồ sơ PENDING hoặc CONFIRMED (cả đội): chuyển DISQUALIFIED, làm được cả khi hạng mục đã khóa; không sửa sơ đồ
  // (BTC ghi thắng WO ở trận). Không có 404, dòng thành viên 400, sai trạng thái 409.
  async disqualifyRegistration(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { registration } = await lockEventOfRegistration(manager, id);
      assertStatusIn(registration, ['PENDING', 'CONFIRMED']);
      await setTeamStatus(manager, registration.id, 'DISQUALIFIED');
    });
  }

  // Duyệt mọi hồ sơ PENDING của giải ở hạng mục chưa khóa (chụp hồ sơ như approveRegistration); trả số đã duyệt và tổng
  // số hồ sơ PENDING (kể cả ở hạng mục khóa). Giải không có 404, đã kết thúc 409.
  async approveAllPending(
    eventId: number,
  ): Promise<{ approved: number; total: number }> {
    return this.dataSource.transaction(async (manager) => {
      const event = await lockEvent(manager, eventId);
      assertEventNotEnded(event);
      const pending = await manager.find(Registration, {
        where: LEAD_ROW_FILTERS.map((filter) => ({
          ...filter,
          eventId,
          status: 'PENDING' as const,
        })),
        relations: { category: true },
      });
      const approvable = pending.filter((row) => !row.category.isLocked);
      await confirmTeams(
        manager,
        approvable.map((row) => row.id),
      );
      return { approved: approvable.length, total: pending.length };
    });
  }

  // Gỡ hồ sơ (cả đội) khỏi giải ở mọi trạng thái: xóa mềm, ghi lý do và admin gỡ; CLB vẫn thấy trong mục "đã gỡ".
  // Không có 404, dòng thành viên 400, hồ sơ đang là góc của trận 409 REGISTRATION_IN_BRACKET.
  async removeRegistration(
    id: number,
    reason: string | undefined,
    adminId: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { registration } = await lockEventOfRegistration(manager, id);
      const inBracket = await manager.exists(Match, {
        where: [
          { redRegistrationId: registration.id },
          { blueRegistrationId: registration.id },
        ],
      });
      if (inBracket) throw new ConflictException('REGISTRATION_IN_BRACKET');
      await softDeleteTeam(manager, registration.id, {
        removalType: 'REMOVED',
        removedReason: reason ?? '',
        removedBy: adminId,
      });
    });
  }

  // Hủy hồ sơ PENDING (cả đội) BTC nhập nhầm: xóa mềm, không hiện lại ở đâu. Không có 404, dòng thành viên 400, đã
  // duyệt hoặc đã loại 409 REGISTRATION_STATUS_INVALID.
  async cancelRegistration(id: number, adminId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { registration } = await lockEventOfRegistration(manager, id);
      assertStatusIn(registration, ['PENDING']);
      await softDeleteTeam(manager, registration.id, {
        removalType: 'CANCELLED',
        removedBy: adminId,
      });
    });
  }

  // Sửa bản chụp hồ sơ VĐV của hồ sơ CONFIRMED: trường gửi lên đè lên bản chụp đang có, rồi kiểm lại giới tính, tuổi
  // với hạng mục. Không có 404, dòng thành viên hoặc không đạt điều kiện 400, chưa duyệt / đã loại 409.
  async updateSnapshot(
    id: number,
    dto: UpdateRegistrationSnapshotDto,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { registration, event } = await lockEventOfRegistration(
        manager,
        id,
      );
      assertStatusIn(registration, ['CONFIRMED']);
      const current =
        registration.snapshot ??
        toAthleteSnapshot(
          await manager.findOneOrFail(Athlete, {
            where: { id: registration.athleteId },
          }),
        );
      // Trường không gửi thì giữ giá trị đang có (bỏ key undefined trước khi đè).
      const changes = Object.fromEntries(
        Object.entries(dto).filter(([, value]) => value !== undefined),
      ) as Partial<IAthleteSnapshot>;
      // Ảnh CCCD riêng tư: lưu link đã bỏ chữ ký để link trong DB không tự mở được ảnh.
      if (changes.cccd_front_url !== undefined) {
        changes.cccd_front_url = stripCccdSignature(changes.cccd_front_url);
      }
      if (changes.cccd_back_url !== undefined) {
        changes.cccd_back_url = stripCccdSignature(changes.cccd_back_url);
      }
      const snapshot: IAthleteSnapshot = { ...current, ...changes };
      const category = await manager.findOneOrFail(Category, {
        where: { id: registration.categoryId },
      });
      const error = checkAthleteEligibility(
        snapshot,
        category,
        event.startTime,
      );
      if (error) throw new BadRequestException(error);
      await manager.update(Registration, { id }, { snapshot });
    });
  }

  // Đọc một hồ sơ (chưa xóa) kèm quan hệ hiển thị và hồ sơ khác của VĐV; dùng ngay sau khi tạo.
  private async getRegistrationView(id: number): Promise<IRegistrationView> {
    const registration = await this.registrations.findOne({
      where: { id },
      relations: REGISTRATION_VIEW_RELATIONS,
      order: { members: { id: 'ASC' } },
    });
    if (!registration) throw new NotFoundException('REGISTRATION_NOT_FOUND');
    const [view] = await this.attachOtherEntries([registration]);
    return view;
  }

  // Gắn cho mỗi hồ sơ danh sách hồ sơ khác (chưa xóa, cùng giải) của cùng VĐV, bằng một câu đọc cho cả danh sách.
  private async attachOtherEntries(
    rows: Registration[],
  ): Promise<IRegistrationView[]> {
    if (rows.length === 0) return [];
    const entries = await this.registrations.find({
      where: {
        eventId: rows[0].eventId,
        athleteId: In([...new Set(rows.map((row) => row.athleteId))]),
      },
      relations: { category: true },
      order: { id: 'ASC' },
    });
    const entriesByAthlete = new Map<number, Registration[]>();
    for (const entry of entries) {
      const list = entriesByAthlete.get(entry.athleteId) ?? [];
      list.push(entry);
      entriesByAthlete.set(entry.athleteId, list);
    }
    return rows.map((registration) => ({
      registration,
      otherEntries: (entriesByAthlete.get(registration.athleteId) ?? [])
        .filter((entry) => entry.id !== registration.id)
        .map((entry): IOtherEntry => ({
          categoryName: entry.category.name,
          status: entry.status,
        })),
    }));
  }

  // Báo 404 EVENT_NOT_FOUND nếu giải không có (hoặc đã xóa).
  private async assertEventExists(eventId: number): Promise<void> {
    if (!(await this.events.existsBy({ id: eventId }))) {
      throw new NotFoundException('EVENT_NOT_FOUND');
    }
  }

  // Trả hạng mục của giải nhận được đăng ký loại `expectedType`: không có 404, sai loại 400, đã khóa danh sách 409.
  private async assertCategoryOpenForRegistration(
    manager: EntityManager,
    eventId: number,
    categoryId: number,
    expectedType: CategoryType,
  ): Promise<Category> {
    const category = await manager.findOne(Category, {
      where: { id: categoryId, eventId },
    });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    if (category.type !== expectedType) {
      throw new BadRequestException('CATEGORY_TYPE_MISMATCH');
    }
    if (category.isLocked) throw new ConflictException('CATEGORY_LOCKED');
    return category;
  }

  // Đọc VĐV (khóa đọc, để không bị xóa giữa chừng) và kiểm đăng ký được vào hạng mục: không có 404, ngừng hoạt động
  // 400 ATHLETE_INACTIVE, sai giới tính / thiếu ngày sinh / ngoài tuổi 400 mã tương ứng.
  private async loadEligibleAthlete(
    manager: EntityManager,
    athleteId: number,
    category: Category,
    event: Event,
  ): Promise<Athlete> {
    const athlete = await manager.findOne(Athlete, {
      where: { id: athleteId },
      lock: { mode: 'pessimistic_read' },
    });
    if (!athlete) throw new NotFoundException('ATHLETE_NOT_FOUND');
    if (!athlete.isActive) throw new BadRequestException('ATHLETE_INACTIVE');
    const error = checkAthleteEligibility(athlete, category, event.startTime);
    if (error) throw new BadRequestException(error);
    return athlete;
  }
}

// Khóa dòng giải (việc đầu tiên của mọi transaction ghi) và trả giải; không có thì 404 EVENT_NOT_FOUND.
async function lockEvent(
  manager: EntityManager,
  eventId: number,
): Promise<Event> {
  const event = await manager.findOne(Event, {
    where: { id: eventId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
  return event;
}

// Khóa giải của hồ sơ rồi đọc lại hồ sơ (trạng thái có thể vừa đổi trước khi lấy được khóa). Không có 404
// REGISTRATION_NOT_FOUND; dòng thành viên đội 400 REGISTRATION_IS_TEAM_MEMBER (thao tác trên hồ sơ trưởng đội).
async function lockEventOfRegistration(
  manager: EntityManager,
  id: number,
): Promise<{ registration: Registration; event: Event }> {
  const found = await manager.findOne(Registration, {
    where: { id },
    select: { id: true, eventId: true },
  });
  if (!found) throw new NotFoundException('REGISTRATION_NOT_FOUND');
  const event = await lockEvent(manager, found.eventId);
  const registration = await manager.findOne(Registration, { where: { id } });
  if (!registration) throw new NotFoundException('REGISTRATION_NOT_FOUND');
  if (registration.isLead === false) {
    throw new BadRequestException('REGISTRATION_IS_TEAM_MEMBER');
  }
  return { registration, event };
}

// Báo 409 EVENT_ENDED khi giải đã kết thúc (chặn tạo, duyệt).
function assertEventNotEnded(event: Event): void {
  if (event.status === 'ENDED') throw new ConflictException('EVENT_ENDED');
}

// Báo 409 REGISTRATION_STATUS_INVALID khi trạng thái hồ sơ không nằm trong `allowed`.
function assertStatusIn(
  registration: Registration,
  allowed: RegistrationStatus[],
): void {
  if (!allowed.includes(registration.status)) {
    throw new ConflictException('REGISTRATION_STATUS_INVALID');
  }
}

// Báo 409 CATEGORY_LOCKED khi hạng mục của hồ sơ đã khóa danh sách.
async function assertCategoryUnlocked(
  manager: EntityManager,
  categoryId: number,
): Promise<void> {
  const category = await manager.findOneOrFail(Category, {
    where: { id: categoryId },
  });
  if (category.isLocked) throw new ConflictException('CATEGORY_LOCKED');
}

// Trả id hồ sơ trưởng đội (hoặc cá nhân) và id các thành viên chưa xóa của nó.
async function findTeamIds(
  manager: EntityManager,
  leadId: number,
): Promise<number[]> {
  const members = await manager.find(Registration, {
    where: { parentId: leadId },
    select: { id: true },
  });
  return [leadId, ...members.map((member) => member.id)];
}

// Đổi trạng thái hồ sơ trưởng đội (hoặc cá nhân) và mọi thành viên chưa xóa.
async function setTeamStatus(
  manager: EntityManager,
  leadId: number,
  status: RegistrationStatus,
): Promise<void> {
  const ids = await findTeamIds(manager, leadId);
  await manager.update(
    Registration,
    { id: In(ids), deletedAt: IsNull() },
    { status },
  );
}

// Duyệt các hồ sơ trưởng đội/cá nhân `leadIds` cùng thành viên: chuyển CONFIRMED và chụp hồ sơ VĐV cho dòng chưa có
// bản chụp (dòng đã có, vd. bị loại rồi duyệt lại, giữ bản chụp BTC có thể đã sửa).
async function confirmTeams(
  manager: EntityManager,
  leadIds: number[],
): Promise<void> {
  if (leadIds.length === 0) return;
  const rows = await manager.find(Registration, {
    where: [{ id: In(leadIds) }, { parentId: In(leadIds) }],
    relations: { athlete: true },
  });
  await manager.update(
    Registration,
    { id: In(rows.map((row) => row.id)) },
    { status: 'CONFIRMED' },
  );
  for (const row of rows.filter((item) => item.snapshot === null)) {
    await manager.update(
      Registration,
      { id: row.id },
      { snapshot: toAthleteSnapshot(row.athlete) },
    );
  }
}

// Xóa mềm hồ sơ trưởng đội (hoặc cá nhân) và mọi thành viên, ghi trước cách xóa, lý do, admin xóa.
async function softDeleteTeam(
  manager: EntityManager,
  leadId: number,
  removal: Pick<Registration, 'removalType' | 'removedBy'> &
    Partial<Pick<Registration, 'removedReason'>>,
): Promise<void> {
  const ids = await findTeamIds(manager, leadId);
  await manager.update(Registration, { id: In(ids) }, removal);
  await manager.softDelete(Registration, { id: In(ids) });
}

/** Chụp đủ 7 trường hồ sơ gốc của VĐV thành bản chụp của giải (snake_case như response). */
export function toAthleteSnapshot(athlete: Athlete): IAthleteSnapshot {
  return {
    full_name: athlete.fullName,
    gender: athlete.gender,
    dob: athlete.dob,
    cccd: athlete.cccd,
    cccd_front_url: athlete.cccdFront,
    cccd_back_url: athlete.cccdBack,
    avatar_url: athlete.avatar,
  };
}

/** Lý do VĐV không đăng ký được vào hạng mục. */
export type EligibilityError =
  'GENDER_MISMATCH' | 'ATHLETE_DOB_REQUIRED' | 'AGE_OUT_OF_RANGE';

/** Năm (dương lịch) của một thời điểm theo giờ của giải (Việt Nam). */
export function getYearInEventTimeZone(date: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: EVENT_TIME_ZONE,
      year: 'numeric',
    }).format(date),
  );
}

/**
 * Kiểm VĐV đăng ký được vào hạng mục, theo thứ tự: giới tính (hạng mục không giới hạn thì bỏ qua) → có ngày sinh (chỉ
 * khi hạng mục giới hạn tuổi) → tuổi trong khoảng. Tuổi = năm của ngày bắt đầu giải (giờ Việt Nam) − năm sinh; cận null
 * là không giới hạn. Trả null khi đạt, không thì mã lỗi.
 */
export function checkAthleteEligibility(
  athlete: { gender: string; dob: string | null },
  category: {
    gender: string | null;
    ageMin: number | null;
    ageMax: number | null;
  },
  eventStartTime: Date,
): EligibilityError | null {
  if (category.gender !== null && category.gender !== athlete.gender) {
    return 'GENDER_MISMATCH';
  }
  if (category.ageMin === null && category.ageMax === null) return null;
  if (athlete.dob === null) return 'ATHLETE_DOB_REQUIRED';
  const age =
    getYearInEventTimeZone(eventStartTime) - Number(athlete.dob.slice(0, 4));
  if (category.ageMin !== null && age < category.ageMin) {
    return 'AGE_OUT_OF_RANGE';
  }
  if (category.ageMax !== null && age > category.ageMax) {
    return 'AGE_OUT_OF_RANGE';
  }
  return null;
}
