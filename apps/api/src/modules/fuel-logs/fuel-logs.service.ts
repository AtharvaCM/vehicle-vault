import { AuditResourceType, Prisma } from '@prisma/client';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { FuelLog } from '@vehicle-vault/shared';

import { PrismaService } from '../../common/prisma/prisma.service';
import { createOnce } from '../../common/sync/create-once';
import { atRevision, checkingRevision } from '../../common/sync/expected-revision';
import { AuditService } from '../audit/audit.service';
import { ProductEventsService } from '../product-events/product-events.service';
import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { VehiclesService } from '../vehicles/vehicles.service';
import { VehicleAccessService } from '../vehicles/vehicle-access.service';
import { CreateFuelLogDto } from './dto/create-fuel-log.dto';
import { UpdateFuelLogDto } from './dto/update-fuel-log.dto';

@Injectable()
export class FuelLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vehiclesService: VehiclesService,
    private readonly auditService: AuditService,
    private readonly access: VehicleAccessService,
    private readonly productEvents: ProductEventsService,
  ) {}

  async getFuelLogsByVehicle(userId: string, vehicleId: string) {
    await this.vehiclesService.ensureVehicleExists(userId, vehicleId);

    const logs = await this.prisma.fuelLog.findMany({
      where: {
        vehicleId,
      },
      orderBy: {
        date: 'desc',
      },
    });

    return logs.map((log) => this.toFuelLog(log));
  }

  /** For the sync feed, which has already checked that the user may open them. */
  async getFuelLogsByIds(ids: string[]) {
    if (ids.length === 0) return [];
    const logs = await this.prisma.fuelLog.findMany({ where: { id: { in: ids } } });
    return logs.map((log) => this.toFuelLog(log));
  }

  async getFuelLogById(userId: string, logId: string) {
    const log = await this.prisma.fuelLog.findFirst({
      where: {
        id: logId,
        vehicle: { members: { some: { userId } } },
      },
    });

    if (!log) {
      throw new NotFoundException(`Fuel log ${logId} was not found`);
    }

    return this.toFuelLog(log);
  }

  async createFuelLog(userId: string, vehicleId: string, dto: CreateFuelLogDto) {
    await this.access.assertEditor(userId, vehicleId);

    const log = await createOnce({
      id: dto.id,
      find: async (id) => {
        const row = await this.prisma.withDeleted.fuelLog.findUnique({ where: { id } });
        return row && { row, deletedAt: row.deletedAt, isSameRecord: row.vehicleId === vehicleId };
      },
      create: () => this.insertFuelLog(userId, vehicleId, dto),
    });

    return this.toFuelLog(log);
  }

  private insertFuelLog(userId: string, vehicleId: string, dto: CreateFuelLogDto) {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.fuelLog.create({
        data: {
          ...(dto.id ? { id: dto.id } : {}),
          vehicleId,
          date: new Date(dto.date),
          odometer: dto.odometer,
          quantity: dto.quantity,
          price: dto.price,
          totalCost: dto.totalCost,
          isFullTank: dto.isFullTank ?? true,
          density: dto.density,
          paymentMethod: dto.paymentMethod,
          location: dto.location,
          notes: dto.notes,
        },
      });
      await this.auditService.track(tx, {
        actorUserId: userId,
        ownerUserId: userId,
        action: AUDIT_ACTIONS.fuel.created,
        resourceType: AuditResourceType.fuel_log,
        resourceId: created.id,
        after: created as unknown as Record<string, unknown>,
      });
      await this.bumpVehicleOdometer(tx, vehicleId, dto.odometer);
      await this.productEvents.recordFirst(tx, { name: 'first_fuel_logged', userId, vehicleId });
      return created;
    });
  }

  async createBulkFuelLogs(userId: string, vehicleId: string, dtos: CreateFuelLogDto[]) {
    await this.access.assertEditor(userId, vehicleId);

    return this.prisma.$transaction(async (tx) => {
      let count = 0;
      let maxOdometer = 0;
      for (const dto of dtos) {
        const created = await tx.fuelLog.create({
          data: {
            vehicleId,
            date: new Date(dto.date),
            odometer: dto.odometer,
            quantity: dto.quantity,
            price: dto.price,
            totalCost: dto.totalCost,
            isFullTank: dto.isFullTank ?? true,
            density: dto.density,
            paymentMethod: dto.paymentMethod,
            location: dto.location,
            notes: dto.notes,
          },
        });
        await this.auditService.track(tx, {
          actorUserId: userId,
          ownerUserId: userId,
          action: AUDIT_ACTIONS.fuel.created,
          resourceType: AuditResourceType.fuel_log,
          resourceId: created.id,
          after: { ...created, bulkImport: true } as unknown as Record<string, unknown>,
        });
        if (dto.odometer > maxOdometer) maxOdometer = dto.odometer;
        count += 1;
      }
      await this.bumpVehicleOdometer(tx, vehicleId, maxOdometer);
      if (count > 0) {
        await this.productEvents.recordFirst(tx, { name: 'first_fuel_logged', userId, vehicleId });
      }
      return { count };
    });
  }

  async updateFuelLog(
    userId: string,
    logId: string,
    dto: UpdateFuelLogDto,
    expectedRevision?: number,
  ) {
    const log = await this.prisma.fuelLog.findFirst({
      where: {
        id: logId,
        vehicle: { members: { some: { userId } } },
      },
    });

    if (!log) {
      throw new NotFoundException(`Fuel log ${logId} was not found`);
    }
    await this.access.assertEditor(userId, log.vehicleId);

    const updatedLog = await checkingRevision(expectedRevision, () =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.fuelLog.update({
          where: atRevision(logId, expectedRevision),
          data: {
            date: dto.date ? new Date(dto.date) : undefined,
            odometer: dto.odometer,
            quantity: dto.quantity,
            price: dto.price,
            totalCost: dto.totalCost,
            isFullTank: dto.isFullTank,
            density: dto.density,
            paymentMethod: dto.paymentMethod,
            location: dto.location,
            notes: dto.notes,
          },
        });
        await this.auditService.track(tx, {
          actorUserId: userId,
          ownerUserId: userId,
          action: AUDIT_ACTIONS.fuel.updated,
          resourceType: AuditResourceType.fuel_log,
          resourceId: logId,
          before: log as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        });
        if (dto.odometer !== undefined) {
          await this.bumpVehicleOdometer(tx, log.vehicleId as string, dto.odometer);
        }
        return updated;
      }),
    );

    return this.toFuelLog(updatedLog);
  }

  async deleteFuelLog(userId: string, logId: string, expectedRevision?: number) {
    const log = await this.prisma.fuelLog.findFirst({
      where: {
        id: logId,
        vehicle: { members: { some: { userId } } },
      },
    });

    if (!log) {
      throw new NotFoundException(`Fuel log ${logId} was not found`);
    }
    await this.access.assertEditor(userId, log.vehicleId);

    await checkingRevision(expectedRevision, () =>
      this.prisma.$transaction(async (tx) => {
        await tx.fuelLog.update({
          where: atRevision(logId, expectedRevision),
          data: { deletedAt: new Date() },
        });
        await this.auditService.track(tx, {
          actorUserId: userId,
          ownerUserId: userId,
          action: AUDIT_ACTIONS.fuel.deleted,
          resourceType: AuditResourceType.fuel_log,
          resourceId: logId,
          before: log as unknown as Record<string, unknown>,
        });
      }),
    );

    return {
      id: logId,
      deleted: true,
    };
  }

  private async bumpVehicleOdometer(
    tx: Prisma.TransactionClient,
    vehicleId: string,
    candidateOdometer: number,
  ) {
    const vehicle = await tx.vehicle.findUnique({
      where: { id: vehicleId },
      select: { odometer: true },
    });
    if (vehicle && candidateOdometer > vehicle.odometer) {
      await tx.vehicle.update({ where: { id: vehicleId }, data: { odometer: candidateOdometer } });
    }
  }

  private toFuelLog(
    log: Prisma.FuelLogUncheckedCreateInput & {
      id: string;
      createdAt: Date;
      updatedAt: Date;
      totalCost: Prisma.Decimal;
      price: Prisma.Decimal;
      date: Date;
    },
  ): FuelLog {
    return {
      id: log.id,
      vehicleId: log.vehicleId,
      date: log.date.toISOString(),
      odometer: log.odometer,
      quantity: log.quantity,
      price: Number(log.price),
      totalCost: Number(log.totalCost),
      isFullTank: log.isFullTank ?? true,
      density: log.density == null ? undefined : Number(log.density),
      paymentMethod: log.paymentMethod ?? undefined,
      location: log.location ?? undefined,
      notes: log.notes ?? undefined,
      revision: log.revision,
      createdAt: log.createdAt.toISOString(),
      updatedAt: log.updatedAt.toISOString(),
    };
  }
}
