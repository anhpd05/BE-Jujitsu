import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminRouteScanner } from '@org/guards/admin-route-scanner';
import { Permission } from './entities/permission.entity';
import { AdminPermissionsController } from './permissions.controller';
import { PermissionSyncService } from './permission-sync.service';
import { PermissionsService } from './permissions.service';

// DiscoveryModule cung cấp DiscoveryService, MetadataScanner cho AdminRouteScanner.
@Module({
  imports: [DiscoveryModule, TypeOrmModule.forFeature([Permission])],
  controllers: [AdminPermissionsController],
  providers: [AdminRouteScanner, PermissionSyncService, PermissionsService],
})
export class PermissionsModule {}
