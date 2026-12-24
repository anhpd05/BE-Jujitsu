import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  AdminBannersController,
  PublicBannersController,
} from './banners.controller';
import { BannersService } from './banners.service';
import { Banner, BannerSchema } from './schemas/banner.schema';

// Banner trang chủ app/web, lưu ở Mongo competition_content_db.
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Banner.name, schema: BannerSchema }]),
  ],
  controllers: [AdminBannersController, PublicBannersController],
  providers: [BannersService],
})
export class BannersModule {}
