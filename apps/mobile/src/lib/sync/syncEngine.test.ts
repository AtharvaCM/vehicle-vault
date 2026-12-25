import { randomUUID } from 'node:crypto';

import { VehicleRole } from '@vehicle-vault/shared';

import { FakeServer, VEHICLE_ID } from '../../test/fakeServer';
import { MemoryFiles } from '../../test/memoryFiles';
import { openNodeDatabase } from '../../test/nodeDatabase';
import { ApiError } from '../api/errors';
import type { FuelEntry } from '../db/fuelLogRow';
import { ACCESS_LOST, LocalStore } from '../db/localStore';
import { SyncEngine } from './syncEngine';

const entry: FuelEntry = {
  date: '2026-12-24T00:00:00.000Z',
  odometer: 12_500,
  quantity: 20,
  price: 104.5,
  totalCost: 2090,
  isFullTank: true,
  density: null,
  paymentMethod: null,
  location: null,
  notes: 'Highway',
};

describe('SyncEngine', () => {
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

  const add = async (changes: Partial<FuelEntry> = {}) => {
    const id = randomUUID();
    await store.addFuelLog(id, VEHICLE_ID, { ...entry, ...changes });
    return id;
  };
  const addSynced = async () => {
    const id = await add();
    await engine.sync();
    return id;
  };

  // As the web once stored a field left empty.
  it('takes in records whose optional text is blank', async () => {
    const id = await addSynced();
    server.editElsewhere(id, { notes: '', location: ' ', paymentMethod: '', odometer: 12_600 });
    server.addReminderElsewhere({ id: randomUUID(), title: 'Tyres', notes: '' });

    expect(await engine.sync()).toBe('done');
    expect(await store.getFuelLog(id)).toMatchObject({
      odometer: 12_600,
      notes: null,
      location: null,
      paymentMethod: null,
    });
    expect(await store.reminders.listAll()).toMatchObject([{ title: 'Tyres', notes: null }]);
  });

  it('fetches vehicles, and sends a fill-up saved offline', async () => {
    expect(await store.listVehicles()).toMatchObject([{ id: VEHICLE_ID, role: 'owner' }]);
    const id = await add();
    expect(await store.counts()).toEqual({ unsent: 1, needsAttention: 0 });
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({
      latestOdometer: 12_500,
      unsentCount: 1,
    });

    expect(await engine.sync()).toBe('done');

    expect(server.live()).toMatchObject([{ id, totalCost: 2090, notes: 'Highway' }]);
    expect(await store.counts()).toEqual({ unsent: 0, needsAttention: 0 });
  });

  it('keeps a fill-up through a run with no signal', async () => {
    const id = await add();
    server.faults = ['offline'];
    expect(await engine.sync()).toBe('offline');
    expect(await store.getFuelLog(id)).toMatchObject({ isUnsent: true, error: null });
    expect(await engine.sync()).toBe('done');
    expect(server.live()).toHaveLength(1);
  });

  it('does not add a fill-up twice when the answer was lost', async () => {
    await add();
    server.faults = ['lost-answer'];
    await engine.sync();
    expect(await engine.sync()).toBe('done');
    expect(server.live()).toHaveLength(1);
    expect((await store.counts()).unsent).toBe(0);
  });

  it('sends an edit made after a create whose answer was lost', async () => {
    const id = await add();
    server.faults = ['lost-answer'];
    await engine.sync();
    await store.editFuelLog(id, { ...entry, totalCost: 3000 });
    await engine.sync();
    await engine.sync();
    expect(server.live()).toMatchObject([{ id, totalCost: 3000 }]);
    expect((await store.counts()).unsent).toBe(0);
  });

  it('does not bring back a fill-up deleted after a create whose answer was lost', async () => {
    const id = await add();
    server.faults = ['lost-answer'];
    await engine.sync();
    await store.deleteFuelLog(id);
    await engine.sync();
    expect(server.live()).toHaveLength(0);
    expect(await store.listFuelLogs(VEHICLE_ID)).toEqual([]);
    expect((await store.counts()).unsent).toBe(0);
  });

  it('never tells the server about one added and deleted offline', async () => {
    await store.deleteFuelLog(await add());
    await engine.sync();
    expect(server.calls).toEqual(['GET /sync/changes']);
  });

  it('sends edits, clearing what was cleared', async () => {
    const id = await addSynced();
    await store.editFuelLog(id, { ...entry, odometer: 12_600, notes: null });
    await engine.sync();
    expect(server.live()[0]).toMatchObject({ odometer: 12_600, notes: undefined });
    expect(await store.getFuelLog(id)).toMatchObject({ notes: null, isUnsent: false });
  });

  it('takes changes and deletions made elsewhere', async () => {
    const [a, b] = [await addSynced(), await addSynced()];
    server.editElsewhere(a, { totalCost: 1 });
    server.editElsewhere(b, { deleted: true });
    await engine.sync();
    expect(await store.listFuelLogs(VEHICLE_ID)).toMatchObject([{ id: a, totalCost: 1 }]);
  });

  describe('when both sides changed', () => {
    let id: string;
    beforeEach(async () => {
      id = await addSynced();
      server.editElsewhere(id, { totalCost: 1111 });
      await store.editFuelLog(id, { ...entry, totalCost: 2222 });
      await engine.sync();
    });

    it('overwrites neither, and asks', async () => {
      expect(server.live()[0]!.totalCost).toBe(1111);
      expect(await store.getFuelLog(id)).toMatchObject({
        totalCost: 2222,
        serverCopy: { totalCost: 1111 },
      });
      expect(await store.counts()).toEqual({ unsent: 1, needsAttention: 1 });
      server.calls = [];
      await engine.sync();
      expect(server.calls).toEqual(['GET /sync/changes']);
    });

    it('sends this version when it is saved again', async () => {
      await store.editFuelLog(id, { ...entry, totalCost: 2222 });
      await engine.sync();
      expect(server.live()[0]!.totalCost).toBe(2222);
      expect(await store.counts()).toEqual({ unsent: 0, needsAttention: 0 });
    });

    it('takes the other one when this is undone', async () => {
      await store.undoChange(id);
      expect(await store.getFuelLog(id)).toMatchObject({ totalCost: 1111, isUnsent: false });
    });
  });

  it('is not a conflict when both sides made the same change', async () => {
    const id = await addSynced();
    server.editElsewhere(id, { totalCost: 2222 });
    await store.editFuelLog(id, { ...entry, totalCost: 2222 });
    await engine.sync();
    expect(await store.counts()).toEqual({ unsent: 0, needsAttention: 0 });
  });

  it('holds back a refused fill-up and carries on with the rest', async () => {
    const bad = await add();
    await add();
    server.faults = [new ApiError(400, 'Odometer is wrong')];
    expect(await engine.sync()).toBe('done');
    expect(server.live()).toHaveLength(1);
    expect(await store.getFuelLog(bad)).toMatchObject({ error: 'Odometer is wrong' });
    expect(await store.counts()).toEqual({ unsent: 1, needsAttention: 1 });

    await store.deleteFuelLog(bad);
    expect((await store.counts()).unsent).toBe(0);
  });

  it('can undo an edit the server refused, and shows a refused delete again', async () => {
    const id = await addSynced();
    await store.editFuelLog(id, { ...entry, totalCost: 9 });
    server.faults = [new ApiError(403, 'no')];
    await engine.sync();
    expect(await store.getFuelLog(id)).toMatchObject({ canUndo: true });
    await store.undoChange(id);
    expect(await store.getFuelLog(id)).toMatchObject({ totalCost: 2090, isUnsent: false });

    await store.deleteFuelLog(id);
    server.faults = [new ApiError(403, 'no')];
    await engine.sync();
    expect(await store.getFuelLog(id)).toMatchObject({ canUndo: true });
  });

  it('keeps an edit made while its own create is on the way', async () => {
    const id = await add();
    const { call } = server;
    server.call = async (path, options) => {
      const answer = await call(path, options);
      if (options?.method === 'POST') {
        await store.editFuelLog(id, { ...entry, totalCost: 7777 });
        void engine.sync();
      }
      return answer;
    };
    expect(await engine.sync()).toBe('done');
    expect(server.live()).toMatchObject([{ id, totalCost: 7777 }]);
    expect((await store.counts()).unsent).toBe(0);
  });

  it('drops a vehicle no longer shared, but not fill-ups that never got out', async () => {
    await addSynced();
    const unsent = await add();
    const { role } = server.vehicles.get(VEHICLE_ID)!;
    server.vehicles.delete(VEHICLE_ID);
    await engine.sync();

    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ accessLost: true });
    expect(await store.listFuelLogs(VEHICLE_ID)).toMatchObject([
      { id: unsent, error: ACCESS_LOST },
    ]);

    // Shared again: it goes through.
    server.vehicles.set(VEHICLE_ID, { role, revision: ++server.revision });
    await engine.sync();
    await engine.sync();
    expect(server.live()).toHaveLength(2);
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ accessLost: false });
    expect((await store.counts()).unsent).toBe(0);
  });

  it('forgets a lost vehicle once its last unsent fill-up is discarded', async () => {
    const unsent = await add();
    server.vehicles.delete(VEHICLE_ID);
    await engine.sync();
    await store.deleteFuelLog(unsent);
    expect(await store.listVehicles()).toEqual([]);
  });

  it('starts over when the server no longer knows the cursor, keeping unsent fill-ups', async () => {
    await addSynced();
    const { call } = server;
    let refused = false;
    server.call = async (path, options) => {
      if (path.includes('cursor=') && !refused) {
        refused = true;
        await add();
        throw new ApiError(410, 'Start again');
      }
      return call(path, options);
    };
    expect(await engine.sync()).toBe('done');
    expect(await store.listFuelLogs(VEHICLE_ID)).toHaveLength(2);
    expect((await store.counts()).unsent).toBe(1);
  });

  describe('a reading entered by itself', () => {
    const vehicle = async () => (await store.getVehicle(VEHICLE_ID))!;

    it('is shown at once, kept offline, and sent', async () => {
      await store.setOdometer(VEHICLE_ID, 12_800);
      expect(await vehicle()).toMatchObject({
        latestOdometer: 12_800,
        isOdometerUnsent: true,
        unsentCount: 1,
      });
      expect(await store.counts()).toMatchObject({ unsent: 1 });
      expect(await store.onlyFillUpsUnsent()).toBe(false);

      server.faults = ['offline'];
      expect(await engine.sync()).toBe('offline');
      expect((await vehicle()).isOdometerUnsent).toBe(true);

      expect(await engine.sync()).toBe('done');
      expect(server.vehicles.get(VEHICLE_ID)!.odometer).toBe(12_800);
      expect(await vehicle()).toMatchObject({
        odometer: 12_800,
        latestOdometer: 12_800,
        isOdometerUnsent: false,
        unsentCount: 0,
      });
    });

    it('is sent again when the answer was lost', async () => {
      await store.setOdometer(VEHICLE_ID, 12_800);
      server.faults = ['lost-answer'];
      expect(await engine.sync()).toBe('offline');
      expect(await engine.sync()).toBe('done');
      expect(await vehicle()).toMatchObject({ odometer: 12_800, isOdometerUnsent: false });
    });

    it('gives way to a higher one from elsewhere', async () => {
      await store.setOdometer(VEHICLE_ID, 12_800);
      server.vehicles.set(VEHICLE_ID, {
        revision: ++server.revision,
        role: VehicleRole.Owner,
        odometer: 13_000,
      });
      expect(await engine.sync()).toBe('done');
      expect(await vehicle()).toMatchObject({ latestOdometer: 13_000, isOdometerUnsent: false });
    });

    it('is not lost when a newer one is entered while it is on the way', async () => {
      await store.setOdometer(VEHICLE_ID, 12_800);
      const { call } = server;
      server.call = async (path, options) => {
        const answer = await call(path, options);
        if (path.endsWith('/odometer')) {
          server.call = call;
          await store.setOdometer(VEHICLE_ID, 12_900);
        }
        return answer;
      };
      await engine.sync();
      expect(await vehicle()).toMatchObject({ latestOdometer: 12_900, isOdometerUnsent: true });
      await engine.sync();
      expect(server.vehicles.get(VEHICLE_ID)!.odometer).toBe(12_900);
    });

    it('goes with a vehicle no longer shared', async () => {
      await store.setOdometer(VEHICLE_ID, 12_800);
      server.vehicles.clear();
      expect(await engine.sync()).toBe('done');
      expect(await store.listVehicles()).toEqual([]);
      expect(await store.counts()).toMatchObject({ unsent: 0 });
    });
  });

  it('stops and says so when the server is down, without reporting it as a bug', async () => {
    server.faults = [new ApiError(503, 'busy')];
    expect(await engine.sync()).toBe('failed');
    expect(onError).not.toHaveBeenCalled();
  });

  it('updates the role when it changes', async () => {
    server.vehicles.set(VEHICLE_ID, { role: VehicleRole.Viewer, revision: ++server.revision });
    await engine.sync();
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ role: VehicleRole.Viewer });
  });
});
