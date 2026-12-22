import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { AnyBulkWriteOperation, Model } from 'mongoose';
import { Banner, type BannerRecord } from './schemas/banner.schema';
import type { IBannerChanges, IBannerCreateInput } from './types/banners.types';

const NOT_DELETED = { deletedAt: null };

// Banner trang chủ (Mongo). Xóa là xóa mềm; thứ tự hiển thị luôn được giữ liền 0..n-1 nên CMS đổi vị trí bằng `position`.
@Injectable()
export class BannersService {
  constructor(
    @InjectModel(Banner.name) private readonly banners: Model<Banner>,
  ) {}

  // Mọi banner chưa xóa (cả banner tắt hoặc ngoài thời gian hiện) theo thứ tự hiển thị, cho CMS.
  listBanners(): Promise<BannerRecord[]> {
    return this.findOrdered();
  }

  // Banner fan đang thấy: đang bật, đã tới startsAt (hoặc không đặt) và chưa tới endsAt (hoặc không đặt).
  listActiveBanners(now: Date = new Date()): Promise<BannerRecord[]> {
    return this.banners
      .find({
        ...NOT_DELETED,
        isActive: true,
        $and: [
          { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
          { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
        ],
      })
      .sort({ displayOrder: 1, _id: 1 })
      .lean<BannerRecord[]>();
  }

  // Thêm banner vào vị trí `position` (không có thì cuối); thời gian hiện sai thì 400 BANNER_INVALID_PERIOD.
  async createBanner(input: IBannerCreateInput): Promise<BannerRecord> {
    const startsAt = input.startsAt ?? null;
    const endsAt = input.endsAt ?? null;
    assertValidPeriod(startsAt, endsAt);
    const created = await this.banners.create({
      title: input.title,
      imageUrl: input.imageUrl,
      linkUrl: input.linkUrl ?? null,
      isActive: input.isActive ?? true,
      startsAt,
      endsAt,
      displayOrder: 0,
    });
    const id = created._id.toString();
    await this.placeAt(id, input.position);
    return this.findOrThrow(id);
  }

  // Sửa các trường có gửi (gồm bật/tắt, vị trí); body rỗng thì 400 EMPTY_UPDATE, không có thì 404 BANNER_NOT_FOUND.
  async updateBanner(
    id: string,
    changes: IBannerChanges,
  ): Promise<BannerRecord> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    const current = await this.findOrThrow(id);
    const { position, ...fields } = changes;
    // Kiểm theo giá trị sau khi sửa: chỉ đổi một đầu cũng không được làm khoảng thời gian ngược.
    assertValidPeriod(
      fields.startsAt !== undefined ? fields.startsAt : current.startsAt,
      fields.endsAt !== undefined ? fields.endsAt : current.endsAt,
    );
    if (Object.keys(fields).length > 0) {
      await this.banners.updateOne(
        { _id: id, ...NOT_DELETED },
        { $set: fields },
      );
    }
    if (position !== undefined) await this.placeAt(id, position);
    return this.findOrThrow(id);
  }

  // Xóa mềm banner rồi đánh lại thứ tự các banner còn lại; không có thì 404 BANNER_NOT_FOUND.
  async deleteBanner(id: string): Promise<void> {
    const result = await this.banners.updateOne(
      { _id: id, ...NOT_DELETED },
      { $set: { deletedAt: new Date() } },
    );
    if (result.matchedCount === 0) {
      throw new NotFoundException('BANNER_NOT_FOUND');
    }
    await this.renumber(await this.findOrdered());
  }

  // Chuyển banner `id` tới vị trí (tính từ 1, vượt cuối thì về cuối; không có vị trí thì để cuối) rồi đánh lại thứ tự.
  private async placeAt(id: string, position: number | undefined) {
    const ordered = await this.findOrdered();
    const target = ordered.find((item) => item._id.toString() === id);
    if (!target) return;
    const others = ordered.filter((item) => item !== target);
    const index =
      position === undefined
        ? others.length
        : Math.min(Math.max(position - 1, 0), others.length);
    others.splice(index, 0, target);
    await this.renumber(others);
  }

  // Ghi displayOrder = 0..n-1 theo thứ tự của mảng trong một lần gọi Mongo; chỉ ghi dòng có thứ tự đổi.
  private async renumber(ordered: BannerRecord[]): Promise<void> {
    const operations: AnyBulkWriteOperation<Banner>[] = ordered
      .map((item, index) => ({ item, index }))
      .filter(({ item, index }) => item.displayOrder !== index)
      .map(({ item, index }) => ({
        updateOne: {
          filter: { _id: item._id, ...NOT_DELETED },
          update: { $set: { displayOrder: index } },
        },
      }));
    if (operations.length > 0) await this.banners.bulkWrite(operations);
  }

  // Banner chưa xóa theo thứ tự hiển thị (_id làm thứ tự phụ để ổn định khi trùng displayOrder).
  private findOrdered(): Promise<BannerRecord[]> {
    return this.banners
      .find(NOT_DELETED)
      .sort({ displayOrder: 1, _id: 1 })
      .lean<BannerRecord[]>();
  }

  // Tìm banner chưa xóa; không có thì 404 BANNER_NOT_FOUND.
  private async findOrThrow(id: string): Promise<BannerRecord> {
    const banner = await this.banners
      .findOne({ _id: id, ...NOT_DELETED })
      .lean<BannerRecord>();
    if (!banner) throw new NotFoundException('BANNER_NOT_FOUND');
    return banner;
  }
}

// Có cả hai mốc thì ends_at phải sau starts_at, không thì 400 BANNER_INVALID_PERIOD.
function assertValidPeriod(startsAt: Date | null, endsAt: Date | null): void {
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new BadRequestException('BANNER_INVALID_PERIOD');
  }
}
