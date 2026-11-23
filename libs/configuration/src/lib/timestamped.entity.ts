import { CreateDateColumn, DeleteDateColumn, UpdateDateColumn } from 'typeorm';

// Ba cột thời gian mọi bảng Postgres đều có (như timestamps của Mongoose, thêm xóa mềm). Entity của service kế thừa class này.
// deleted_at có giá trị = dòng đã xóa mềm. Đọc bằng find/findOne/findOneBy tự bỏ dòng đó (muốn thấy thì withDeleted: true;
// QueryBuilder SELECT thì .withDeleted()). update() và SQL thô KHÔNG tự lọc: phải tự thêm điều kiện deletedAt IsNull().
// Không có @Entity: không phải bảng dùng chung, mỗi service tự khai bảng của mình.
export abstract class TimestampedEntity {
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  // TypeORM tự ghi giờ hiện tại mỗi lần save/update dòng.
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  // softDelete() ghi giờ xóa, restore() đặt lại null.
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;
}
