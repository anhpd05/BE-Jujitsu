import { once } from 'node:events';
import {
  createServer,
  type IncomingHttpHeaders,
  request,
  type Server,
} from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ScoreSocketProxy } from './score-socket.proxy';

// Mở server trên cổng ngẫu nhiên của 127.0.0.1 và trả địa chỉ gốc.
async function listen(server: Server): Promise<string> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function closeServer(server: Server): Promise<void> {
  server.close();
  await once(server, 'close');
}

describe('ScoreSocketProxy', () => {
  const PATH = '/api/scoring/socket.io/?EIO=4&transport=websocket';
  let scoring: Server;
  let gateway: Server;
  let proxy: ScoreSocketProxy;
  let upgrades: { url?: string; headers: IncomingHttpHeaders }[];
  const open = new Set<Socket>();

  // Xin nâng cấp WebSocket qua gateway: trả socket khi được nhận, null khi gateway đóng kết nối.
  const upgrade = (path: string) =>
    new Promise<Socket | null>((resolve) => {
      const req = request({
        port: (gateway.address() as AddressInfo).port,
        host: '127.0.0.1',
        path,
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'x-user-id': 'admin',
        },
      });
      req.on('upgrade', (_res, socket) => resolve(socket));
      req.on('error', () => resolve(null));
      req.end();
    });

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    upgrades = [];
    scoring = createServer();
    scoring.on('upgrade', (req, socket: Socket) => {
      upgrades.push({ url: req.url, headers: req.headers });
      open.add(socket);
      socket.on('error', () => undefined);
      socket.on('end', () => socket.end()); // như thư viện ws: đầu kia đóng thì đóng theo
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
      );
      socket.on('data', (data) => socket.write(data));
    });
    const scoringUrl = await listen(scoring);
    proxy = new ScoreSocketProxy(
      new ConfigService({ SCORING_URL: scoringUrl }),
    );
    gateway = createServer();
    gateway.on('upgrade', proxy.handleUpgrade);
    gateway.on('connection', (socket) => open.add(socket));
    await listen(gateway);
  });

  afterEach(async () => {
    open.forEach((socket) => socket.destroy());
    open.clear();
    for (const server of [gateway, scoring])
      if (server.listening) await closeServer(server);
    jest.restoreAllMocks();
  });

  it('đường điểm trực tiếp → dữ liệu đi hai chiều, path giữ nguyên, header x-user-* bị bỏ', async () => {
    const socket = await upgrade(PATH);
    socket?.write('ping');
    const [data] = await once(socket as Socket, 'data');
    expect(String(data)).toBe('ping');
    expect(upgrades[0].url).toBe(PATH);
    expect(upgrades[0].headers['x-user-id']).toBeUndefined();
  });

  it.each([
    '/',
    '/socket.io/?EIO=4&transport=websocket',
    '/api/identity/socket.io/',
    '/api/scoring/venue/day-package',
    '/api/scoring/socket.io/../venue',
  ])('đường khác %s → đóng kết nối, không tới service', async (path) => {
    await expect(upgrade(path)).resolves.toBeNull();
    expect(upgrades).toEqual([]);
  });

  // Hai đầu nối nhau; `leave` ngắt một đầu, đầu còn lại phải được gateway đóng theo.
  it.each<[string, (client: Socket, upstream: Socket) => void]>([
    ['scoring ngắt', (_client, upstream) => upstream.destroy()],
    ['máy khách ngắt', (client) => client.resetAndDestroy()],
  ])(
    '%s → gateway không giữ lại kết nối nào, kể cả khi máy khách không tự đóng',
    async (_name, leave) => {
      const { port } = gateway.address() as AddressInfo;
      // allowHalfOpen: máy khách nhận báo đóng mà không đóng phần của mình.
      const client = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
      client.on('error', () => undefined);
      const upgraded = once(scoring, 'upgrade');
      client.write(
        `GET ${PATH} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
      );
      const [, upstream] = await upgraded;
      await once(client, 'data');
      client.resume();

      leave(client, upstream);
      const countConnections = async () => {
        const counts = await Promise.all(
          [gateway, scoring].map((server) =>
            promisify(server.getConnections.bind(server))(),
          ),
        );
        return counts.reduce((sum, count) => sum + count, 0);
      };
      for (let i = 0; i < 50 && (await countConnections()) > 0; i++)
        await sleep(20);
      expect(await countConnections()).toBe(0);
      client.destroy();
    },
  );

  it('tắt gateway khi còn người xem → ngắt họ, server HTTP đóng được ngay', async () => {
    const socket = (await upgrade(PATH)) as Socket;
    const disconnected = once(socket, 'close');
    socket.resume();
    proxy.onModuleDestroy();
    gateway.close();
    await Promise.all([once(gateway, 'close'), disconnected]);
  });

  it('scoring tắt → đóng kết nối, gateway vẫn chạy', async () => {
    await closeServer(scoring);
    await expect(upgrade(PATH)).resolves.toBeNull();
    expect(gateway.listening).toBe(true);
  });
});
