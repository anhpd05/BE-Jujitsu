import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { DeskService } from '../desk/desk.service';
import { isSeatPosition, JudgesService } from './judges.service';
import { MatchesService, parseMatchResult } from './matches.service';
import {
  parseConfirm,
  parseRound,
  parseScoreEdit,
  parseScoreUpdate,
  parseSheetTarget,
  ScoresService,
} from './scores.service';
import {
  parseMedicalCommand,
  parseTimerCommand,
  TimersService,
} from './timers.service';
import type {
  IStateEvent,
  JudgeAck,
  MedicalEvent,
  NextMatchAck,
  RoundAck,
  TimerAck,
  TimerEvent,
} from './types/matches.types';

// Vai của tab: desk = bàn trọng tài chính, Tablet (cần token bàn); judge = máy giám định đã ghép ghế (token =
// judgeId như MMA); pending = máy giám định đang nhập PIN; display = màn trình chiếu. pending và display không cần
// đăng nhập vì venue chỉ nghe 127.0.0.1.
const ROLES = ['desk', 'display', 'pending', 'judge'] as const;
type VenueRole = (typeof ROLES)[number];

/** Ack của lệnh socket: lệnh của venue, hoặc lỗi chung (sai vai, payload sai, Redis lỗi). */
type SocketAck =
  | TimerAck
  | JudgeAck
  | RoundAck
  | NextMatchAck
  | {
      ok: false;
      code:
        | 'DESK_TOKEN_INVALID'
        | 'JUDGE_SESSION_INVALID'
        | 'COMMAND_INVALID'
        | 'VENUE_ERROR';
    };

// Kênh realtime của mọi tab trên laptop. Server phát một sự kiện `state` (trận + giờ server + outbox) khi tab nối vào
// và sau mỗi thay đổi. Lệnh dùng tên sự kiện của MMA (timer_start, submit_pin, approve_judge, score_update…), trả ack
// {ok, code}. Socket.IO nằm ở origin của venue (đường /socket.io), không theo prefix api/venue.
@WebSocketGateway()
export class MatchesGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  private readonly logger = new Logger(MatchesGateway.name);

  @WebSocketServer() private readonly server!: Server;

  constructor(
    private readonly matchesService: MatchesService,
    private readonly timersService: TimersService,
    private readonly judgesService: JudgesService,
    private readonly scoresService: ScoresService,
    private readonly deskService: DeskService,
  ) {}

  // Dữ liệu trận đổi (lệnh, mở trận, hết giờ, ghép ghế) → phát cho mọi tab.
  afterInit() {
    this.matchesService.onChange(() => void this.broadcast());
  }

  // Kiểm vai trong handshake.auth {role, token}; sai vai hoặc thiếu token còn hạn → báo `auth_error` rồi ngắt.
  // Redis lỗi → đóng đường truyền để tab tự nối lại. Hàm không bao giờ reject (Nest không bắt lỗi của nó).
  async handleConnection(client: Socket): Promise<void> {
    // Lệnh có thể tới trước khi kiểm xong (tab nối lại rồi bấm ngay), nên lệnh chờ chính promise này thay vì đọc vai.
    const role: Promise<VenueRole | null> = this.authenticate(client);
    client.data.role = role;
    try {
      const resolved = await role;
      if (!resolved) {
        client.disconnect(true);
        return;
      }
      if (resolved === 'judge')
        this.matchesService.judgeConnected(client.data.judgeId);
      client.emit('state', await this.snapshot());
    } catch (err) {
      // Nest gọi hàm này rồi bỏ qua promise: lỗi lọt ra là unhandled rejection, Node dừng cả venue (Redis rớt
      // ECONNRESET đúng lúc tab nối lại). Không disconnect(true): FE coi đó là bị đuổi và không tự nối lại; đóng
      // đường truyền thì socket.io phía FE thấy "transport close", nối lại sau 1–5 giây khi Redis đã lên.
      this.logger.warn(`Chưa nhận được tab mới: ${errorText(err)}`);
      client.conn.close();
    }
  }

  // Không bao giờ reject, cùng lý do với handleConnection.
  async handleDisconnect(client: Socket): Promise<void> {
    // Kiểm vai lúc nối đã lỗi (handleConnection đã log): tab chưa được tính online nên không có gì để dọn.
    const role = await (client.data.role as Promise<VenueRole | null>).catch(
      () => null,
    );
    if (role === 'judge')
      this.matchesService.judgeDisconnected(client.data.judgeId);
    if (role === 'pending' && client.data.pendingToken)
      await this.judgesService
        .dropPending(client.data.pendingToken)
        .catch((err: unknown) => this.logger.warn(errorText(err)));
  }

  private async authenticate(client: Socket): Promise<VenueRole | null> {
    const auth = client.handshake.auth as { role?: unknown; token?: unknown };
    const role = ROLES.find((r) => r === auth.role);
    let allowed = role === 'display' || role === 'pending';
    if (role === 'desk') allowed = await this.deskService.isValid(auth.token);
    if (role === 'judge') {
      const session = await this.judgesService.session(auth.token);
      allowed = !!session;
      if (session) client.data.judgeId = session.judgeId;
    }
    if (!allowed) {
      client.emit('auth_error', {
        code:
          role === 'judge'
            ? 'JUDGE_SESSION_INVALID'
            : role
              ? 'DESK_TOKEN_INVALID'
              : 'ROLE_INVALID',
      });
      return null;
    }
    client.data.token = auth.token;
    return role ?? null;
  }

  // ── Đồng hồ (bàn) ──

  @SubscribeMessage('timer_start')
  timerStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_start', payload);
  }

  @SubscribeMessage('timer_pause')
  timerPause(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_pause', payload);
  }

  @SubscribeMessage('timer_reset')
  timerReset(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_reset', payload);
  }

  @SubscribeMessage('timer_adjust')
  timerAdjust(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_adjust', payload);
  }

  @SubscribeMessage('timer_set_duration')
  timerSetDuration(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'timer_set_duration', payload);
  }

  // ── Đồng hồ phụ (bàn): ném ngã và nghỉ giữa hiệp theo hiệp, y tế theo trận ──

  @SubscribeMessage('takedown_start')
  takedownStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'takedown_start', payload);
  }

  @SubscribeMessage('takedown_stop')
  takedownStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'takedown_stop', payload);
  }

  @SubscribeMessage('takedown_reset')
  takedownReset(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'takedown_reset', payload);
  }

  @SubscribeMessage('break_start')
  breakStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'break_start', payload);
  }

  @SubscribeMessage('break_stop')
  breakStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'break_stop', payload);
  }

  @SubscribeMessage('break_close')
  breakClose(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'break_close', payload);
  }

  @SubscribeMessage('break_adjust')
  breakAdjust(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runTimer(client, 'break_adjust', payload);
  }

  @SubscribeMessage('medical_start')
  medicalStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runMedical(client, 'medical_start', payload);
  }

  @SubscribeMessage('medical_stop')
  medicalStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runMedical(client, 'medical_stop', payload);
  }

  @SubscribeMessage('medical_adjust')
  medicalAdjust(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runMedical(client, 'medical_adjust', payload);
  }

  // ── Ghép ghế ──

  // Máy giám định gửi PIN + ghế; gửi lại thì bỏ yêu cầu cũ của chính máy này.
  @SubscribeMessage('submit_pin')
  submitPin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(client, 'pending', 'submit_pin', async () => {
      const { pincode, position } = (payload ?? {}) as {
        pincode?: unknown;
        position?: unknown;
      };
      if (
        typeof pincode !== 'string' ||
        !/^\d{6}$/.test(pincode) ||
        !isSeatPosition(position)
      )
        return { ok: false, code: 'COMMAND_INVALID' };
      if (client.data.pendingToken)
        await this.judgesService.dropPending(client.data.pendingToken);
      const result = await this.judgesService.submitPin(
        client.id,
        pincode,
        position,
      );
      if (!result.ok) return result;
      client.data.pendingToken =
        'pendingToken' in result ? result.pendingToken : undefined;
      return { ok: true };
    });
  }

  @SubscribeMessage('approve_judge')
  approveJudge(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(client, 'desk', 'approve_judge', async () => {
      const token = pendingTokenOf(payload);
      if (!token) return { ok: false, code: 'COMMAND_INVALID' };
      const result = await this.judgesService.approve(token);
      if (!result.ok || !('decision' in result)) return result;
      const { socketId, judgeId, position } = result.decision;
      this.server.to(socketId).emit('pin_approved', { judgeId, position });
      return { ok: true };
    });
  }

  @SubscribeMessage('reject_judge')
  rejectJudge(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(client, 'desk', 'reject_judge', async () => {
      const token = pendingTokenOf(payload);
      if (!token) return { ok: false, code: 'COMMAND_INVALID' };
      const result = await this.judgesService.reject(token);
      if (!result.ok || !('decision' in result)) return result;
      this.server.to(result.decision.socketId).emit('pin_rejected', {});
      return { ok: true };
    });
  }

  @SubscribeMessage('remove_judge')
  removeJudge(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(client, 'desk', 'remove_judge', async () => {
      const position = (payload as { position?: unknown } | null)?.position;
      if (!isSeatPosition(position))
        return { ok: false, code: 'COMMAND_INVALID' };
      const result = await this.judgesService.remove(position);
      if (!result.ok) return result;
      if ('judgeId' in result && result.judgeId)
        await this.kickJudge(result.judgeId);
      return { ok: true };
    });
  }

  // ── Phiếu điểm (giám định) ──

  @SubscribeMessage('score_update')
  scoreUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(client, 'judge', 'score_update', async () => {
      const update = parseScoreUpdate(payload);
      if (!update) return { ok: false, code: 'COMMAND_INVALID' };
      return this.scoresService.scoreUpdate(client.data.judgeId, update);
    });
  }

  @SubscribeMessage('score_submit')
  scoreSubmit(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(client, 'judge', 'score_submit', async () => {
      const target = parseSheetTarget(payload);
      if (!target) return { ok: false, code: 'COMMAND_INVALID' };
      return this.scoresService.submit(client.data.judgeId, target);
    });
  }

  @SubscribeMessage('score_reopen')
  scoreReopen(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(client, 'judge', 'score_reopen', async () => {
      const target = parseSheetTarget(payload);
      if (!target) return { ok: false, code: 'COMMAND_INVALID' };
      return this.scoresService.reopen(client.data.judgeId, target);
    });
  }

  // ── Hiệp và trận (bàn) ──
  // Payload luôn có `matchId` của trận màn hình đang hiện: hộp thoại mở từ trận cũ không ghi nhầm sang trận mới mở
  // (khác trận hiện hành → STALE_COMMAND).

  // Duyệt cả hiệp; máy của ghế bị bỏ qua được báo riêng (score_round_skipped như MMA) để hiện "phiếu không được tính".
  @SubscribeMessage('score_approve')
  scoreApprove(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runOnMatch(client, 'score_approve', payload, async (target) => {
      const round = parseRound(payload);
      if (!round) return { ok: false, code: 'COMMAND_INVALID' };
      const result = await this.scoresService.approve(target, round);
      if (!result.ok) return result;
      const skipped = new Set(result.skipped);
      for (const socket of await this.server.fetchSockets())
        if (skipped.has(socket.data.judgeId))
          socket.emit('score_round_skipped', { round });
      return { ok: true };
    });
  }

  @SubscribeMessage('score_edit')
  scoreEdit(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runOnMatch(client, 'score_edit', payload, async (target) => {
      const edit = parseScoreEdit(payload);
      if (!edit) return { ok: false, code: 'COMMAND_INVALID' };
      return this.scoresService.edit(target, edit);
    });
  }

  @SubscribeMessage('confirm_round')
  confirmRound(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runOnMatch(client, 'confirm_round', payload, async (target) => {
      const confirm = parseConfirm(payload);
      if (!confirm) return { ok: false, code: 'COMMAND_INVALID' };
      return this.scoresService.confirm(
        target,
        confirm.round,
        confirm.confirmed,
      );
    });
  }

  // Payload {matchId, force?}: force = true tạo hiệp phụ dù trận chưa hòa (sau khi bàn xác nhận OT_CONFIRM_REQUIRED).
  @SubscribeMessage('start_ot')
  startOt(@ConnectedSocket() client: Socket, @MessageBody() payload: unknown) {
    return this.runOnMatch(client, 'start_ot', payload, (target) =>
      this.matchesService.startOt(
        target,
        (payload as { force?: unknown }).force === true,
      ),
    );
  }

  @SubscribeMessage('reset_all')
  resetAll(@ConnectedSocket() client: Socket, @MessageBody() payload: unknown) {
    return this.runOnMatch(client, 'reset_all', payload, (target) =>
      this.matchesService.resetAll(target),
    );
  }

  @SubscribeMessage('update_match_result')
  updateMatchResult(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runOnMatch(
      client,
      'update_match_result',
      payload,
      async (target) => {
        const result = parseMatchResult(payload);
        if (!result) return { ok: false, code: 'COMMAND_INVALID' };
        return this.matchesService.updateResult(target, result);
      },
    );
  }

  // Ack {ok: true, next}: next là id trận vừa mở, null khi sàn hết trận kế (sàn giữ trận cũ).
  @SubscribeMessage('next_match')
  nextMatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.runOnMatch(client, 'next_match', payload, (target) =>
      this.matchesService.nextMatch(target),
    );
  }

  // Phát trạng thái mới nhất cho mọi tab đang nối.
  async broadcast(): Promise<void> {
    try {
      this.server.emit('state', await this.snapshot());
    } catch (err) {
      // Redis lỗi: tab giữ trạng thái cũ, lần phát sau sẽ đúng lại; không làm hỏng lệnh đã ghi xong.
      this.logger.warn(`Không phát được state: ${errorText(err)}`);
    }
  }

  // Đọc trạng thái trong hàng ghi: ảnh chụp không xen giữa một lượt ghi, và ảnh chụp sau luôn mới hơn ảnh trước, nên
  // tab nhận theo thứ tự phát không bị ảnh cũ đè ảnh mới.
  private snapshot(): Promise<IStateEvent> {
    return this.matchesService.exclusive(() =>
      this.matchesService.stateEvent(),
    );
  }

  // Lệnh bàn nhắm một trận: payload phải có `matchId` là số nguyên dương.
  private runOnMatch(
    client: Socket,
    event: string,
    payload: unknown,
    task: (target: number) => Promise<SocketAck>,
  ): Promise<SocketAck> {
    return this.run(client, 'desk', event, async () => {
      const target = (payload as { matchId?: unknown } | null)?.matchId;
      return typeof target === 'number' &&
        Number.isInteger(target) &&
        target > 0
        ? task(target)
        : { ok: false, code: 'COMMAND_INVALID' };
    });
  }

  private runTimer(
    client: Socket,
    event: TimerEvent,
    payload: unknown,
  ): Promise<SocketAck> {
    return this.run(client, 'desk', event, async () => {
      const parsed = parseTimerCommand(event, payload);
      if (!parsed) return { ok: false, code: 'COMMAND_INVALID' };
      return this.timersService.command(parsed.target, parsed.command);
    });
  }

  // Lệnh y tế theo trận: payload {matchId, corner} (+ seconds cho adjust).
  private runMedical(
    client: Socket,
    event: MedicalEvent,
    payload: unknown,
  ): Promise<SocketAck> {
    return this.runOnMatch(client, event, payload, async (target) => {
      const command = parseMedicalCommand(event, payload);
      if (!command) return { ok: false, code: 'COMMAND_INVALID' };
      return this.timersService.medicalCommand(target, command);
    });
  }

  // Khung chung của lệnh: đúng vai, phiên còn hạn (kiểm lại mỗi lệnh: "Rời bàn", bàn gỡ ghế hay hết 24 giờ thì lệnh
  // sau bị từ chối), lỗi bất ngờ → VENUE_ERROR.
  private async run(
    client: Socket,
    need: VenueRole,
    event: string,
    task: () => Promise<SocketAck>,
  ): Promise<SocketAck> {
    try {
      const role = await (client.data.role as Promise<VenueRole | null>);
      if (need === 'desk') {
        if (
          role !== 'desk' ||
          !(await this.deskService.isValid(client.data.token))
        )
          return { ok: false, code: 'DESK_TOKEN_INVALID' };
      } else if (need === 'judge') {
        if (
          role !== 'judge' ||
          !(await this.judgesService.session(client.data.judgeId))
        )
          return { ok: false, code: 'JUDGE_SESSION_INVALID' };
      } else if (role !== need) {
        return { ok: false, code: 'COMMAND_INVALID' };
      }
      return await task();
    } catch (err) {
      this.logger.error(`Lệnh ${event} lỗi: ${errorText(err)}`);
      return { ok: false, code: 'VENUE_ERROR' };
    }
  }

  // Máy của ghế bị gỡ hoặc bị người khác thay: báo rồi ngắt, máy đó về màn nhập PIN.
  private async kickJudge(judgeId: string) {
    for (const socket of await this.server.fetchSockets()) {
      if (socket.data.judgeId !== judgeId) continue;
      socket.emit('judge_removed', {});
      socket.disconnect(true);
    }
  }
}

function pendingTokenOf(payload: unknown): string | null {
  const token = (payload as { pendingToken?: unknown } | null)?.pendingToken;
  return typeof token === 'string' && /^[0-9a-f]{32}$/.test(token)
    ? token
    : null;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
