// Mọi thứ FE cần để POST multipart (file + các trường này) tới upload_url của Cloudinary.
export interface IUploadSignature {
  upload_url: string;
  api_key: string;
  timestamp: number;
  folder: string;
  allowed_formats: string;
  // Chỉ có ở ảnh CCCD ('authenticated'): FE gửi kèm như các trường khác, Cloudinary lưu ảnh dạng riêng tư.
  type?: string;
  signature: string;
  max_bytes: number;
}
