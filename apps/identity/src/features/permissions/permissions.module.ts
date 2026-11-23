import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminRouteScanner } from '@org/guards/admin-route-scanner';
import { Permission } from './entities/permission.entity';
import { PermissionSyncService } from './permission-sync.service';

// DiscoveryModule cung cấp DiscoveryService, MetadataScanner cho AdminRouteScanner.
@Module({
  imports: [DiscoveryModule, TypeOrmModule.forFeature([Permission])],
  providers: [AdminRouteScanner, PermissionSyncService],
})
export class PermissionsModule {}
