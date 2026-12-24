import {
  VISIBILITY_CACHE_MAX,
  VISIBILITY_TTL_MS,
} from '../../common/constants';
import type { CompetitionClient } from './competition.client';
import { MatchVisibilityService } from './match-visibility.service';

describe('MatchVisibilityService', () => {
  const check = jest.fn();
  let service: MatchVisibilityService;

  beforeEach(() => {
    jest.useFakeTimers();
    check.mockReset();
    service = new MatchVisibilityService({
      matchPublicCheck: check,
    } as unknown as CompetitionClient);
  });
  afterEach(() => jest.useRealTimers());

  it('nhiều khán giả hỏi cùng lúc và trong 30 giây → một câu hỏi sang competition; hết hạn thì hỏi lại', async () => {
    check.mockResolvedValue({ isPublic: true });
    await expect(
      Promise.all([service.isPublic(7), service.isPublic(7)]),
    ).resolves.toEqual([true, true]);
    jest.advanceTimersByTime(VISIBILITY_TTL_MS - 1);
    await service.isPublic(7);
    expect(check).toHaveBeenCalledTimes(1);

    // BTC ẩn giải: hết hạn nhớ thì câu trả lời mới có hiệu lực.
    check.mockResolvedValue({ isPublic: false });
    jest.advanceTimersByTime(1);
    await expect(service.isPublic(7)).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('competition lỗi → ném lỗi và không nhớ, lần sau hỏi lại ngay', async () => {
    check.mockRejectedValueOnce(new Error('sập'));
    check.mockResolvedValueOnce({ isPublic: true });
    await expect(service.isPublic(7)).rejects.toThrow('sập');
    await expect(service.isPublic(7)).resolves.toBe(true);
  });

  it('dò quá nhiều mã trận → bỏ câu trả lời cũ nhất, không phình bộ nhớ', async () => {
    check.mockResolvedValue({ isPublic: false });
    for (let id = 1; id <= VISIBILITY_CACHE_MAX + 1; id++)
      await service.isPublic(id);
    check.mockClear();
    await service.isPublic(VISIBILITY_CACHE_MAX + 1);
    await service.isPublic(2);
    expect(check).not.toHaveBeenCalled();
    await service.isPublic(1);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
