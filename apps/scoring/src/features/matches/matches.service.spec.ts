import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { IMatchOpeningReply } from '@org/messaging/scoring-competition.contract';
import type { Model } from 'mongoose';
import type { CompetitionClient } from './competition.client';
import type { FinishMatchDto } from './dto/finish-match.dto';
import type { OpenMatchDto } from './dto/open-match.dto';
import type { SaveRoundDto } from './dto/save-round.dto';
import {
  decideOpening,
  MatchesService,
  toPublicScore,
  toScoreLookup,
} from './matches.service';
import type {
  MatchScore,
  MatchScoreRecord,
} from './schemas/match-score.schema';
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
    findOne: jest.Mock;
    find: jest.Mock;
  };
  let competition: {
    start: jest.Mock;
    abort: jest.Mock;
    dayPackage: jest.Mock;
    matchFinished: jest.Mock;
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
      findOne: jest.fn(),
      find: jest.fn(),
    };
    competition = {
      start: jest.fn(),
      abort: jest.fn(),
      dayPackage: jest.fn(),
      matchFinished: jest.fn(async () => undefined),
    };
    service = new MatchesService(
      model as unknown as Model<MatchScore>,
      competition as unknown as CompetitionClient,
    );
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

  describe('điều phối S1/E1', () => {
    const reply = (
      status: IMatchOpeningReply['status'],
      openId: string | null,
    ): IMatchOpeningReply => ({ matchId: 7, status, openId });
    const openDto = { openId: 'a', match: snapshot } as OpenMatchDto;
    const finishDto = {
      openId: 'a',
      ...result,
      match: snapshot,
    } as FinishMatchDto;

    it('decideOpening: FIGHTING cùng mã → write, mã khác → stale, FINISHED → finished', () => {
      expect(decideOpening(reply('FIGHTING', 'a'), 'a')).toBe('write');
      expect(decideOpening(reply('FIGHTING', 'b'), 'a')).toBe('stale');
      expect(decideOpening(reply('FINISHED', 'a'), 'a')).toBe('finished');
    });

    it('open: S1 trả FIGHTING cùng mã → ghi Mongo 1 lần, trả reply', async () => {
      const r = reply('FIGHTING', 'a');
      competition.start.mockResolvedValue(r);
      await expect(service.open(7, openDto)).resolves.toBe(r);
      expect(competition.start).toHaveBeenCalledWith({
        matchId: 7,
        openId: 'a',
      });
      expect(model.updateOne).toHaveBeenCalledTimes(1);
    });

    it('open: S1 trả FINISHED → 409 MATCH_ALREADY_FINISHED, không đụng Mongo', async () => {
      competition.start.mockResolvedValue(reply('FINISHED', null));
      await expect(service.open(7, openDto)).rejects.toThrow(
        new ConflictException('MATCH_ALREADY_FINISHED'),
      );
      expect(model.updateOne).not.toHaveBeenCalled();
    });

    it('open: S1 báo lỗi (MATCH_IS_BYE) → ném đúng lỗi đó, không đụng Mongo', async () => {
      const bye = new ConflictException('MATCH_IS_BYE');
      competition.start.mockRejectedValue(bye);
      await expect(service.open(7, openDto)).rejects.toBe(bye);
      expect(model.updateOne).not.toHaveBeenCalled();
    });

    it('open: S1 xong mà Mongo lỗi hạ tầng → hoàn tác S1 (abort cùng openId), ném lỗi gốc', async () => {
      competition.start.mockResolvedValue(reply('FIGHTING', 'a'));
      competition.abort.mockResolvedValue(reply('SCHEDULED', null));
      const down = new Error('mongo down');
      model.updateOne.mockRejectedValue(down);
      await expect(service.open(7, openDto)).rejects.toBe(down);
      expect(competition.abort).toHaveBeenCalledTimes(1);
      expect(competition.abort).toHaveBeenCalledWith({
        matchId: 7,
        openId: 'a',
      });
      expect(competition.start.mock.invocationCallOrder[0]).toBeLessThan(
        competition.abort.mock.invocationCallOrder[0],
      );
    });

    it('open: Mongo trả 409 (trận đã xong) → không hoàn tác S1', async () => {
      competition.start.mockResolvedValue(reply('FIGHTING', 'a'));
      model.updateOne.mockRejectedValue(duplicate());
      await expect(service.open(7, openDto)).rejects.toThrow(
        new ConflictException('MATCH_ALREADY_FINISHED'),
      );
      expect(competition.abort).not.toHaveBeenCalled();
    });

    it('open: hoàn tác cũng lỗi → vẫn ném lỗi Mongo gốc, không ném lỗi của abort', async () => {
      competition.start.mockResolvedValue(reply('FIGHTING', 'a'));
      competition.abort.mockRejectedValue(new Error('competition down'));
      const down = new Error('mongo down');
      model.updateOne.mockRejectedValue(down);
      await expect(service.open(7, openDto)).rejects.toBe(down);
      expect(competition.abort).toHaveBeenCalledTimes(1);
    });

    it('finish: Mongo trước, E1 sau, E1 mang đủ trường', async () => {
      await service.finish(7, finishDto);
      expect(model.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
        competition.matchFinished.mock.invocationCallOrder[0],
      );
      expect(competition.matchFinished).toHaveBeenCalledWith({
        matchId: 7,
        openId: 'a',
        winCorner: 'RED',
        resultType: 'DECISION',
        finishRound: null,
        finishTime: null,
        description: null,
      });
    });

    it.each(['STALE_OPEN_ID', 'RESULT_ALREADY_RECORDED'])(
      'finish: writeResult 409 %s → không gửi E1',
      async (code) => {
        model.updateOne.mockRejectedValue(duplicate());
        doc =
          code === 'STALE_OPEN_ID'
            ? { openId: 'khac', result: null }
            : { openId: 'a', result: { ...result, winCorner: 'BLUE' } };
        await expect(service.finish(7, finishDto)).rejects.toThrow(
          new ConflictException(code),
        );
        expect(competition.matchFinished).not.toHaveBeenCalled();
      },
    );

    it('finish: E1 reject 503 → ném 503', async () => {
      const down = new ServiceUnavailableException('BROKER_UNAVAILABLE');
      competition.matchFinished.mockRejectedValue(down);
      await expect(service.finish(7, finishDto)).rejects.toBe(down);
    });

    it('abort: S1 trước, rồi Mongo lọc result null', async () => {
      const r = reply('SCHEDULED', null);
      competition.abort.mockResolvedValue(r);
      await expect(service.abort(7, { openId: 'a' })).resolves.toBe(r);
      expect(competition.abort.mock.invocationCallOrder[0]).toBeLessThan(
        model.updateOne.mock.invocationCallOrder[0],
      );
      expect(model.updateOne.mock.calls[0][0]).toEqual({
        _id: 7,
        openId: 'a',
        result: null,
      });
    });

    it('abort: S1 vẫn FIGHTING với mã khác → 409 STALE_OPEN_ID, không xóa phiếu', async () => {
      competition.abort.mockResolvedValue(reply('FIGHTING', 'b'));
      await expect(service.abort(7, { openId: 'a' })).rejects.toMatchObject({
        status: 409,
        message: 'STALE_OPEN_ID',
      });
      expect(model.updateOne).not.toHaveBeenCalled();
    });

    it('abort: S1 báo trận đã FINISHED → 409, không xóa phiếu', async () => {
      competition.abort.mockResolvedValue(reply('FINISHED', 'a'));
      await expect(service.abort(7, { openId: 'a' })).rejects.toMatchObject({
        status: 409,
        message: 'MATCH_ALREADY_FINISHED',
      });
      expect(model.updateOne).not.toHaveBeenCalled();
    });
  });

  describe('điểm cho khán giả', () => {
    const changed = jest.fn();
    const finishDto = {
      openId: 'a',
      ...result,
      match: snapshot,
    } as unknown as FinishMatchDto;

    beforeEach(() => {
      changed.mockReset();
      service.onChange(changed);
    });

    it('chốt trận: Mongo đã lưu mà RabbitMQ lỗi → khán giả vẫn được báo', async () => {
      competition.matchFinished.mockRejectedValue(
        new ServiceUnavailableException('BROKER_UNAVAILABLE'),
      );
      await expect(service.finish(7, finishDto)).rejects.toThrow();
      expect(changed).toHaveBeenCalledWith(7);
    });

    it('lệnh bị từ chối (mã mở trận cũ) → không báo', async () => {
      model.updateOne.mockResolvedValue({ matchedCount: 0 });
      model.exists.mockResolvedValue({ _id: 7 });
      const dto = { openId: 'cu', judges: [sheet] } as unknown as SaveRoundDto;
      await expect(service.saveRound(7, 1, dto)).rejects.toThrow(
        new ConflictException('STALE_OPEN_ID'),
      );
      expect(changed).not.toHaveBeenCalled();
    });

    const doc = (over: Partial<MatchScoreRecord> = {}): MatchScoreRecord => ({
      _id: 7,
      openId: 'ma-mo-tran',
      eventId: 11,
      bout: 3,
      match: snapshot,
      rounds: { '2': [sheet], '1': [sheet] },
      result: null,
      createdAt: new Date('2026-12-24T01:00:00.000Z'),
      updatedAt: new Date('2026-12-24T02:00:00.000Z'),
      ...over,
    });

    it('trạng thái: chưa mở và đã hủy → waiting, đang đấu → live, đã chốt → finished', () => {
      expect(toPublicScore(7, null)).toEqual({
        matchId: 7,
        status: 'waiting',
        match: null,
        rounds: [],
        result: null,
        updatedAt: null,
      });
      // Đã hủy mở: hồ sơ còn thông tin của lần mở cũ, có thể lệch với lịch mới công bố, nên không trả.
      expect(toPublicScore(7, doc({ openId: null, rounds: {} }))).toMatchObject(
        { status: 'waiting', match: null },
      );
      expect(toPublicScore(7, doc()).status).toBe('live');
      expect(toPublicScore(7, doc({ result })).status).toBe('finished');
    });

    it('không lộ tên giám định, mã mở trận và mô tả bàn gõ tay', () => {
      const score = toPublicScore(
        7,
        doc({ result: { ...result, description: 'ghi chú nội bộ' } }),
      );
      const text = JSON.stringify(score);
      expect(text).not.toContain('GD 1');
      expect(text).not.toContain('ma-mo-tran');
      expect(text).not.toContain('ghi chú nội bộ');
      expect(score.rounds.map((r) => r.round)).toEqual([1, 2]);
      expect(score.match?.red).toEqual({ name: 'A', club: 'CLB A' });
    });
  });

  describe('tra phiếu', () => {
    // Hồ sơ Mongo (dạng lean) có phiếu hiệp 2 và hiệp 1, cố ý để sai thứ tự để kiểm sắp tăng dần.
    const record = (over: Partial<MatchScoreRecord> = {}): MatchScoreRecord =>
      ({
        _id: 7,
        eventId: 11,
        bout: 3,
        openId: 'a',
        match: snapshot,
        rounds: {
          '2': [{ ...sheet, seat: 'J2' }],
          '1': [{ ...sheet, red: { ...corner, minus_point: 1, finishes: 4 } }],
        },
        result: null,
        ...over,
      }) as unknown as MatchScoreRecord;

    it('toScoreLookup: null → notfound', () => {
      expect(toScoreLookup(null)).toEqual({ state: 'notfound' });
    });

    it('toScoreLookup: hồ sơ không có match (tạo từ finish thiếu thông tin) → notfound', () => {
      expect(toScoreLookup(record({ match: null }))).toEqual({
        state: 'notfound',
      });
    });

    it('toScoreLookup: có match, chưa có hiệp nào → nopoints kèm tên trận', () => {
      expect(toScoreLookup(record({ rounds: {} }))).toEqual({
        state: 'nopoints',
        match: { category: 'Nam 62kg', round: 'Tứ kết', red: 'A', blue: 'B' },
      });
    });

    it('toScoreLookup: chỉ có phiếu ghế bỏ qua (skipped) → nopoints', () => {
      const skipped = { ...sheet, skipped: true };
      expect(toScoreLookup(record({ rounds: { '1': [skipped] } })).state).toBe(
        'nopoints',
      );
    });

    it('toScoreLookup: trận chưa có kết quả → ok/live, hiệp sắp tăng dần, rút gọn góc', () => {
      const out = toScoreLookup(record());
      if (out.state !== 'ok') throw new Error('phải là ok');
      expect(out.source).toBe('live');
      expect(out.rounds.map((r) => r.round)).toEqual([1, 2]);
      expect(out.rounds[0].judges[0]).toEqual({
        judge: 'J1',
        approved: true,
        red: { tech: 2, win: 10, pen: 1, fin: 4 },
        blue: { tech: 0, win: 9, pen: 0, fin: 0 },
      });
    });

    it('toScoreLookup: trận đã có kết quả → source archive', () => {
      const out = toScoreLookup(record({ result }));
      expect(out.state === 'ok' && out.source).toBe('archive');
    });

    it('lookupScores: số trận sai dạng hoặc quá lớn → notfound, không hỏi Mongo', async () => {
      for (const bout of ['abc', '', '1.5', '-1', '2147483648']) {
        await expect(service.lookupScores(11, bout)).resolves.toEqual({
          state: 'notfound',
        });
      }
      expect(model.findOne).not.toHaveBeenCalled();
    });

    it('lookupScores: tìm theo (eventId, bout), lấy hồ sơ mới nhất', async () => {
      const sort = jest.fn(() => ({ lean: async () => record() }));
      model.findOne.mockReturnValue({ sort });
      const out = await service.lookupScores(11, '03');
      expect(model.findOne).toHaveBeenCalledWith({ eventId: 11, bout: 3 });
      expect(sort).toHaveBeenCalledWith({ updatedAt: -1 });
      expect(out.state).toBe('ok');
    });

    it('getDayScores: trận theo thứ tự sàn, ghép phiếu theo id, trận chưa có hồ sơ thì phiếu rỗng', async () => {
      const side = (name: string) => ({ name, club: 'CLB', known: true });
      const pkgMatch = (id: number, bout: number) => ({
        id,
        bout,
        category_name: 'Nam 62kg',
        round_label: 'Tứ kết',
        status: 'FINISHED',
        round_count: 2,
        round_seconds: 120,
        red: side('A'),
        blue: side('B'),
      });
      competition.dayPackage.mockResolvedValue({
        event_id: 11,
        event_name: 'Giải X',
        day: 1,
        date: '2026-12-12',
        published_at: null,
        slots: [
          {
            id: 1,
            name: 'Sàn 1',
            start_time: '08:00',
            started: true,
            matches: [pkgMatch(7, 3)],
          },
          {
            id: 2,
            name: 'Sàn 2',
            start_time: '08:00',
            started: false,
            matches: [pkgMatch(8, 4)],
          },
        ],
      });
      model.find.mockReturnValue({ lean: async () => [record({ result })] });
      const out = await service.getDayScores(11, 1);
      expect(competition.dayPackage).toHaveBeenCalledWith({
        eventId: 11,
        day: 1,
      });
      expect(model.find).toHaveBeenCalledWith({ _id: { $in: [7, 8] } });
      expect(out).toMatchObject({
        eventName: 'Giải X',
        day: 1,
        date: '2026-12-12',
      });
      expect(out.matches.map((m) => [m.slot, m.bout, m.rounds.length])).toEqual(
        [
          ['Sàn 1', 3, 2],
          ['Sàn 2', 4, 0],
        ],
      );
      expect(out.matches[0].result).toEqual(result);
      expect(out.matches[1].result).toBeNull();
    });

    it('getDayScores: ngày không có trận thì không hỏi Mongo', async () => {
      competition.dayPackage.mockResolvedValue({
        event_id: 11,
        event_name: 'X',
        day: 2,
        date: '2026-12-13',
        published_at: null,
        slots: [],
      });
      expect((await service.getDayScores(11, 2)).matches).toEqual([]);
      expect(model.find).not.toHaveBeenCalled();
    });
  });
});
