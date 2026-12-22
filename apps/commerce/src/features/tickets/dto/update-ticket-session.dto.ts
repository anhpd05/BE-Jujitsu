import { IsBoolean } from 'class-validator';

// Bật, tắt bán vé của một buổi. Vé đã bán không bị ảnh hưởng.
export class UpdateTicketSessionDto {
  @IsBoolean()
  is_on_sale!: boolean;
}
