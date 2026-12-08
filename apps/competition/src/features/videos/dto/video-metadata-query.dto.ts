import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength } from 'class-validator';
import {
  VIDEO_URL_MAX_LENGTH,
  YOUTUBE_URL_PATTERN,
} from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Query của GET /admin/videos/metadata: link YouTube cần lấy tên.
export class VideoMetadataQueryDto {
  /**
   * Link YouTube cần lấy tiêu đề
   * @example "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
   */
  @Transform(trimStringField)
  @IsString()
  @MaxLength(VIDEO_URL_MAX_LENGTH)
  @Matches(YOUTUBE_URL_PATTERN, { message: 'url phải là link YouTube hợp lệ' })
  url!: string;
}
