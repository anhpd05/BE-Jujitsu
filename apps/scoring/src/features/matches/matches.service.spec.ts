import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Model } from 'mongoose';
import { MatchesService } from './matches.service';
import type { MatchScore } from './schemas/match-score.schema';
import type {
  ICornerSheet,
  IJudgeSheet,
  IMatchResult,
  IMatchSnapshot,
} from './types/matches.types';

const corner: ICornerSheet = {
  out_of_bound: 0,
  minus_point: 0,
  plus_2point: 1,
  takedown: 0,
  striking: 0,
  finishes: 0,
  warning: 0,
  technical: 2,
  winning: 10,
};
const sheet: IJudgeSheet = {
  seat: 'J1',
  name: 'GD 1',
  skipped: false,
  red: corner,
  blue: { ...corner, technical: 0, winning: 9 },
};
const snapshot: IMatchSnapshot = {
  eventId: 11,
  bout: 3,
  category: 'Nam 62kg',
  round: 'Tứ kết',
  red: { name: 'A', club: 'CLB A' },
  blue: { name: 'B', club: 'CLB B' },
};
const result: IMatchResult = {
  winCorner: 'RED',
  resultType: 'DECISION',
  finishRound: null,
  finishTime: null,
  description: null,
};
const duplicate = () => Object.assign(new Error('dup'), { code: 11000 });

describe('MatchesService', () => {
  let doc: { openId: string | null; result: IMatchResult | null } | null;
  let model: {
    updateOne: jest.Mock;
    exists: jest.Mock;
    findById: jest.Mock;
  };
  let service: MatchesService;

  beforeEach(() => {
    doc = null;
    model = {
      updateOne: jest.fn(async () => ({ matchedCount: 1 })),
      exists: jest.fn(),
      findById: jest.fn(() => ({
        select: () => ({ lean: async () => doc }),
      })),
    };
    service = new MatchesService(model as unknown as Model<MatchScore>);
  });

  describe('writeOpening', () => {
    it('lọc theo _id và result null (không có openId), dùng pipeline upsert', async () => {
      await service.writeOpening(7, 'a', snapshot);
      const [filter, update, options] = model.updateOne.mock.calls[0];
      expect(filter).toEqual({ _id: 7, result: null });
      expect(Array.isArray(update)).toBe(true);
      expect(options).toEqual(
        expect.objectContaining({
          upsert: true,
          updatePipeline: true,
          timestamps: false,
        }),
      );
    });

    it('hồ sơ đã có kết quả (E11000) → 409 MATCH_ALREADY_FINISHED', async () => {
      model.updateOne.mockRejectedValue(duplicate());
      await expect(service.writeOpening(7, 'a', snapshot)).rejects.toThrow(
        new ConflictException('MATCH_ALREADY_FINISHED'),
      );
    });
  });

  it('writeAbort chỉ khớp đúng openId và chưa có kết quả', async () => {
    await service.writeAbort(7, 'a');
    expect(model.updateOne.mock.calls[0][0]).toEqual({
      _id: 7,
      openId: 'a',
      result: null,
    });
  });

  describe('writeRound', () => {
    it('khớp → ghi vào rounds.<hiệp>, có runValidators', async () => {
      await expect(
        service.writeRound(7, 'a', 2, [sheet]),
      ).resolves.toBeUndefined();
      const [filter, update, options] = model.updateOne.mock.calls[0];
      expect(filter).toEqual({ _id: 7, openId: 'a' });
      expect(update).toEqual({ $set: { 'rounds.2': [sheet] } });
      expect(options).toEqual(expect.objectContaining({ runValidators: true }));
    });

    it('không khớp, chưa có hồ sơ → 404 MATCH_NOT_OPENED', async () => {
      model.updateOne.mockResolvedValue({ matchedCount: 0 });
      model.exists.mockResolvedValue(null);
      await expect(service.writeRound(7, 'a', 1, [sheet])).rejects.toThrow(
        new NotFoundException('MATCH_NOT_OPENED'),
      );
    });

    it('không khớp, đã có hồ sơ → 409 STALE_OPEN_ID', async () => {
      model.updateOne.mockResolvedValue({ matchedCount: 0 });
      model.exists.mockResolvedValue({ _id: 7 });
      await expect(service.writeRound(7, 'a', 1, [sheet])).rejects.toThrow(
        new ConflictException('STALE_OPEN_ID'),
      );
    });
  });

  describe('writeResult', () => {
    it('thành công → upsert có filter result null, $setOnInsert.match, runValidators', async () => {
      await service.writeResult(7, 'a', result, snapshot);
      const [filter, update, options] = model.updateOne.mock.calls[0];
      expect(filter).toEqual({ _id: 7, openId: 'a', result: null });
      expect(update.$set).toEqual({ result });
      expect(update.$setOnInsert.match).toEqual(snapshot);
      expect(options).toEqual(
        expect.objectContaining({ upsert: true, runValidators: true }),
      );
    });

    it('E11000, openId khác → 409 STALE_OPEN_ID', async () => {
      model.updateOne.mockRejectedValue(duplicate());
      doc = { openId: 'b', result: null };
      await expect(
        service.writeResult(7, 'a', result, snapshot),
      ).rejects.toThrow(new ConflictException('STALE_OPEN_ID'));
    });

    it('E11000, cùng openId, kết quả y hệt → coi là gửi lại', async () => {
      model.updateOne.mockRejectedValue(duplicate());
      doc = { openId: 'a', result: { ...result } };
      await expect(
        service.writeResult(7, 'a', result, snapshot),
      ).resolves.toBeUndefined();
    });

    it('E11000, cùng openId, winCorner khác → 409 RESULT_ALREADY_RECORDED', async () => {
      model.updateOne.mockRejectedValue(duplicate());
      doc = { openId: 'a', result: { ...result, winCorner: 'BLUE' } };
      await expect(
        service.writeResult(7, 'a', result, snapshot),
      ).rejects.toThrow(new ConflictException('RESULT_ALREADY_RECORDED'));
    });

    it('lỗi khác → ném lại đúng lỗi đó', async () => {
      const boom = new Error('mongo down');
      model.updateOne.mockRejectedValue(boom);
      await expect(service.writeResult(7, 'a', result, snapshot)).rejects.toBe(
        boom,
      );
      expect(model.findById).not.toHaveBeenCalled();
    });
  });
});
