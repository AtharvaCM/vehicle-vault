import { randomUUID } from 'node:crypto';

import { MaintenanceCategory, MaintenanceLineItemKind } from '@vehicle-vault/shared';

import { FakeServer, VEHICLE_ID } from '../../test/fakeServer';
import { MemoryFiles } from '../../test/memoryFiles';
import { openNodeDatabase } from '../../test/nodeDatabase';
import { ApiError } from '../api/errors';
import { LocalStore } from '../db/localStore';
import { detailsFrom } from '../billReading';
import { NO_DETAILS, type ServiceEntry } from '../db/serviceRow';
import { SyncEngine } from './syncEngine';

const oil: ServiceEntry = {
  category: MaintenanceCategory.EngineOil,
  date: '2026-12-10T00:00:00.000Z',
  odometer: 12_050,
  totalCost: 2500.5,
  workshop: 'City Garage',
  notes: null,
  nextDueDate: null,
  nextDueOdometer: 22_050,
  details: NO_DETAILS,
  reminderId: null,
};
const NONE = { unsent: 0, needsAttention: 0 };

describe('SyncEngine, for services', () => {
  let server: FakeServer;
  let store: LocalStore;
  let engine: SyncEngine;
  const onError = jest.fn();

  beforeEach(async () => {
    onError.mockClear();
    server = new FakeServer();
    store = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
    engine = new SyncEngine(server, store, onError);
    await engine.sync();
    server.calls = [];
  });
  afterEach(() => expect(onError).not.toHaveBeenCalled());

  const add = async (entry: Partial<ServiceEntry> = {}) => {
    const id = randomUUID();
    await store.services.add(id, VEHICLE_ID, { ...oil, ...entry });
    return id;
  };

  it('sends one added offline, once, though the answer was lost', async () => {
    const id = await add();
    expect(await store.counts()).toEqual({ unsent: 1, needsAttention: 0 });
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ unsentCount: 1 });
    expect(await store.onlyFillUpsUnsent()).toBe(false);

    server.faults = ['lost-answer'];
    expect(await engine.sync()).toBe('offline');
    expect(await engine.sync()).toBe('done');
    expect(server.live('service_record')).toMatchObject([
      {
        id,
        category: 'engine_oil',
        serviceDate: oil.date,
        workshopName: 'City Garage',
        totalCost: 2500.5,
        nextDueOdometer: 22_050,
      },
    ]);
    expect(await store.counts()).toEqual(NONE);
  });

  it('shows what only the web can record, and never sends it back', async () => {
    const id = randomUUID();
    server.addServiceElsewhere({
      id,
      invoiceNumber: 'A/12',
      lineItems: [
        {
          id: randomUUID(),
          maintenanceRecordId: id,
          kind: 'fluid',
          name: 'Oil',
          quantity: 3.5,
          unit: 'L',
          lineTotal: 2100,
          createdAt: oil.date,
          updatedAt: oil.date,
        },
      ],
    });
    await engine.sync();
    const local = await store.services.get(id);
    expect(local?.details).toEqual({
      isDraft: false,
      invoiceNumber: 'A/12',
      items: [{ name: 'Oil', quantity: 3.5, unit: 'L', total: 2100 }],
    });

    const call = jest.spyOn(server, 'call');
    await store.services.edit(id, { ...local!, totalCost: 2200 });
    await engine.sync();
    const body = call.mock.calls[0]![1]!.body;
    expect(body).toMatchObject({ totalCost: 2200 });
    for (const name of ['details', 'lineItems', 'invoiceNumber', 'status', 'date', 'workshop']) {
      expect(body).not.toHaveProperty(name);
    }
    expect((await store.services.get(id))?.details.items).toHaveLength(1);
  });

  it('sends the lines of a bill read here with the service, and not again with an edit', async () => {
    const lines = [{ kind: MaintenanceLineItemKind.Fluid, name: 'Oil', lineTotal: 2500.5 }];
    const details = detailsFrom({ invoiceNumber: 'CG/7', lines }, 2500.5);
    const call = jest.spyOn(server, 'call');
    const id = await add({ details });
    expect((await store.services.get(id))?.details.items).toMatchObject([{ name: 'Oil' }]);
    await engine.sync();
    expect(call.mock.calls[0]![1]!.body).toMatchObject({
      source: 'ocr',
      invoiceNumber: 'CG/7',
      fluidsCost: 2500.5,
      lineItems: lines,
    });

    call.mockClear();
    await store.services.edit(id, { ...oil, details, totalCost: 2600 });
    await engine.sync();
    for (const name of ['lineItems', 'invoiceNumber', 'source', 'fluidsCost', 'status']) {
      expect(call.mock.calls[0]![1]!.body).not.toHaveProperty(name);
    }
  });

  describe('confirming a draft', () => {
    const confirm = async (id: string) => {
      const draft = (await store.services.get(id))!;
      const details = { ...draft.details, isDraft: false, isConfirming: true };
      await store.services.edit(id, { ...draft, details });
    };
    let id: string;
    beforeEach(async () => {
      id = randomUUID();
      server.addServiceElsewhere({ id, status: 'draft' });
      await engine.sync();
    });

    it('confirms it there, even with nothing else changed', async () => {
      await confirm(id);
      expect(await store.services.get(id)).toMatchObject({ isUnsent: true });
      await engine.sync();
      expect(server.live('service_record')).toMatchObject([{ status: 'confirmed' }]);
      expect((await store.services.get(id))!.details).toEqual(NO_DETAILS);
      expect(await store.counts()).toEqual(NONE);
    });

    it('is a conflict if the draft was changed there meanwhile, and can be undone', async () => {
      await confirm(id);
      server.editElsewhere(id, { notes: 'Read again' });
      await engine.sync();
      expect(await store.services.get(id)).toMatchObject({ serverCopy: { notes: 'Read again' } });
      await store.services.undo(id);
      expect((await store.services.get(id))!.details.isDraft).toBe(true);
    });
  });

  it('clears there what was cleared here', async () => {
    const id = await add({ notes: 'Synthetic' });
    await engine.sync();
    await store.services.edit(id, { ...oil, workshop: null, nextDueOdometer: null });
    await engine.sync();
    const [stored] = server.live('service_record');
    expect(stored!.notes).toBeUndefined();
    expect(stored!.workshopName).toBeUndefined();
    expect(stored!.nextDueOdometer).toBeUndefined();
    expect(await store.counts()).toEqual(NONE);
  });

  it('asks which to keep when it was changed here and there', async () => {
    const id = await add();
    await engine.sync();
    server.editElsewhere(id, { totalCost: 3000 });
    await store.services.edit(id, { ...oil, totalCost: 2800 });
    await engine.sync();
    expect(await store.services.get(id)).toMatchObject({
      totalCost: 2800,
      serverCopy: { totalCost: 3000 },
    });
    await store.services.undo(id);
    await engine.sync();
    expect(await store.services.get(id)).toMatchObject({ totalCost: 3000, isUnsent: false });
  });

  it('deletes here and there, and takes away what was deleted there', async () => {
    const [mine, theirs] = [await add(), await add()];
    await engine.sync();
    await store.services.delete(mine);
    server.editElsewhere(theirs, { deleted: true });
    await engine.sync();
    expect(server.live('service_record')).toEqual([]);
    expect(await store.listServices(VEHICLE_ID)).toEqual([]);
  });

  it('keeps one not sent when its vehicle is lost, and drops those the server has', async () => {
    await add();
    await engine.sync();
    const unsent = await add();
    server.vehicles.delete(VEHICLE_ID);
    server.faults = [new ApiError(404, 'Vehicle was not found')];
    await engine.sync();
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ accessLost: true });
    expect(await store.listServices(VEHICLE_ID)).toMatchObject([{ id: unsent }]);
    await store.services.delete(unsent);
    expect(await store.getVehicle(VEHICLE_ID)).toBeNull();
  });

  it('starts over from a cursor the server no longer takes, without losing what is unsent', async () => {
    await add();
    await engine.sync();
    const unsent = await add({ totalCost: 10 });
    server.faults = [new ApiError(503, 'busy')];
    await engine.sync();
    await store.resetForFullSync();
    expect(await store.listServices(VEHICLE_ID)).toMatchObject([{ id: unsent }]);
    await engine.sync();
    expect(await store.listServices(VEHICLE_ID)).toHaveLength(2);
  });

  it('leaves nothing behind at sign-out', async () => {
    await add();
    await store.wipe();
    expect(await store.listServices(VEHICLE_ID)).toEqual([]);
  });

  describe('with a photo of the bill', () => {
    const addBill = async (serviceId: string) => {
      const id = randomUUID();
      await store.files.add(serviceId, {
        id,
        name: 'Bill.jpg',
        mimeType: 'image/jpeg',
        size: 1000,
        uri: 'file:///cache/photo.jpg',
      });
      return id;
    };

    it('sends the service, then the photo', async () => {
      const id = await add();
      const fileId = await addBill(id);
      expect(await store.counts()).toEqual({ unsent: 2, needsAttention: 0 });
      expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ unsentCount: 2 });

      await engine.sync();
      expect(server.calls.slice(0, 2)).toEqual([
        `POST /vehicles/${VEHICLE_ID}/maintenance-records`,
        `POST /maintenance-records/${id}/attachments`,
      ]);
      expect(server.live('attachment')).toMatchObject([{ id: fileId, maintenanceRecordId: id }]);
      expect(await store.counts()).toEqual(NONE);
    });

    it('shows a service as unsent while its photo is', async () => {
      const id = await add();
      await engine.sync();
      await addBill(id);
      expect(await store.listServices(VEHICLE_ID)).toMatchObject([{ id, isUnsent: true }]);
    });

    it('takes the photo away with the service', async () => {
      const id = await add();
      await addBill(id);
      await engine.sync();
      await store.services.delete(id);
      await engine.sync();
      expect(await store.files.list(id)).toEqual([]);
      expect(server.live('attachment')).toEqual([]);
    });

    it('leaves a bill added elsewhere on the server until it is opened', async () => {
      const [id, fileId] = [randomUUID(), randomUUID()];
      server.addServiceElsewhere({ id });
      server.addFileElsewhere(fileId, id);
      await engine.sync();
      const [file] = await store.files.list(id);
      expect(file).toMatchObject({ id: fileId, uri: null });
      await engine.fetchFile(file!);
      expect((await store.files.list(id))[0]!.uri).toContain(fileId);
    });
  });

  describe('logged for a reminder', () => {
    let reminderId: string;
    const isDone = async () => (await store.getReminder(reminderId))!.completedAt !== null;

    beforeEach(async () => {
      reminderId = randomUUID();
      server.addReminderElsewhere({ id: reminderId, title: 'Engine oil due', dueDate: oil.date });
      await engine.sync();
      server.calls = [];
    });

    it('shows the reminder as done at once, and has the server complete it', async () => {
      await add({ reminderId });
      expect(await store.getReminder(reminderId)).toMatchObject({ completedAt: oil.date });
      expect(await store.listAllReminders()).toMatchObject([{ completedAt: oil.date }]);
      await engine.sync();
      expect(server.live('reminder')).toMatchObject([{ completedAt: oil.date }]);
      expect(await store.reminders.get(reminderId)).toMatchObject({ completedAt: oil.date });
      expect(await store.counts()).toEqual(NONE);
    });

    it('opens the reminder again when the service is deleted, or refused', async () => {
      const id = await add({ reminderId });
      await store.services.delete(id);
      expect(await isDone()).toBe(false);

      await add({ reminderId });
      server.faults = [new ApiError(400, 'No.')];
      await engine.sync();
      expect(await isDone()).toBe(false);
    });

    it('still sends the service when the reminder was deleted elsewhere', async () => {
      await add({ reminderId });
      server.editElsewhere(reminderId, { deleted: true });
      await engine.sync();
      await engine.sync();
      expect(server.live('service_record')).toHaveLength(1);
      expect(await store.counts()).toEqual(NONE);
    });
  });
});
