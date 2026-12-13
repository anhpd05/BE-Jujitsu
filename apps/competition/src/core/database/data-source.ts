// Danh sách entity và migration của competition, dùng chung cho cli.ts (migrate), TypeORM CLI (migration-generate).
// Thêm migration mới: thêm class vào cuối COMPETITION_MIGRATIONS. Xem rules/doi-schema-db.md.
import 'reflect-metadata';
import { buildTypeOrmOptions } from '@org/configuration/typeorm.options';
import { DataSource } from 'typeorm';
import { Athlete } from '../../features/athletes/entities/athlete.entity';
import { Category } from '../../features/categories/entities/category.entity';
import { Club } from '../../features/clubs/entities/club.entity';
import { Discipline } from '../../features/disciplines/entities/discipline.entity';
import { EventReferee } from '../../features/event-referees/entities/event-referee.entity';
import { Event } from '../../features/events/entities/event.entity';
import { Match } from '../../features/matches/entities/match.entity';
import { Registration } from '../../features/registrations/entities/registration.entity';
import { Slot } from '../../features/schedules/entities/slot.entity';
import { WeighIn } from '../../features/weigh-in/entities/weigh-in.entity';
import { MedalAdjustment } from '../../features/results/entities/medal-adjustment.entity';
import { InitCompetition1763950000000 } from './1763950000000-init-competition';
import { AlignClubsAthletesAndAddEventsCategories1795506381719 } from './1795506381719-AlignClubsAthletesAndAddEventsCategories';
import { ClubShortNameUniqueAmongLiveClubs1795506500000 } from './1795506500000-ClubShortNameUniqueAmongLiveClubs';
import { AddEventAnnouncements1796218940294 } from './1796218940294-AddEventAnnouncements';
import { MoveAnnouncementsToMongo1796220000000 } from './1796220000000-MoveAnnouncementsToMongo';
import { AddRegistrationsMatchesSchedules1796225777721 } from './1796225777721-AddRegistrationsMatchesSchedules';
import { MergeDaysIntoSlots1796732050440 } from './1796732050440-MergeDaysIntoSlots';
import { DropMatsAndCompetitionDays1796732050441 } from './1796732050441-DropMatsAndCompetitionDays';
import { RemoveDrawAndNoContest1796745838094 } from './1796745838094-RemoveDrawAndNoContest';
import { Referee } from '../../features/referees/entities/referee.entity';
import { MatchSeat } from '../../features/referee-assignments/entities/match-seat.entity';
import { ProBout } from '../../features/pro/entities/pro-bout.entity';
import { ProEvent } from '../../features/pro/entities/pro-event.entity';
import { ProFighter } from '../../features/pro/entities/pro-fighter.entity';
import { ProLeague } from '../../features/pro/entities/pro-league.entity';
import { ProRankRow } from '../../features/pro/entities/pro-rank-row.entity';
import { ProRankTable } from '../../features/pro/entities/pro-rank-table.entity';
import { AddRefereesAndEventReferees1796752558975 } from './1796752558975-AddRefereesAndEventReferees';
import { AddProLeaguesAndFighters1796789124308 } from './1796789124308-AddProLeaguesAndFighters';
import { AddMatchOpenId1796792801285 } from './1796792801285-AddMatchOpenId';
import { AddWeighIns1796810295854 } from './1796810295854-AddWeighIns';
import { AddRefereeAssignments1796832971718 } from './1796832971718-AddRefereeAssignments';
import { RemoveRosterAndFixedRoles1796835033125 } from './1796835033125-RemoveRosterAndFixedRoles';
import { AddProImages1796861292993 } from './1796861292993-AddProImages';
import { AddMedalAdjustments1796900000000 } from './1796900000000-AddMedalAdjustments';

export const COMPETITION_ENTITIES = [
  Club,
  Athlete,
  Discipline,
  Event,
  Category,
  Registration,
  Slot,
  Match,
  Referee,
  EventReferee,
  MatchSeat,
  ProLeague,
  ProFighter,
  ProEvent,
  ProBout,
  ProRankTable,
  ProRankRow,
  WeighIn,
  MedalAdjustment,
];

// Theo thứ tự chạy; khai tường minh, không dùng glob vì webpack gộp code vào một file.
export const COMPETITION_MIGRATIONS = [
  InitCompetition1763950000000,
  AlignClubsAthletesAndAddEventsCategories1795506381719,
  ClubShortNameUniqueAmongLiveClubs1795506500000,
  AddEventAnnouncements1796218940294,
  MoveAnnouncementsToMongo1796220000000,
  AddRegistrationsMatchesSchedules1796225777721,
  MergeDaysIntoSlots1796732050440,
  DropMatsAndCompetitionDays1796732050441,
  RemoveDrawAndNoContest1796745838094,
  AddRefereesAndEventReferees1796752558975,
  AddProLeaguesAndFighters1796789124308,
  AddMatchOpenId1796792801285,
  AddWeighIns1796810295854,
  AddRefereeAssignments1796832971718,
  RemoveRosterAndFixedRoles1796835033125,
  AddProImages1796861292993,
  AddMedalAdjustments1796900000000,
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
