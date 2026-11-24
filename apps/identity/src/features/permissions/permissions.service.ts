import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  ALL_PERMISSIONS,
  isPermissionCode,
  type IPermissionDef,
} from '@org/contracts/permissions';
import { Repository } from 'typeorm';
import { Permission } from './entities/permission.entity';
import type { ICatalogPermission } from './types/permissions.types';

// Đọc danh mục quyền từ bảng permissions, kèm quyền phụ thuộc của từng quyền.
@Injectable()
export class PermissionsService {
  constructor(
    @InjectRepository(Permission)
    private readonly permissions: Repository<Permission>,
  ) {}

  // Trả các quyền có trong danh mục @org/contracts/permissions, sắp theo app_service, module, id; bỏ quyền cũ không còn trong danh mục.
  async listCatalog(): Promise<ICatalogPermission[]> {
    const rows = await this.permissions.find({
      order: { appService: 'ASC', module: 'ASC', id: 'ASC' },
    });
    const idByCode = new Map(rows.map((row) => [row.code, row.id]));
    return rows.flatMap((row) => {
      if (!isPermissionCode(row.code)) return [];
      const def: IPermissionDef = ALL_PERMISSIONS[row.code];
      const requireIds = (def.requires ?? []).flatMap((code) => {
        const id = idByCode.get(code);
        return id === undefined ? [] : [id];
      });
      return [{ permission: row, requireIds }];
    });
  }
}
