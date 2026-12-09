import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils';
import type { SaveMissionDto } from './dto/save-mission.dto';
import { Mission } from './entities/mission.entity';
import { UserMission } from './entities/user-mission.entity';

// Nhiệm vụ cho CMS. Xóa là xóa mềm; nhiệm vụ đã có fan nhận thưởng thì không xóa được (giữ lịch sử), chỉ tắt.
@Injectable()
export class MissionsService {
  constructor(
    @InjectRepository(Mission) private readonly missions: Repository<Mission>,
    @InjectRepository(UserMission)
    private readonly userMissions: Repository<UserMission>,
  ) {}

  // Trả mọi nhiệm vụ theo thứ tự hiển thị.
  listMissions(): Promise<Mission[]> {
    return this.missions.find({ order: { displayOrder: 'ASC', id: 'ASC' } });
  }

  // Thêm nhiệm vụ, trả nhiệm vụ vừa tạo; mã trùng thì 409 MISSION_CODE_EXISTS.
  async createMission(input: SaveMissionDto): Promise<Mission> {
    try {
      return await this.missions.save(
        this.missions.create({ code: input.code, ...toMissionColumns(input) }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('MISSION_CODE_EXISTS');
      }
      throw err;
    }
  }

  // Sửa nhiệm vụ (không đổi mã), trả bản sau khi sửa; không có thì 404 MISSION_NOT_FOUND.
  async updateMission(id: number, input: SaveMissionDto): Promise<Mission> {
    const result = await this.missions.update(
      { id, deletedAt: IsNull() },
      toMissionColumns(input),
    );
    if (!result.affected) throw new NotFoundException('MISSION_NOT_FOUND');
    return this.missions.findOneByOrFail({ id });
  }

  // Xóa mềm nhiệm vụ; đã có fan nhận thưởng thì 409 MISSION_IN_USE.
  async deleteMission(id: number): Promise<void> {
    if (!(await this.missions.existsBy({ id }))) {
      throw new NotFoundException('MISSION_NOT_FOUND');
    }
    if (
      await this.userMissions.existsBy({ missionId: id, status: 'CLAIMED' })
    ) {
      throw new ConflictException('MISSION_IN_USE');
    }
    await this.missions.softDelete({ id });
  }
}

// Đổi body sang cột entity (trừ `code`).
function toMissionColumns(input: SaveMissionDto) {
  return {
    title: input.title,
    icon: input.icon,
    reward: input.reward,
    target: input.target,
    period: input.period,
    action: input.action,
    tracking: input.tracking,
    displayOrder: input.display_order,
    isActive: input.is_active,
  };
}
