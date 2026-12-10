import { IsString, Length } from 'class-validator';

// Body POST /desk/login.
export class DeskLoginDto {
  /** Mã bàn trọng tài chính (VENUE_DESK_CODE trong .env của laptop). */
  @IsString()
  @Length(1, 128)
  code!: string;
}
