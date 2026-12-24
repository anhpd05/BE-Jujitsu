import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThan, Not, Repository } from 'typeorm';
import { TICKET_SEATS_PER_ROW } from '../../common/constants';
import { TicketSession } from './entities/ticket-session.entity';
import { TicketZone } from './entities/ticket-zone.entity';
import { Ticket } from './entities/ticket.entity';
import type { ITicketSessionCreateInput } from './types/tickets.types';

// Buổi thi đấu có bán vé: fan xem buổi đang bán và ghế đã có người giữ; admin mở buổi mới, bật tắt bán.
@Injectable()
export class TicketSessionsService {
  constructor(
    @InjectRepository(TicketSession)
    private readonly sessions: Repository<TicketSession>,
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
  ) {}

  // Các buổi đang bán và chưa bắt đầu, sớm nhất trước, kèm khu theo thứ tự tạo.
  async listOnSale(now: Date): Promise<TicketSession[]> {
    return this.sessions.find({
      where: { isOnSale: true, startsAt: MoreThan(now) },
      relations: { zones: true },
      order: { startsAt: 'ASC', id: 'ASC', zones: { id: 'ASC' } },
    });
  }

  // Mọi buổi cho CMS, mới nhất trước.
  async listAll(): Promise<TicketSession[]> {
    return this.sessions.find({
      relations: { zones: true },
      order: { startsAt: 'DESC', id: 'DESC', zones: { id: 'ASC' } },
    });
  }

  // Ghế đang có người giữ hoặc đã mua, gom theo id khu.
  async findTakenSeats(zoneIds: number[]): Promise<Map<number, string[]>> {
    const takenByZone = new Map<number, string[]>();
    if (zoneIds.length === 0) return takenByZone;
    const tickets = await this.tickets.find({
      where: { zoneId: In(zoneIds), seat: Not(IsNull()) },
      select: { id: true, zoneId: true, seat: true },
      order: { seat: 'ASC' },
    });
    for (const { zoneId, seat } of tickets) {
      if (seat === null) continue;
      const taken = takenByZone.get(zoneId) ?? [];
      taken.push(seat);
      takenByZone.set(zoneId, taken);
    }
    return takenByZone;
  }

  // Tạo buổi cùng các khu trong một transaction. Giờ không hợp lệ → 400 TICKET_SESSION_TIME_INVALID; khu không gửi đúng
  // một trong seat_rows / capacity → 400 TICKET_ZONE_CAPACITY_INVALID.
  async createSession(
    input: ITicketSessionCreateInput,
    now: Date,
  ): Promise<TicketSession> {
    if (input.startsAt <= now || input.doorsOpenAt > input.startsAt) {
      throw new BadRequestException('TICKET_SESSION_TIME_INVALID');
    }
    const { zones, ...session } = input;
    const zoneRows = zones.map(({ seatRows, capacity, ...zone }) => {
      if ((seatRows === undefined) === (capacity === undefined)) {
        throw new BadRequestException('TICKET_ZONE_CAPACITY_INVALID');
      }
      const seats = capacity ?? (seatRows ?? 0) * TICKET_SEATS_PER_ROW;
      return {
        ...zone,
        seatRows: seatRows ?? 0,
        capacity: seats,
        available: seats,
      };
    });
    const sessionId = await this.sessions.manager.transaction(
      async (manager) => {
        const saved = await manager.save(
          manager.create(TicketSession, session),
        );
        await manager.save(
          zoneRows.map((zone) =>
            manager.create(TicketZone, { ...zone, sessionId: saved.id }),
          ),
        );
        return saved.id;
      },
    );
    return this.getSession(sessionId);
  }

  // Bật, tắt bán một buổi; không có thì 404.
  async setOnSale(id: number, isOnSale: boolean): Promise<TicketSession> {
    const session = await this.getSession(id);
    await this.sessions.update({ id }, { isOnSale });
    return { ...session, isOnSale };
  }

  // Trả buổi kèm khu; không có thì 404 TICKET_SESSION_NOT_FOUND.
  private async getSession(id: number): Promise<TicketSession> {
    const session = await this.sessions.findOne({
      where: { id },
      relations: { zones: true },
      order: { zones: { id: 'ASC' } },
    });
    if (!session) throw new NotFoundException('TICKET_SESSION_NOT_FOUND');
    return session;
  }
}
