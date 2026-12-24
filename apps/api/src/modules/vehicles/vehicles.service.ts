import { Prisma, VehicleRole } from '@prisma/client';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FuelType,
  VehicleCreateRequestSchema,
  VehicleRole as SharedVehicleRole,
  VehicleType,
  VehicleUpdateSchema,
  type CreateVehicleRequest,
  type UpdateVehicleInput,
  type Vehicle,
  type VehicleServiceIntervalMap,
} from '@vehicle-vault/shared';

import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { createOnce } from '../../common/sync/create-once';
import { atRevision, checkingRevision } from '../../common/sync/expected-revision';
import { SupabaseStorageService } from '../../common/storage/supabase-storage.service';
import { AuditService } from '../audit/audit.service';
import { ProductEventsService } from '../product-events/product-events.service';
import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { AuditResourceType } from '@prisma/client';
import type { CreateVehicleDto } from './dto/create-vehicle.dto';
import type { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { MaintenanceIntervalResolver } from './maintenance-interval.resolver';
import { VehicleAccessService } from './vehicle-access.service';
import { VehicleCatalogLinkerService } from './vehicle-catalog-linker.service';

/** The linked variant's body type, and nothing else from the catalog. */
const CATALOG_BODY_TYPE = {
  select: { spec: { select: { bodyType: true } } },
} satisfies Prisma.VehicleCatalogVariantDefaultArgs;

function bodyTypeOf(variant: { spec: { bodyType: string | null } | null } | null): string | null {
  return variant?.spec?.bodyType?.trim() || null;
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: SupabaseStorageService,
    private readonly auditService: AuditService,
    private readonly access: VehicleAccessService,
    private readonly catalogLinker: VehicleCatalogLinkerService,
    private readonly intervalResolver: MaintenanceIntervalResolver,
    private readonly productEvents: ProductEventsService,
  ) {}

  async getAllVehicles(userId: string) {
    const vehicles = await this.prisma.vehicle.findMany({
      where: { members: { some: { userId } } },
      include: {
        members: { where: { userId }, select: { role: true }, take: 1 },
        catalogVariant: CATALOG_BODY_TYPE,
      },
      orderBy: { createdAt: 'desc' },
    });
    return vehicles.map(({ members, catalogVariant, ...vehicle }) =>
      this.toVehicle(vehicle, members?.[0]?.role ?? null, bodyTypeOf(catalogVariant)),
    );
  }

  /** The user's vehicles among `ids`, each with their role on it. */
  async getVehiclesByIds(userId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const vehicles = await this.prisma.vehicle.findMany({
      where: { id: { in: ids }, members: { some: { userId } } },
      include: {
        members: { where: { userId }, select: { role: true }, take: 1 },
        catalogVariant: CATALOG_BODY_TYPE,
      },
    });
    return vehicles.map(({ members, catalogVariant, ...vehicle }) => ({
      ...this.toVehicle(vehicle, null, bodyTypeOf(catalogVariant)),
      revision: vehicle.revision,
      currentUserRole: members[0]!.role as SharedVehicleRole,
    }));
  }

  async listVehicles(userId: string, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const start = (page - 1) * limit;
    const where: Prisma.VehicleWhereInput = { members: { some: { userId } } };
    const [vehicles, total] = await this.prisma.$transaction([
      this.prisma.vehicle.findMany({
        where,
        include: {
          members: { where: { userId }, select: { role: true }, take: 1 },
          catalogVariant: CATALOG_BODY_TYPE,
        },
        skip: start,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.vehicle.count({ where }),
    ]);

    return {
      data: vehicles.map(({ members, catalogVariant, ...vehicle }) =>
        this.toVehicle(vehicle, members?.[0]?.role ?? null, bodyTypeOf(catalogVariant)),
      ),
      meta: { page, limit, total },
    };
  }

  async getVehicleById(userId: string, vehicleId: string) {
    const role = await this.access.assert(userId, vehicleId, VehicleRole.viewer);
    const found = await this.prisma.vehicle.findUnique({
      where: { id: vehicleId },
      include: { catalogVariant: CATALOG_BODY_TYPE },
    });
    if (!found) {
      throw new NotFoundException(`Vehicle ${vehicleId} was not found`);
    }
    const { catalogVariant, ...vehicle } = found;
    return this.toVehicle(vehicle, role, bodyTypeOf(catalogVariant));
  }

  /**
   * Put away the expiry prompt a new vehicle lands on, whether it was answered
   * or skipped. Unaudited and outside a transaction, like a dashboard snooze:
   * it records that a question was asked, not a change to the vehicle. The
   * first dismissal stands, so a second call cannot restart the clock.
   */
  async dismissSetupPrompt(userId: string, vehicleId: string) {
    const role = await this.access.assert(userId, vehicleId, VehicleRole.editor);
    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!vehicle) {
      throw new NotFoundException(`Vehicle ${vehicleId} was not found`);
    }
    if (vehicle.setupPromptDismissedAt) {
      return this.toVehicle(vehicle, role);
    }

    const updated = await this.prisma.vehicle.update({
      where: { id: vehicleId },
      data: { setupPromptDismissedAt: new Date() },
    });

    return this.toVehicle(updated, role);
  }

  async ensureVehicleExists(userId: string, vehicleId: string) {
    return this.getVehicleById(userId, vehicleId);
  }

  /**
   * Resolved service intervals for one vehicle, so clients can render "due" and
   * "overdue" from the same numbers the alert and forecast engines use rather
   * than restating their own.
   */
  async getServiceIntervals(userId: string, vehicleId: string): Promise<VehicleServiceIntervalMap> {
    const vehicle = await this.getVehicleById(userId, vehicleId);

    return this.intervalResolver.resolveForVehicle({
      catalogVariantId: vehicle.catalogVariantId,
      vehicleType: vehicle.vehicleType,
      fuelType: vehicle.fuelType,
    });
  }

  async createVehicle(userId: string, payload: CreateVehicleDto) {
    // Attribution for the product event, not a vehicle column.
    const { fromCatalogIntent, id, ...input } = this.validateCreateVehicleInput(payload);

    try {
      const vehicle = await createOnce({
        id,
        find: async (storedId) => {
          const row = await this.prisma.withDeleted.vehicle.findUnique({
            where: { id: storedId },
          });
          return row && { row, deletedAt: row.deletedAt, isSameRecord: row.userId === userId };
        },
        create: () => this.insertVehicle(userId, id, input, fromCatalogIntent),
      });
      return this.toVehicle(vehicle, VehicleRole.owner);
    } catch (error) {
      this.handleVehicleConstraintError(error);
      throw error;
    }
  }

  private async insertVehicle(
    userId: string,
    id: string | undefined,
    input: Omit<CreateVehicleRequest, 'fromCatalogIntent' | 'id'>,
    fromCatalogIntent: true | undefined,
  ) {
    // Auto-link to catalog when caller did not supply catalogVariantId.
    let catalogVariantId: string | null | undefined = input.catalogVariantId;
    let catalogGenerationId: string | null | undefined;
    if (!catalogVariantId) {
      const resolved = await this.catalogLinker.resolveCatalogLink({
        make: input.make,
        model: input.model,
        year: input.year,
        vehicleType: input.vehicleType,
        fuelType: input.fuelType,
      });
      catalogVariantId = resolved.variantId ?? undefined;
      catalogGenerationId = resolved.generationId ?? undefined;
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.vehicle.create({
        data: {
          ...(id ? { id } : {}),
          userId,
          ...input,
          catalogVariantId,
          catalogGenerationId,
          purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null,
          purchasePrice: input.purchasePrice ?? null,
          purchaseOdometer: input.purchaseOdometer ?? null,
          engineOilGrade: input.engineOilGrade ?? null,
          engineOilLitres: input.engineOilLitres ?? null,
          members: {
            create: { userId, role: VehicleRole.owner },
          },
        },
      });
      await this.auditService.track(tx, {
        actorUserId: userId,
        ownerUserId: userId,
        action: AUDIT_ACTIONS.vehicle.created,
        resourceType: AuditResourceType.vehicle,
        resourceId: created.id,
        before: null,
        after: created as unknown as Record<string, unknown>,
      });
      await this.productEvents.record(tx, {
        name: 'vehicle_created',
        userId,
        vehicleId: created.id,
        ...(fromCatalogIntent ? { properties: { fromCatalogIntent: true } } : {}),
      });
      return created;
    });
  }

  async updateVehicle(
    userId: string,
    vehicleId: string,
    payload: UpdateVehicleDto,
    expectedRevision?: number,
  ) {
    const role = await this.access.assert(userId, vehicleId, VehicleRole.editor);
    const before = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!before) {
      throw new NotFoundException(`Vehicle ${vehicleId} was not found`);
    }
    const input = this.validateUpdateVehicleInput(payload);

    // Re-link to catalog when identifying fields change and caller did not
    // override catalogVariantId explicitly. The variant counts: a variant
    // typed by hand or cleared comes with no catalogVariantId, and keeping the
    // old link would leave it describing the previous trim.
    const willRelink =
      input.catalogVariantId === undefined &&
      (input.make !== undefined ||
        input.model !== undefined ||
        input.variant !== undefined ||
        input.year !== undefined ||
        input.fuelType !== undefined ||
        input.vehicleType !== undefined);

    let relinkedVariantId: string | null = null;
    let relinkedGenerationId: string | null = null;
    if (willRelink) {
      const resolved = await this.catalogLinker.resolveCatalogLink({
        make: input.make ?? before.make,
        model: input.model ?? before.model,
        year: input.year ?? before.year,
        vehicleType: input.vehicleType ?? before.vehicleType,
        fuelType: input.fuelType ?? before.fuelType,
      });
      relinkedVariantId = resolved.variantId;
      relinkedGenerationId = resolved.generationId;
    }

    try {
      const { purchaseDate, ...rest } = input;
      const vehicle = await checkingRevision(expectedRevision, () =>
        this.prisma.$transaction(async (tx) => {
          const updated = await tx.vehicle.update({
            where: atRevision(vehicleId, expectedRevision),
            data: {
              ...rest,
              ...(purchaseDate !== undefined
                ? { purchaseDate: purchaseDate ? new Date(purchaseDate) : null }
                : {}),
              ...(willRelink
                ? {
                    catalogVariantId: relinkedVariantId,
                    catalogGenerationId: relinkedGenerationId,
                  }
                : {}),
            },
          });
          await this.auditService.track(tx, {
            actorUserId: userId,
            ownerUserId: before.userId,
            action: AUDIT_ACTIONS.vehicle.updated,
            resourceType: AuditResourceType.vehicle,
            resourceId: vehicleId,
            before: before as unknown as Record<string, unknown>,
            after: updated as unknown as Record<string, unknown>,
          });
          return updated;
        }),
      );

      return this.toVehicle(vehicle, role);
    } catch (error) {
      this.handleVehicleConstraintError(error);
      throw error;
    }
  }

  /**
   * The one-number odometer update on the dashboard. It refuses a reading below
   * the stored one: this path is for the odometer moving forward, and the edit
   * form stays the place to correct a mistyped value. The same reading again is
   * accepted, since it confirms the odometer is current and moves "updated ago".
   */
  async updateOdometer(userId: string, vehicleId: string, odometer: number) {
    const role = await this.access.assert(userId, vehicleId, VehicleRole.editor);
    const before = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!before) {
      throw new NotFoundException(`Vehicle ${vehicleId} was not found`);
    }
    if (odometer < before.odometer) {
      throw new BadRequestException({
        message: `The odometer already reads ${before.odometer.toLocaleString('en-IN')} km, so a lower reading can't be saved here. To correct a mistyped reading, edit the vehicle.`,
      });
    }

    const vehicle = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.vehicle.update({
        where: { id: vehicleId },
        data: { odometer },
      });
      await this.auditService.track(tx, {
        actorUserId: userId,
        ownerUserId: before.userId,
        action: AUDIT_ACTIONS.vehicle.updated,
        resourceType: AuditResourceType.vehicle,
        resourceId: vehicleId,
        before: before as unknown as Record<string, unknown>,
        after: updated as unknown as Record<string, unknown>,
      });
      return updated;
    });

    return this.toVehicle(vehicle, role);
  }

  /**
   * Soft delete. The vehicle and everything of its own that a phone syncs are
   * marked, so an offline client is told; what else hangs off it (services,
   * reminders, tyres, members) stays and is hidden with it by `soft-delete.ts`.
   * Stored files are really removed, as they always were.
   */
  async deleteVehicle(userId: string, vehicleId: string, expectedRevision?: number) {
    await this.access.assertOwner(userId, vehicleId);

    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!vehicle) {
      throw new NotFoundException(`Vehicle ${vehicleId} was not found`);
    }

    // Every owner of stored files, drafts included: a draft's uploaded receipt
    // would otherwise be left in the bucket with no row left to reach it from.
    const filesOfVehicle = {
      OR: [
        { maintenanceRecord: { vehicleId } },
        { insurancePolicy: { vehicleId } },
        { claim: { insurancePolicy: { vehicleId } } },
        { warranty: { vehicleId } },
        { complianceDocument: { vehicleId } },
        { vehicleLoan: { vehicleId } },
        { accessory: { vehicleId } },
      ],
    } satisfies Prisma.AttachmentWhereInput;
    const files = await this.prisma.attachment.findMany({
      where: filesOfVehicle,
      select: { fileName: true },
    });

    const deletedAt = new Date();
    await checkingRevision(expectedRevision, () =>
      this.prisma.$transaction(async (tx) => {
        // Children first: they are found through owners that are still live.
        await tx.attachment.updateMany({ where: filesOfVehicle, data: { deletedAt } });
        await tx.fuelLog.updateMany({ where: { vehicleId }, data: { deletedAt } });
        await tx.insurancePolicy.updateMany({ where: { vehicleId }, data: { deletedAt } });
        await tx.warranty.updateMany({ where: { vehicleId }, data: { deletedAt } });
        await tx.complianceDocument.updateMany({ where: { vehicleId }, data: { deletedAt } });
        await tx.vehicleLoan.updateMany({ where: { vehicleId }, data: { deletedAt } });
        await tx.reminder.updateMany({ where: { vehicleId }, data: { deletedAt } });
        await tx.maintenanceRecord.updateMany({ where: { vehicleId }, data: { deletedAt } });
        await tx.vehicle.update({
          where: atRevision(vehicleId, expectedRevision),
          data: { deletedAt },
        });
        await this.auditService.track(tx, {
          actorUserId: userId,
          ownerUserId: vehicle.userId,
          action: AUDIT_ACTIONS.vehicle.deleted,
          resourceType: AuditResourceType.vehicle,
          resourceId: vehicleId,
          before: vehicle as unknown as Record<string, unknown>,
          after: null,
        });
      }),
    );

    await Promise.all(files.map(({ fileName }) => this.storageService.deleteObject(fileName)));

    return { id: vehicle.id, deleted: true };
  }

  private handleVehicleConstraintError(error: unknown) {
    if (error instanceof PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException(
        'A vehicle with this registration number already exists in your account.',
      );
    }
  }

  private validateCreateVehicleInput(payload: CreateVehicleDto): CreateVehicleRequest {
    const result = VehicleCreateRequestSchema.safeParse(payload);

    if (!result.success) {
      throw new BadRequestException({
        message: 'Vehicle payload failed schema validation',
        details: result.error.flatten(),
      });
    }

    return result.data;
  }

  private validateUpdateVehicleInput(payload: UpdateVehicleDto): UpdateVehicleInput {
    const result = VehicleUpdateSchema.safeParse(payload);

    if (!result.success) {
      throw new BadRequestException({
        message: 'Vehicle update payload failed schema validation',
        details: result.error.flatten(),
      });
    }

    return result.data;
  }

  private toVehicle(
    vehicle: Prisma.VehicleUncheckedCreateInput &
      Prisma.VehicleUncheckedUpdateInput & {
        id: string;
        createdAt: Date;
        updatedAt: Date;
        purchaseDate?: Date | null;
        purchasePrice?: Prisma.Decimal | null;
        purchaseOdometer?: number | null;
        engineOilGrade?: string | null;
        engineOilLitres?: Prisma.Decimal | null;
      },
    currentUserRole: VehicleRole | null = null,
    catalogBodyType?: string | null,
  ) {
    return {
      id: vehicle.id,
      registrationNumber: vehicle.registrationNumber,
      make: vehicle.make,
      model: vehicle.model,
      variant: vehicle.variant ?? undefined,
      year: vehicle.year,
      fuelType: vehicle.fuelType as FuelType,
      odometer: vehicle.odometer,
      vehicleType: vehicle.vehicleType as VehicleType,
      nickname: vehicle.nickname ?? undefined,
      catalogVariantId: vehicle.catalogVariantId ?? undefined,
      purchaseDate: vehicle.purchaseDate ? vehicle.purchaseDate.toISOString() : null,
      purchasePrice:
        vehicle.purchasePrice != null ? Number(vehicle.purchasePrice.toString()) : null,
      purchaseOdometer: vehicle.purchaseOdometer ?? null,
      engineOilGrade: vehicle.engineOilGrade ?? null,
      engineOilLitres:
        vehicle.engineOilLitres != null ? Number(vehicle.engineOilLitres.toString()) : null,
      setupPromptDismissedAt: vehicle.setupPromptDismissedAt
        ? new Date(vehicle.setupPromptDismissedAt).toISOString()
        : null,
      revision: typeof vehicle.revision === 'number' ? vehicle.revision : undefined,
      createdAt: vehicle.createdAt.toISOString(),
      updatedAt: vehicle.updatedAt.toISOString(),
      ...(currentUserRole ? { currentUserRole } : {}),
      // Only the reads that join the catalog know it; the others leave it out.
      ...(catalogBodyType !== undefined ? { catalogBodyType } : {}),
    } satisfies Vehicle;
  }
}
