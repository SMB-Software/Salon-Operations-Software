import { Module } from '@nestjs/common';
import { DataExportController } from './data-export.controller.js';
import { DataExportService } from './data-export.service.js';

/** Tenant data export (Phase 7, G-12). Storage and audit come from global modules. */
@Module({
  controllers: [DataExportController],
  providers: [DataExportService],
})
export class DataExportModule {}
