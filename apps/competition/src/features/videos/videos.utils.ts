import type { VideoRecord } from './schemas/video.schema';
import type { IVideoWithMatchLabel } from './types/videos.types';

// Lấy id video từ link YouTube (watch?v=… hoặc youtu.be/…); link lạ thì null.
export function youtubeIdOf(url: string): string | null {
  return /(?:[?&]v=|youtu\.be\/)([\w-]+)/.exec(url)?.[1] ?? null;
}

// Phần YouTube của response công khai: id để nhúng player, ảnh bìa để hiện danh sách (app, web không phải tự tách link).
export function toYoutubeFields(url: string) {
  const youtubeId = youtubeIdOf(url);
  return {
    youtube_id: youtubeId,
    thumbnail_url: youtubeId
      ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`
      : null,
  };
}

// Id trận lưu ở Mongo dạng chuỗi; đổi sang số như id trận ở mọi API khác. Giá trị cũ không phải số thì coi như không gắn.
export function matchIdOf(video: Pick<VideoRecord, 'matchId'>): number | null {
  return video.matchId && /^[1-9]\d{0,9}$/.test(video.matchId)
    ? Number(video.matchId)
    : null;
}

// Đổi video sang response cho fan: chỉ trường công khai.
export function toPublicVideoResponse({
  video,
  matchLabel,
}: IVideoWithMatchLabel) {
  return {
    id: video._id.toString(),
    title: video.title,
    url: video.url,
    ...toYoutubeFields(video.url),
    category: video.category,
    is_featured: video.isFeatured,
    view_count: video.viewCount,
    event_id: video.eventId,
    athlete_id: video.athleteId,
    match_id: matchIdOf(video),
    match_label: matchLabel,
    created_at: video.createdAt,
  };
}
