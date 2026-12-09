import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { AdminRouteScanner } from '@org/guards/admin-route-scanner';
import { AdminRouteCheckService } from './admin-route-check.service';

// DiscoveryModule cung cấp DiscoveryService, MetadataScanner cho AdminRouteScanner.
@Module({
  imports: [DiscoveryModule],
  providers: [AdminRouteScanner, AdminRouteCheckService],
})
export class AdminRouteCheckModule {}
