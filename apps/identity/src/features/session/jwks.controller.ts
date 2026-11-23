import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '@org/guards/auth.guard';
import { TokenService } from './token.service';

// GET /api/.well-known/jwks.json: service khác tải khóa công khai về để tự kiểm access token, không phải gọi identity mỗi request.
@Controller('.well-known')
export class JwksController {
  constructor(private readonly tokens: TokenService) {}

  // Trả danh sách khóa công khai (JWKS) để service khác tải về kiểm access token.
  @Public()
  @Get('jwks.json')
  @Header('Cache-Control', 'public, max-age=60, must-revalidate')
  getJwks() {
    return this.tokens.getPublicJwks();
  }
}
