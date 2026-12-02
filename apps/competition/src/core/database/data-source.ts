// Danh sách entity và migration của competition, dùng chung cho cli.ts (migrate), TypeORM CLI (migration-generate).
// Thêm migration mới: thêm class vào cuối COMPETITION_MIGRATIONS. Xem rules/doi-schema-db.md.
import 'reflect-metadata';
import { buildTypeOrmOptions } from '@org/configuration/typeorm.options';
import { DataSource } from 'typeorm';
import { Athlete } from '../../features/athletes/entities/athlete.entity';
import { Category } from '../../features/categories/entities/category.entity';
import { Club } from '../../features/clubs/entities/club.entity';
import { Discipline } from '../../features/disciplines/entities/discipline.entity';
import { Event } from '../../features/events/entities/event.entity';
import { Match } from '../../features/matches/entities/match.entity';
import { Registration } from '../../features/registrations/entities/registration.entity';
import { CompetitionDay } from '../../features/schedules/entities/competition-day.entity';
import { Mat } from '../../features/schedules/entities/mat.entity';
import { InitCompetition1763950000000 } from './1763950000000-init-competition';
import { AlignClubsAthletesAndAddEventsCategories1795506381719 } from './1795506381719-AlignClubsAthletesAndAddEventsCategories';
import { ClubShortNameUniqueAmongLiveClubs1795506500000 } from './1795506500000-ClubShortNameUniqueAmongLiveClubs';
import { AddRegistrationsMatchesSchedules1796225777721 } from './1796225777721-AddRegistrationsMatchesSchedules';

export const COMPETITION_ENTITIES = [
  Club,
  Athlete,
  Discipline,
  Event,
  Category,
  Registration,
  CompetitionDay,
  Mat,
  Match,
];

// Theo thứ tự chạy; khai tường minh, không dùng glob vì webpack gộp code vào một file.
export const COMPETITION_MIGRATIONS = [
  InitCompetition1763950000000,
  AlignClubsAthletesAndAddEventsCategories1795506381719,
  ClubShortNameUniqueAmongLiveClubs1795506500000,
  AddRegistrationsMatchesSchedules1796225777721,
];

// Tạo DataSource (kết nối TypeORM) tới `databaseUrl`, chỉ nạp entity và migration của competition.
export function createCompetitionDataSource(databaseUrl: string): DataSource {
  return new DataSource(
    buildTypeOrmOptions(databaseUrl, {
      entities: COMPETITION_ENTITIES,
      migrations: COMPETITION_MIGRATIONS,
    }),
  );
}

// TypeORM CLI (npx nx run competition:migration-generate) đọc export default này; DATABASE_URL do Nx nạp từ apps/competition/.env.
export default createCompetitionDataSource(process.env.DATABASE_URL ?? '');
