import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DisciplinesModule } from '../disciplines/disciplines.module';
import { EventsModule } from '../events/events.module';
import {
  AdminCategoriesController,
  PublicCategoriesController,
} from './categories.controller';
import { CategoriesService } from './categories.service';
import { Category } from './entities/category.entity';

// Hạng mục của giải. Import EventsModule, DisciplinesModule (export TypeOrmModule) để inject Repository<Event>,
// Repository<Discipline> kiểm giải và loại hình khi tạo hạng mục.
@Module({
  imports: [
    TypeOrmModule.forFeature([Category]),
    EventsModule,
    DisciplinesModule,
  ],
  controllers: [PublicCategoriesController, AdminCategoriesController],
  providers: [CategoriesService],
  exports: [TypeOrmModule],
})
export class CategoriesModule {}
