// Mọi thứ FE cần để POST multipart (file + các trường này) tới upload_url của Cloudinary.
export interface IUploadSignature {
  upload_url: string;
  api_key: string;
  timestamp: number;
  folder: string;
  allowed_formats: string;
  signature: string;
  max_bytes: number;
}
