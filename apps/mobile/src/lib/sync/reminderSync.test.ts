import { randomUUID } from 'node:crypto';

import { ReminderType, VehicleRole } from '@vehicle-vault/shared';

import { FakeServer, NEXT_DUE, VEHICLE_ID } from '../../test/fakeServer';
import { MemoryFiles } from '../../test/memoryFiles';
import { openNodeDatabase } from '../../test/nodeDatabase';
import { ApiError } from '../api/errors';
import { LocalStore } from '../db/localStore';
import type { ReminderEntry } from '../db/reminderRow';
import { SyncEngine } from './syncEngine';

const coolant: ReminderEntry = {
  title: 'Coolant',
  type: ReminderType.Service,
  dueDate: '2027-01-15T00:00:00.000Z',
  dueOdometer: null,
  notes: null,
  repeatEveryMonths: null,
  repeatEveryKm: null,
  completedAt: null,
  followsPaperId: null,
};
const DONE_AT = '2026-12-20T09:00:00.000Z';
const NONE = { unsent: 0, needsAttention: 0 };

describe('SyncEngine, for reminders', () => {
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

  const add = async (entry: Partial<ReminderEntry> = {}) => {
    const id = randomUUID();
    await store.reminders.add(id, VEHICLE_ID, { ...coolant, ...entry });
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
    expect(server.live('reminder')).toMatchObject([{ id, title: 'Coolant' }]);
    expect(await store.counts()).toEqual(NONE);
  });

  it('completes one that was never sent, in the same sync', async () => {
    const id = await add();
    await store.reminders.edit(id, { ...coolant, completedAt: DONE_AT });
    await engine.sync();
    expect(server.calls).toEqual([
      `POST /vehicles/${VEHICLE_ID}/reminders`,
      `PATCH /reminders/${id}`,
      'GET /sync/changes',
    ]);
    expect(server.live('reminder')).toMatchObject([{ id, completedAt: DONE_AT }]);
    expect(await store.counts()).toEqual(NONE);
  });

  it('brings the next one of a repeating reminder, only once though the answer was lost', async () => {
    const id = await add({ repeatEveryMonths: 12 });
    await engine.sync();
    await store.reminders.edit(id, {
      ...coolant,
      repeatEveryMonths: 12,
      title: 'Coolant flush',
      completedAt: DONE_AT,
    });
    server.faults = ['lost-answer'];
    await engine.sync();
    expect(await engine.sync()).toBe('done');
    expect(await store.listReminders(VEHICLE_ID)).toMatchObject([
      { id, title: 'Coolant flush', completedAt: DONE_AT, serverCopy: null },
      { dueDate: NEXT_DUE, completedAt: null },
    ]);
    expect(await store.counts()).toEqual(NONE);
  });

  it('asks nothing when it was done here and there', async () => {
    const id = await add();
    await engine.sync();
    server.editElsewhere(id, { completedAt: '2026-12-19T00:00:00.000Z' });
    await store.reminders.edit(id, { ...coolant, completedAt: DONE_AT });
    await engine.sync();
    expect(await store.counts()).toEqual(NONE);
    expect(await store.reminders.get(id)).toMatchObject({
      completedAt: '2026-12-19T00:00:00.000Z',
    });
  });

  it('asks which to keep when it was moved here and there', async () => {
    const id = await add();
    await engine.sync();
    const [mine, theirs] = ['2027-02-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z'];
    server.editElsewhere(id, { dueDate: theirs });
    await store.reminders.edit(id, { ...coolant, dueDate: mine });
    await engine.sync();
    const conflict = await store.reminders.get(id);
    expect(conflict).toMatchObject({ dueDate: mine, serverCopy: { dueDate: theirs } });

    await store.reminders.edit(id, conflict!);
    await engine.sync();
    expect(server.live('reminder')).toMatchObject([{ dueDate: mine }]);
  });

  it('clears there what was cleared here', async () => {
    const id = await add({ notes: 'Red kind', dueOdometer: 20_000 });
    await engine.sync();
    await store.reminders.edit(id, { ...coolant, dueDate: null, dueOdometer: 20_000 });
    await engine.sync();
    const [stored] = server.live('reminder');
    expect(stored).toMatchObject({ dueOdometer: 20_000 });
    expect(stored!.notes).toBeUndefined();
    expect(stored!.dueDate).toBeUndefined();
  });

  it('never sends the date of one that follows a paper', async () => {
    const id = randomUUID();
    server.addReminderElsewhere({
      id,
      title: 'Insurance renewal',
      type: ReminderType.Insurance,
      dueDate: '2027-03-31T00:00:00.000Z',
      renewsDocument: { id: randomUUID(), kind: 'insurance' },
    });
    await engine.sync();
    const local = await store.reminders.get(id);
    expect(local?.followsPaperId).not.toBeNull();
    const call = jest.spyOn(server, 'call');
    await store.reminders.edit(id, { ...local!, title: 'Renew' });
    await engine.sync();
    expect(call.mock.calls[0]![1]!.body).toMatchObject({ title: 'Renew' });
    expect(call.mock.calls[0]![1]!.body).not.toHaveProperty('dueDate');
  });

  it('deletes here and there, and takes away what was deleted there', async () => {
    const [mine, theirs] = [await add(), await add()];
    await engine.sync();
    await store.reminders.delete(mine);
    server.editElsewhere(theirs, { deleted: true });
    await engine.sync();
    expect(server.live('reminder')).toEqual([]);
    expect(await store.listReminders(VEHICLE_ID)).toEqual([]);
  });

  it('holds back a refused one, and says why', async () => {
    const id = await add();
    server.vehicles.set(VEHICLE_ID, { role: VehicleRole.Viewer, revision: ++server.revision });
    server.faults = [new ApiError(403, 'no')];
    await engine.sync();
    expect(await store.reminders.get(id)).toMatchObject({
      error: 'You can only view this vehicle, not add to it.',
    });
    expect(await store.counts()).toEqual({ unsent: 1, needsAttention: 1 });
  });

  it('keeps one not sent when its vehicle is lost, out of what is upcoming', async () => {
    await add();
    server.vehicles.delete(VEHICLE_ID);
    server.faults = [new ApiError(404, 'Vehicle was not found')];
    await engine.sync();
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ accessLost: true });
    expect(await store.listReminders(VEHICLE_ID)).toHaveLength(1);
    expect(await store.reminders.listAll()).toEqual([]);
  });

  it('leaves nothing behind at sign-out', async () => {
    await add();
    await store.wipe();
    expect(await store.listReminders(VEHICLE_ID)).toEqual([]);
  });
});
