import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { SystemPrismaService } from './system-prisma.service.js';

/**
 * Two clients, two database roles (docs/05-multi-tenancy-design.md):
 *  - PrismaService        salon_app     RLS applies; all tenant data access
 *  - SystemPrismaService  salon_system  cross-tenant flows only (lint-restricted)
 */
@Global()
@Module({
  providers: [PrismaService, SystemPrismaService],
  exports: [PrismaService, SystemPrismaService],
})
export class DatabaseModule {}
