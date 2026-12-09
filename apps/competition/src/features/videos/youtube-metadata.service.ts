import {
  BadGatewayException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  YOUTUBE_OEMBED_TIMEOUT_MS,
  YOUTUBE_OEMBED_URL,
} from '../../common/constants';
import type { IYoutubeMetadata } from './types/videos.types';

// Lấy tên video và kênh từ YouTube oEmbed (công khai, không cần khóa API). Host oEmbed cố định, link của người dùng chỉ
// đi vào tham số url nên không thể trỏ request sang chỗ khác.
@Injectable()
export class YoutubeMetadataService {
  // Hỏi YouTube về một link đã qua kiểm dạng; video không có hoặc bị khóa thì 404 YOUTUBE_VIDEO_NOT_FOUND, YouTube không
  // trả lời kịp hoặc trả lỗi khác thì 502 YOUTUBE_UNAVAILABLE.
  async fetchMetadata(videoUrl: string): Promise<IYoutubeMetadata> {
    const endpoint = `${YOUTUBE_OEMBED_URL}?format=json&url=${encodeURIComponent(videoUrl)}`;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        signal: AbortSignal.timeout(YOUTUBE_OEMBED_TIMEOUT_MS),
      });
    } catch {
      throw new BadGatewayException('YOUTUBE_UNAVAILABLE');
    }
    // oEmbed trả 400 cho link sai dạng, 401 cho video bị khóa nhúng, 404 cho video không có.
    if ([400, 401, 403, 404].includes(response.status)) {
      throw new NotFoundException('YOUTUBE_VIDEO_NOT_FOUND');
    }
    if (!response.ok) throw new BadGatewayException('YOUTUBE_UNAVAILABLE');
    const body = (await response.json()) as {
      title?: unknown;
      author_name?: unknown;
      thumbnail_url?: unknown;
    };
    return {
      title: typeof body.title === 'string' ? body.title : '',
      channel: typeof body.author_name === 'string' ? body.author_name : '',
      thumbnailUrl:
        typeof body.thumbnail_url === 'string' ? body.thumbnail_url : null,
    };
  }
}
