import { NotFoundException } from '@nestjs/common';
import type { VehicleDocument, VehicleDocumentKind } from '@vehicle-vault/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VehicleDocumentsService } from './vehicle-documents.service';
import type { VehicleDocumentAdapter } from './types';

function makeAdapter(kind: VehicleDocumentKind): VehicleDocumentAdapter {
  return {
    kind,
    listForVehicle: vi.fn(),
    listForUser: vi.fn(),
    findForOwnerCheck: vi.fn(),
    activeAt: vi.fn(),
    findExpiringBetween: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };
}

function insuranceDoc(overrides: Partial<VehicleDocument> = {}): VehicleDocument {
  return {
    id: 'pol-1',
    vehicleId: 'veh-1',
    kind: 'insurance',
    provider: 'Acme',
    number: 'POL-1',
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date('2027-01-01T00:00:00.000Z'),
    notes: null,
    details: { premiumAmount: 100, insuredValue: 1000 },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function warrantyDoc(overrides: Partial<VehicleDocument> = {}): VehicleDocument {
  return {
    id: 'wty-1',
    vehicleId: 'veh-1',
    kind: 'warranty',
    provider: 'OEM',
    number: null,
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: null,
    notes: null,
    details: { type: 'manufacturer', endOdometer: 100000 },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('VehicleDocumentsService', () => {
  const vehiclesService = {
    ensureVehicleExists: vi.fn(),
  };

  // Renewal sync runs in its own transaction; with no papers in these rows it
  // finds nothing to roll or adopt (its own spec is `renewal-link.spec.ts`).
  const tx = {
    insurancePolicy: { findMany: vi.fn().mockResolvedValue([]) },
    complianceDocument: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const prisma = {
    attachment: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const storageService = { deleteObject: vi.fn().mockResolvedValue('deleted') };
  const auditService = {
    track: vi.fn().mockResolvedValue(undefined),
  };
  const accessService = {
    assert: vi.fn().mockResolvedValue('owner'),
    assertEditor: vi.fn().mockResolvedValue('owner'),
    assertOwner: vi.fn().mockResolvedValue('owner'),
    resolve: vi.fn(),
  };
  const notificationsService = {
    markReadForDocument: vi.fn().mockResolvedValue(undefined),
    markReadForReminder: vi.fn().mockResolvedValue(undefined),
  };

  let insurance: VehicleDocumentAdapter;
  let warranty: VehicleDocumentAdapter;
  let service: VehicleDocumentsService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.attachment.findMany.mockResolvedValue([]);
    tx.insurancePolicy.findMany.mockResolvedValue([]);
    tx.complianceDocument.findMany.mockResolvedValue([]);
    storageService.deleteObject.mockResolvedValue('deleted');
    vehiclesService.ensureVehicleExists.mockResolvedValue(undefined);
    auditService.track.mockResolvedValue(undefined);
    accessService.assert.mockResolvedValue('owner');
    accessService.assertEditor.mockResolvedValue('owner');
    accessService.assertOwner.mockResolvedValue('owner');
    notificationsService.markReadForDocument.mockResolvedValue(undefined);
    insurance = makeAdapter('insurance');
    warranty = makeAdapter('warranty');
    (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (warranty.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    service = new VehicleDocumentsService(
      vehiclesService as never,
      [insurance, warranty],
      prisma as never,
      auditService as never,
      accessService as never,
      notificationsService as never,
      storageService as never,
    );
  });

  describe('listForVehicle', () => {
    it('flattens all adapter results when kind is omitted', async () => {
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([insuranceDoc()]);
      (warranty.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([warrantyDoc()]);

      const result = await service.listForVehicle('user-1', 'veh-1');

      expect(vehiclesService.ensureVehicleExists).toHaveBeenCalledWith('user-1', 'veh-1');
      expect(result.map((d) => d.kind).sort()).toEqual(['insurance', 'warranty']);
    });

    it('routes to the requested adapter only when kind is provided', async () => {
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([insuranceDoc()]);

      const result = await service.listForVehicle('user-1', 'veh-1', 'insurance');

      expect(warranty.listForVehicle).not.toHaveBeenCalled();
      expect(result).toHaveLength(1);
      expect(result[0]?.kind).toBe('insurance');
    });
  });

  describe('listForUser', () => {
    it('asks every adapter for the user and flattens results without touching vehicles', async () => {
      (insurance.listForUser as ReturnType<typeof vi.fn>).mockResolvedValue([insuranceDoc()]);
      (warranty.listForUser as ReturnType<typeof vi.fn>).mockResolvedValue([warrantyDoc()]);

      const result = await service.listForUser('user-1');

      expect(insurance.listForUser).toHaveBeenCalledWith('user-1');
      expect(warranty.listForUser).toHaveBeenCalledWith('user-1');
      expect(vehiclesService.ensureVehicleExists).not.toHaveBeenCalled();
      expect(result.map((d) => d.kind).sort()).toEqual(['insurance', 'warranty']);
    });
  });

  describe('create', () => {
    it('validates kind-discriminated input and dispatches to the matching adapter', async () => {
      (insurance.create as ReturnType<typeof vi.fn>).mockResolvedValue(insuranceDoc());

      await service.create('user-1', 'veh-1', {
        kind: 'insurance',
        provider: 'Acme',
        policyNumber: 'POL-1',
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
      });

      expect(insurance.create).toHaveBeenCalledWith(
        'veh-1',
        expect.objectContaining({ kind: 'insurance', policyNumber: 'POL-1' }),
      );
      expect(warranty.create).not.toHaveBeenCalled();
    });

    it('rejects payloads missing the kind discriminator', async () => {
      await expect(
        service.create('user-1', 'veh-1', {
          // @ts-expect-error: deliberately missing kind to exercise zod validation
          provider: 'Acme',
          policyNumber: 'POL-1',
          startDate: new Date(),
          endDate: new Date(),
        }),
      ).rejects.toThrow();
    });

    it('marks a superseded policy of the same kind read, but not the new one', async () => {
      const oldPolicy = insuranceDoc({
        id: 'old-pol',
        startDate: new Date('2025-01-01T00:00:00.000Z'),
        endDate: new Date('2026-01-01T00:00:00.000Z'),
      });
      const newPolicy = insuranceDoc({
        id: 'new-pol',
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
      });
      (insurance.create as ReturnType<typeof vi.fn>).mockResolvedValue(newPolicy);
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([
        oldPolicy,
        newPolicy,
      ]);

      await service.create('user-1', 'veh-1', {
        kind: 'insurance',
        provider: 'Acme',
        policyNumber: 'POL-2',
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
      });

      expect(notificationsService.markReadForDocument).toHaveBeenCalledExactlyOnceWith(
        'user-1',
        'old-pol',
      );
    });

    it('marks nothing read when the new document is the only one of its kind', async () => {
      const onlyPolicy = insuranceDoc({ id: 'only-pol' });
      (insurance.create as ReturnType<typeof vi.fn>).mockResolvedValue(onlyPolicy);
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([onlyPolicy]);

      await service.create('user-1', 'veh-1', {
        kind: 'insurance',
        provider: 'Acme',
        policyNumber: 'POL-1',
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-01T00:00:00.000Z'),
      });

      expect(notificationsService.markReadForDocument).not.toHaveBeenCalled();
    });

    it('never marks a still-current document read, even if it was not the row just created', async () => {
      // An out-of-order backfill: the new row is older than what is already on file,
      // so the existing document stays the record of truth and keeps its alerts.
      const current = insuranceDoc({
        id: 'current-pol',
        startDate: new Date('2026-06-01T00:00:00.000Z'),
      });
      const backfilled = insuranceDoc({
        id: 'backfilled-pol',
        startDate: new Date('2024-01-01T00:00:00.000Z'),
      });
      (insurance.create as ReturnType<typeof vi.fn>).mockResolvedValue(backfilled);
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([
        current,
        backfilled,
      ]);

      await service.create('user-1', 'veh-1', {
        kind: 'insurance',
        provider: 'Acme',
        policyNumber: 'POL-OLD',
        startDate: new Date('2024-01-01T00:00:00.000Z'),
        endDate: new Date('2025-01-01T00:00:00.000Z'),
      });

      expect(notificationsService.markReadForDocument).not.toHaveBeenCalledWith(
        'user-1',
        'current-pol',
      );
    });
  });

  describe('update', () => {
    it('rejects with NotFoundException when the document does not belong to the user', async () => {
      (insurance.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: insuranceDoc(),
        vehicleUserId: 'someone-else',
      });
      accessService.assertEditor.mockRejectedValueOnce(
        new NotFoundException('Vehicle veh-1 was not found'),
      );

      await expect(
        service.update('user-1', 'pol-1', {
          kind: 'insurance',
          provider: 'Updated',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(insurance.update).not.toHaveBeenCalled();
    });

    it('rejects with NotFoundException when the adapter cannot find the row', async () => {
      (warranty.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      await expect(
        service.update('user-1', 'missing', {
          kind: 'warranty',
          notes: 'updated',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('delegates to the matching adapter on a valid owner check', async () => {
      (warranty.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: warrantyDoc(),
        vehicleUserId: 'user-1',
      });
      (warranty.update as ReturnType<typeof vi.fn>).mockResolvedValue(
        warrantyDoc({ notes: 'updated' }),
      );

      const result = await service.update('user-1', 'wty-1', {
        kind: 'warranty',
        notes: 'updated',
      });

      expect(warranty.update).toHaveBeenCalledWith(
        'wty-1',
        expect.objectContaining({ kind: 'warranty', notes: 'updated' }),
        undefined,
      );
      expect(insurance.update).not.toHaveBeenCalled();
      expect(result.notes).toBe('updated');
    });
  });

  describe('remove', () => {
    it('requires kind to dispatch the ownership check', async () => {
      (insurance.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: insuranceDoc(),
        vehicleUserId: 'user-1',
      });

      await service.remove('user-1', 'insurance', 'pol-1');

      expect(insurance.remove).toHaveBeenCalledWith('pol-1', undefined);
      expect(warranty.remove).not.toHaveBeenCalled();
    });

    it("removes a policy's stored files once the policy itself is gone", async () => {
      (insurance.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: insuranceDoc(),
        vehicleUserId: 'user-1',
      });
      prisma.attachment.findMany.mockResolvedValueOnce([
        { fileName: 'attachments/user-1/pol-1/policy.pdf' },
      ]);
      const order: string[] = [];
      (insurance.remove as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
        order.push('row');
      });
      storageService.deleteObject.mockImplementationOnce(async () => {
        order.push('file');
        return 'deleted';
      });

      await service.remove('user-1', 'insurance', 'pol-1');

      expect(prisma.attachment.findMany).toHaveBeenCalledWith({
        // The policy's claims go with it, and so do their files.
        where: {
          OR: [{ insurancePolicyId: 'pol-1' }, { claim: { insurancePolicyId: 'pol-1' } }],
        },
        select: { fileName: true },
      });
      expect(storageService.deleteObject).toHaveBeenCalledWith(
        'attachments/user-1/pol-1/policy.pdf',
      );
      // Read first, delete the files last: the delete hides the rows that hold the paths.
      expect(order).toEqual(['row', 'file']);
    });

    it('removes the files of a compliance document too', async () => {
      const compliance = makeAdapter('puc');
      const withCompliance = new VehicleDocumentsService(
        vehiclesService as never,
        [insurance, warranty, compliance],
        prisma as never,
        auditService as never,
        accessService as never,
        notificationsService as never,
        storageService as never,
      );
      (compliance.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: { ...insuranceDoc(), id: 'puc-1', kind: 'puc' },
        vehicleUserId: 'user-1',
      });
      prisma.attachment.findMany.mockResolvedValueOnce([{ fileName: 'puc.jpg' }]);

      await withCompliance.remove('user-1', 'puc', 'puc-1');

      expect(prisma.attachment.findMany).toHaveBeenCalledWith({
        where: { complianceDocumentId: 'puc-1' },
        select: { fileName: true },
      });
      expect(storageService.deleteObject).toHaveBeenCalledWith('puc.jpg');
    });

    it('still deletes the policy when storage refuses to remove a file', async () => {
      (insurance.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: insuranceDoc(),
        vehicleUserId: 'user-1',
      });
      prisma.attachment.findMany.mockResolvedValueOnce([{ fileName: 'a.pdf' }]);
      storageService.deleteObject.mockRejectedValueOnce(new Error('storage is down'));

      await expect(service.remove('user-1', 'insurance', 'pol-1')).resolves.toBeUndefined();
      expect(insurance.remove).toHaveBeenCalledWith('pol-1', undefined);
    });
  });

  describe('assertViewable', () => {
    it('resolves the document on viewer-level access, not editor', async () => {
      (insurance.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: insuranceDoc(),
        vehicleUserId: 'someone-else',
      });

      const result = await service.assertViewable('user-1', 'insurance', 'pol-1');

      expect(accessService.assert).toHaveBeenCalledWith('user-1', 'veh-1');
      expect(accessService.assertEditor).not.toHaveBeenCalled();
      expect(result.id).toBe('pol-1');
    });

    it('rejects with NotFoundException when the adapter cannot find the row', async () => {
      (warranty.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      await expect(service.assertViewable('user-1', 'warranty', 'missing')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects when the user has no membership on the owning vehicle', async () => {
      (insurance.findForOwnerCheck as ReturnType<typeof vi.fn>).mockResolvedValue({
        document: insuranceDoc(),
        vehicleUserId: 'someone-else',
      });
      accessService.assert.mockRejectedValueOnce(
        new NotFoundException('Vehicle veh-1 was not found'),
      );

      await expect(service.assertViewable('user-1', 'insurance', 'pol-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('findExpiring', () => {
    it('queries every adapter with a midnight-anchored range and flattens results', async () => {
      const fakeNow = new Date('2026-05-16T15:30:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(fakeNow);

      (insurance.findExpiringBetween as ReturnType<typeof vi.fn>).mockResolvedValue([
        insuranceDoc(),
      ]);
      (warranty.findExpiringBetween as ReturnType<typeof vi.fn>).mockResolvedValue([warrantyDoc()]);
      // Each is its vehicle's only document of its kind, so each is of record.
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([insuranceDoc()]);
      (warranty.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([warrantyDoc()]);

      const result = await service.findExpiring('user-1', 7);

      expect(insurance.findExpiringBetween).toHaveBeenCalledTimes(1);
      const [insArgs] = (insurance.findExpiringBetween as ReturnType<typeof vi.fn>).mock
        .calls[0] as [string, Date, Date];
      expect(insArgs).toBe('user-1');

      // `from` is today's midnight in the local TZ; `until` is 7 days later at 23:59:59.999.
      const fromArg = (insurance.findExpiringBetween as ReturnType<typeof vi.fn>).mock
        .calls[0][1] as Date;
      const untilArg = (insurance.findExpiringBetween as ReturnType<typeof vi.fn>).mock
        .calls[0][2] as Date;
      expect(fromArg.getHours()).toBe(0);
      expect(fromArg.getMinutes()).toBe(0);
      expect(untilArg.getHours()).toBe(23);
      expect(untilArg.getMinutes()).toBe(59);
      // Range spans 7 full days plus the trailing 23:59:59.999 of day 7.
      expect(Math.floor((untilArg.getTime() - fromArg.getTime()) / (24 * 60 * 60 * 1000))).toBe(7);

      expect(warranty.findExpiringBetween).toHaveBeenCalledTimes(1);
      expect(result.map((d) => d.kind).sort()).toEqual(['insurance', 'warranty']);

      vi.useRealTimers();
    });

    it('limits to a single adapter when kind is provided', async () => {
      (insurance.findExpiringBetween as ReturnType<typeof vi.fn>).mockResolvedValue([
        insuranceDoc(),
      ]);
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([insuranceDoc()]);

      const result = await service.findExpiring('user-1', 7, 'insurance');

      expect(insurance.findExpiringBetween).toHaveBeenCalledTimes(1);
      expect(warranty.findExpiringBetween).not.toHaveBeenCalled();
      expect(result).toHaveLength(1);
    });

    it('leaves out a policy that has been renewed, even while it is still expiring', async () => {
      const old = insuranceDoc({
        id: 'pol-old',
        startDate: new Date('2025-06-01T00:00:00.000Z'),
        endDate: new Date('2026-06-01T00:00:00.000Z'),
      });
      // The renewal starts where the old one ends and runs well past the window.
      const renewal = insuranceDoc({
        id: 'pol-new',
        startDate: new Date('2026-06-02T00:00:00.000Z'),
        endDate: new Date('2027-06-01T00:00:00.000Z'),
      });
      (insurance.findExpiringBetween as ReturnType<typeof vi.fn>).mockResolvedValue([old]);
      (insurance.listForVehicle as ReturnType<typeof vi.fn>).mockResolvedValue([renewal, old]);

      const result = await service.findExpiring('user-1', 30, 'insurance');

      expect(insurance.listForVehicle).toHaveBeenCalledWith('veh-1');
      expect(result).toEqual([]);
    });
  });

  describe('activeCoverageAt', () => {
    it('asks both adapters by default and flattens results', async () => {
      (insurance.activeAt as ReturnType<typeof vi.fn>).mockResolvedValue([insuranceDoc()]);
      (warranty.activeAt as ReturnType<typeof vi.fn>).mockResolvedValue([warrantyDoc()]);
      const date = new Date('2026-06-15T00:00:00.000Z');

      const result = await service.activeCoverageAt('user-1', 'veh-1', date);

      expect(result.map((d) => d.kind).sort()).toEqual(['insurance', 'warranty']);
      expect(insurance.activeAt).toHaveBeenCalledWith('veh-1', date);
    });

    it('limits to a single adapter when kind is provided', async () => {
      (warranty.activeAt as ReturnType<typeof vi.fn>).mockResolvedValue([warrantyDoc()]);
      const date = new Date('2026-06-15T00:00:00.000Z');

      const result = await service.activeCoverageAt('user-1', 'veh-1', date, 'warranty');

      expect(insurance.activeAt).not.toHaveBeenCalled();
      expect(result).toHaveLength(1);
    });
  });
});
