import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { MatchesModule } from '../matches/matches.module';
import { RegistrationsModule } from '../registrations/registrations.module';
import {
  AdminBracketsController,
  PublicBracketsController,
} from './brackets.controller';
import { BracketsService } from './brackets.service';

// Sơ đồ thi đấu của hạng mục; không có bảng riêng (trận nằm ở matches, trạng thái sơ đồ ở categories). Import module
// của hạng mục, hồ sơ (export TypeOrmModule) để đọc người tham gia, và MatchesModule để dựng response trận.
@Module({
  imports: [CategoriesModule, RegistrationsModule, MatchesModule],
  controllers: [AdminBracketsController, PublicBracketsController],
  providers: [BracketsService],
})
export class BracketsModule {}
