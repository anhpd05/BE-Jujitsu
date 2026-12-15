import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AthletesModule } from '../athletes/athletes.module';
import { MatchesModule } from '../matches/matches.module';
import { RegistrationsModule } from '../registrations/registrations.module';
import { Video, VideoSchema } from '../videos/schemas/video.schema';
import { PublicAthletesController } from './athlete-profiles.controller';
import { AthleteProfilesService } from './athlete-profiles.service';

// Hồ sơ VĐV công khai cho app. Tách khỏi athletes vì videos đã import athletes: đặt ở đó sẽ thành vòng phụ thuộc.
// Chỉ đọc: Repository<Athlete|Registration|Match> từ module chủ, model Video đăng ký lại (cùng collection).
@Module({
  imports: [
    AthletesModule,
    RegistrationsModule,
    MatchesModule,
    MongooseModule.forFeature([{ name: Video.name, schema: VideoSchema }]),
  ],
  controllers: [PublicAthletesController],
  providers: [AthleteProfilesService],
  exports: [AthleteProfilesService],
})
export class AthleteProfilesModule {}
