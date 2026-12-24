import { Injectable } from '@nestjs/common';
import type { InsurancePolicy, Prisma } from '@prisma/client';
import type {
  CreateVehicleDocumentInput,
  UpdateVehicleDocumentInput,
  VehicleDocument,
} from '@vehicle-vault/shared';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { createOnce } from '../../../common/sync/create-once';
import { atRevision, checkingRevision } from '../../../common/sync/expected-revision';
import type { VehicleDocumentAdapter } from '../types';

function decimalToNumberOrNull(value: Prisma.Decimal | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return Number(value);
}

@Injectable()
export class InsuranceAdapter implements VehicleDocumentAdapter {
  readonly kind = 'insurance' as const;

  constructor(private readonly prisma: PrismaService) {}

  async listForVehicle(vehicleId: string): Promise<VehicleDocument[]> {
    const rows = await this.prisma.insurancePolicy.findMany({
      where: { vehicleId },
      orderBy: { endDate: 'desc' },
    });
    return rows.map((row) => this.toDocument(row));
  }

  async listForUser(userId: string): Promise<VehicleDocument[]> {
    const rows = await this.prisma.insurancePolicy.findMany({
      where: { vehicle: { members: { some: { userId } } } },
      orderBy: { endDate: 'desc' },
    });
    return rows.map((row) => this.toDocument(row));
  }

  async findByIds(ids: string[]): Promise<VehicleDocument[]> {
    const rows = await this.prisma.insurancePolicy.findMany({ where: { id: { in: ids } } });
    return rows.map((row) => this.toDocument(row));
  }

  async findForOwnerCheck(
    id: string,
  ): Promise<{ document: VehicleDocument; vehicleUserId: string } | null> {
    const row = await this.prisma.insurancePolicy.findUnique({
      where: { id },
      include: { vehicle: { select: { userId: true } } },
    });
    if (!row) return null;
    const { vehicle, ...policy } = row;
    return {
      document: this.toDocument(policy),
      vehicleUserId: vehicle.userId,
    };
  }

  async activeAt(vehicleId: string, date: Date): Promise<VehicleDocument[]> {
    const rows = await this.prisma.insurancePolicy.findMany({
      where: {
        vehicleId,
        // A policy known only by its expiry counts as covering `date` until it
        // runs out: the start it does not record cannot be later than today.
        OR: [{ startDate: { lte: date } }, { startDate: null }],
        endDate: { gte: date },
      },
      orderBy: { endDate: 'desc' },
    });
    return rows.map((row) => this.toDocument(row));
  }

  async findExpiringBetween(userId: string, from: Date, until: Date): Promise<VehicleDocument[]> {
    const rows = await this.prisma.insurancePolicy.findMany({
      where: {
        vehicle: { members: { some: { userId } } },
        endDate: { gte: from, lte: until },
      },
      orderBy: { endDate: 'asc' },
    });
    return rows.map((row) => this.toDocument(row));
  }

  async create(
    vehicleId: string,
    input: Extract<CreateVehicleDocumentInput, { kind: 'insurance' }>,
  ): Promise<VehicleDocument> {
    const row = await createOnce({
      id: input.id,
      find: async (id) => {
        const stored = await this.prisma.withDeleted.insurancePolicy.findUnique({ where: { id } });
        return (
          stored && {
            row: stored,
            deletedAt: stored.deletedAt,
            isSameRecord: stored.vehicleId === vehicleId,
          }
        );
      },
      create: () =>
        this.prisma.insurancePolicy.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
            vehicleId,
            provider: input.provider ?? null,
            policyNumber: input.policyNumber ?? null,
            startDate: input.startDate ?? null,
            endDate: input.endDate,
            premiumAmount: input.premiumAmount ?? null,
            insuredValue: input.insuredValue ?? null,
            notes: input.notes ?? null,
          },
        }),
    });
    return this.toDocument(row);
  }

  async update(
    id: string,
    input: Extract<UpdateVehicleDocumentInput, { kind: 'insurance' }>,
    expectedRevision?: number,
  ): Promise<VehicleDocument> {
    const { kind: _kind, ...data } = input;
    void _kind;
    const row = await checkingRevision(expectedRevision, () =>
      this.prisma.insurancePolicy.update({ where: atRevision(id, expectedRevision), data }),
    );
    return this.toDocument(row);
  }

  async remove(id: string, expectedRevision?: number): Promise<void> {
    const deletedAt = new Date();
    await checkingRevision(expectedRevision, () =>
      this.prisma.$transaction([
        // Children first: once the paper is marked, its claims are hidden from these filters.
        this.prisma.attachment.updateMany({
          where: { OR: [{ insurancePolicyId: id }, { claim: { insurancePolicyId: id } }] },
          data: { deletedAt },
        }),
        // The renewal reminder stays, dated where the paper ended, but follows nothing.
        this.prisma.reminder.updateMany({
          where: { insurancePolicyId: id },
          data: { insurancePolicyId: null },
        }),
        this.prisma.insurancePolicy.update({
          where: atRevision(id, expectedRevision),
          data: { deletedAt },
        }),
      ]),
    );
  }

  toDocument(row: InsurancePolicy): VehicleDocument {
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      kind: 'insurance',
      provider: row.provider,
      number: row.policyNumber,
      startDate: row.startDate,
      endDate: row.endDate,
      notes: row.notes,
      details: {
        premiumAmount: decimalToNumberOrNull(row.premiumAmount),
        insuredValue: decimalToNumberOrNull(row.insuredValue),
      },
      revision: row.revision,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
