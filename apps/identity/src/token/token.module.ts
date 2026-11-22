import { Module } from '@nestjs/common';
import { JwksController } from './jwks.controller';
import { TokenService } from './token.service';

@Module({
  controllers: [JwksController],
  providers: [TokenService],
  exports: [TokenService],
})
export class TokenModule {}
