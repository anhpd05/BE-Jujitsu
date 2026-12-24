import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { MongooseModule } from '@nestjs/mongoose';
import { quorumQueueOptions } from '@org/messaging/rabbitmq-tcp.transport';
import { MATCH_FINISHED_QUEUE } from '@org/messaging/scoring-competition.contract';
import {
  COMPETITION_RMQ,
  COMPETITION_TCP,
  RMQ_CLIENT_SOCKET_OPTIONS,
} from '../../common/constants';
import { CompetitionClient } from './competition.client';
import { MatchVisibilityService } from './match-visibility.service';
import {
  AdminMatchScoresController,
  PublicMatchScoresController,
  VenueMatchesController,
} from './matches.controller';
import { MatchesService } from './matches.service';
import { MatchScore, MatchScoreSchema } from './schemas/match-score.schema';
import { ScoresGateway } from './scores.gateway';
import { VenueApiKeyGuard } from './venue-api-key.guard';

// Phiếu đã duyệt từng hiệp và kết quả trận, lưu ở Mongo scoring_db; gọi competition qua S1 (TCP) và E1 (RabbitMQ).
// Cả hai client nối lười ở lần gọi đầu nên không chặn khởi động: broker hay competition chết thì scoring vẫn chạy.
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchScore.name, schema: MatchScoreSchema },
    ]),
    ClientsModule.registerAsync([
      {
        name: COMPETITION_TCP,
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: config.getOrThrow<string>('COMPETITION_TCP_HOST'),
            port: config.getOrThrow<number>('COMPETITION_TCP_PORT'),
          },
        }),
      },
      {
        name: COMPETITION_RMQ,
        inject: [ConfigService],
        // Queue phải khai đúng tham số quorum của competition (quorumQueueOptions), sai là broker trả 406.
        useFactory: (config: ConfigService) => ({
          transport: Transport.RMQ,
          options: {
            urls: [config.getOrThrow<string>('RABBITMQ_URL')],
            queue: MATCH_FINISHED_QUEUE,
            queueOptions: quorumQueueOptions(MATCH_FINISHED_QUEUE),
            persistent: true,
            socketOptions: RMQ_CLIENT_SOCKET_OPTIONS,
          },
        }),
      },
    ]),
  ],
  controllers: [
    VenueMatchesController,
    AdminMatchScoresController,
    PublicMatchScoresController,
  ],
  providers: [
    MatchesService,
    CompetitionClient,
    VenueApiKeyGuard,
    MatchVisibilityService,
    ScoresGateway,
  ],
  exports: [MatchesService, CompetitionClient],
})
export class MatchesModule {}
