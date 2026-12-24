import { Module } from '@nestjs/common';

import { AttachmentsModule } from '../attachments/attachments.module';
import { FuelLogsModule } from '../fuel-logs/fuel-logs.module';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { RemindersModule } from '../reminders/reminders.module';
import { VehicleDocumentsModule } from '../vehicle-documents/vehicle-documents.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({
  imports: [
    VehiclesModule,
    FuelLogsModule,
    RemindersModule,
    MaintenanceModule,
    VehicleDocumentsModule,
    AttachmentsModule,
  ],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
