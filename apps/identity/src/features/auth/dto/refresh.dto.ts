import { IsString, Length } from 'class-validator';

export class RefreshDto {
  /** refresh_token lấy từ response của POST /auth/login hoặc POST /auth/refresh */
  @IsString()
  @Length(1, 200)
  refresh_token!: string;
}
