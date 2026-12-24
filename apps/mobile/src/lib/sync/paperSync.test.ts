import { randomUUID } from 'node:crypto';

import { VehicleRole } from '@vehicle-vault/shared';

import { FakeServer, VEHICLE_ID } from '../../test/fakeServer';
import { MemoryFiles } from '../../test/memoryFiles';
import { openNodeDatabase } from '../../test/nodeDatabase';
import { ApiError } from '../api/errors';
import { LocalStore } from '../db/localStore';
import type { PaperEntry } from '../db/paperRow';
import { SyncEngine } from './syncEngine';

const policy: PaperEntry = {
  kind: 'insurance',
  provider: 'HDFC ERGO',
  number: '2314/5678',
  startDate: '2026-04-01T00:00:00.000Z',
  endDate: '2027-03-31T00:00:00.000Z',
  notes: null,
  details: { premiumAmount: 12_000, insuredValue: null },
};

describe('SyncEngine, for papers', () => {
  let server: FakeServer;
  let store: LocalStore;
  let files: MemoryFiles;
  let engine: SyncEngine;
  const onError = jest.fn();

  beforeEach(async () => {
    onError.mockClear();
    server = new FakeServer();
    files = new MemoryFiles();
    store = await LocalStore.open(openNodeDatabase(), files);
    engine = new SyncEngine(server, store, onError);
    await engine.sync();
    server.calls = [];
  });

  afterEach(() => expect(onError).not.toHaveBeenCalled());

  const addPaper = async () => {
    const id = randomUUID();
    await store.papers.add(id, VEHICLE_ID, policy);
    return id;
  };
  const addFile = async (paperId: string) => {
    const id = randomUUID();
    await store.files.add(paperId, {
      id,
      name: 'Policy.jpg',
      mimeType: 'image/jpeg',
      size: 1000,
      uri: 'file:///cache/photo.jpg',
    });
    return id;
  };
  const NONE = { unsent: 0, needsAttention: 0 };

  it('sends a paper added offline, then its photo, and keeps the photo here', async () => {
    const paperId = await addPaper();
    const fileId = await addFile(paperId);
    expect(await store.counts()).toEqual({ unsent: 2, needsAttention: 0 });
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ unsentCount: 2 });
    expect(await store.onlyFillUpsUnsent()).toBe(false);

    expect(await engine.sync()).toBe('done');

    expect(server.calls).toEqual([
      `POST /vehicles/${VEHICLE_ID}/documents`,
      `POST /vehicle-documents/insurance/${paperId}/attachments`,
      'GET /sync/changes',
    ]);
    expect(server.live('document')).toMatchObject([
      { id: paperId, number: '2314/5678', details: { premiumAmount: 12_000 } },
    ]);
    expect(server.live('attachment')).toMatchObject([{ id: fileId, insurancePolicyId: paperId }]);
    expect(await store.counts()).toEqual(NONE);
    expect(await store.files.list(paperId)).toMatchObject([
      { id: fileId, isUnsent: false, uri: `file:///papers/${fileId}.jpg` },
    ]);
  });

  it('does not add a photo twice when the answer was lost', async () => {
    const paperId = await addPaper();
    await engine.sync();
    await addFile(paperId);
    server.faults = ['lost-answer'];
    expect(await engine.sync()).toBe('offline');
    expect(await engine.sync()).toBe('done');
    expect(server.live('attachment')).toHaveLength(1);
    expect(await store.counts()).toEqual(NONE);
  });

  it('deletes a photo whose upload got no answer from the server too', async () => {
    const paperId = await addPaper();
    await engine.sync();
    const fileId = await addFile(paperId);
    server.faults = ['lost-answer'];
    await engine.sync();
    await store.files.delete(fileId);
    await engine.sync();
    expect(server.live('attachment')).toEqual([]);
    expect(await store.files.list(paperId)).toEqual([]);
    expect(files.kept.size).toBe(0);
  });

  it('sends edits, clearing what was cleared, and deletes by kind', async () => {
    const id = await addPaper();
    await engine.sync();
    await store.papers.edit(id, { ...policy, provider: null });
    await engine.sync();
    expect(server.live('document')).toMatchObject([{ provider: null, number: '2314/5678' }]);

    server.calls = [];
    await store.papers.delete(id);
    await engine.sync();
    expect(server.calls[0]).toBe(`DELETE /vehicles/${VEHICLE_ID}/documents/insurance/${id}`);
    expect(server.live('document')).toEqual([]);
    expect(await store.listPapers(VEHICLE_ID)).toEqual([]);
  });

  it('asks which to keep when a paper changed here and there', async () => {
    const id = await addPaper();
    await engine.sync();
    server.editElsewhere(id, { number: 'THEIRS' });
    await store.papers.edit(id, { ...policy, number: 'MINE' });
    await engine.sync();
    expect(await store.papers.get(id)).toMatchObject({
      number: 'MINE',
      serverCopy: { number: 'THEIRS' },
    });
    await store.papers.undo(id);
    expect(await store.papers.get(id)).toMatchObject({ number: 'THEIRS', isUnsent: false });
  });

  it('brings papers and their files to the phone, and takes away what is deleted', async () => {
    const [paperId, fileId] = [randomUUID(), randomUUID()];
    server.addPaperElsewhere({ id: paperId, policyNumber: 'P-1', endDate: policy.endDate }, fileId);
    await engine.sync();
    expect(await store.listPapers(VEHICLE_ID)).toMatchObject([{ id: paperId, number: 'P-1' }]);
    expect(await store.files.list(paperId)).toMatchObject([
      { name: 'policy.pdf', uri: `file:///papers/${fileId}.pdf` },
    ]);

    server.editElsewhere(fileId, { deleted: true });
    server.editElsewhere(paperId, { deleted: true });
    await engine.sync();
    expect(await store.listPapers(VEHICLE_ID)).toEqual([]);
    expect(files.kept.size).toBe(0);
  });

  it('leaves the file of a replaced paper on the server until it is opened', async () => {
    const [old, oldFile, now] = [randomUUID(), randomUUID(), randomUUID()];
    server.addPaperElsewhere({ id: old, startDate: '2025-04-01T00:00:00.000Z' }, oldFile);
    server.addPaperElsewhere({ id: now, startDate: '2026-04-01T00:00:00.000Z' }, randomUUID());
    await engine.sync();
    expect(files.kept.size).toBe(1);

    const [file] = await store.files.list(old);
    expect(file).toMatchObject({ uri: null });
    await engine.fetchFile(file!);
    expect((await store.files.list(old))[0]!.uri).toContain(oldFile);
  });

  it('fetches the other files when one will not come, and tries that one again', async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    server.addPaperElsewhere({ id: a }, randomUUID());
    server.addPaperElsewhere({ id: b, kind: 'puc' }, randomUUID());
    const { download } = server;
    let failures = 1;
    server.download = async (path) => {
      if (failures-- > 0) throw new ApiError(500, 'Storage is down');
      return download(path);
    };
    expect(await engine.sync()).toBe('done');
    expect(files.kept.size).toBe(1);
    await engine.sync();
    expect(files.kept.size).toBe(2);
  });

  it('holds back a photo the server refused, says so on its paper, and lets it be removed', async () => {
    const paperId = await addPaper();
    await engine.sync();
    const fileId = await addFile(paperId);
    server.faults = [new ApiError(400, 'Uploaded files cannot be empty.')];
    expect(await engine.sync()).toBe('done');
    expect(await store.counts()).toEqual({ unsent: 1, needsAttention: 1 });
    expect(await store.listPapers(VEHICLE_ID)).toMatchObject([
      { error: 'Uploaded files cannot be empty.', isUnsent: true },
    ]);
    await store.files.delete(fileId);
    expect(await store.counts()).toEqual(NONE);
  });

  it('keeps neither the row nor the file when the phone is full', async () => {
    const paperId = await addPaper();
    files.isFull = true;
    await expect(addFile(paperId)).rejects.toThrow('No space');
    expect(await store.files.list(paperId)).toEqual([]);
  });

  it('counts nothing for a paper added and deleted offline, photo and all', async () => {
    const id = await addPaper();
    await addFile(id);
    await store.papers.delete(id);
    expect(await store.counts()).toEqual(NONE);
    await engine.sync();
    expect(server.calls).toEqual(['GET /sync/changes']);
    expect(files.kept.size).toBe(0);
  });

  it('keeps a photo that never got out when its vehicle is lost, and sends it if that returns', async () => {
    const paperId = await addPaper();
    await engine.sync();
    await addFile(paperId);
    const { role } = server.vehicles.get(VEHICLE_ID)!;
    server.vehicles.delete(VEHICLE_ID);
    await engine.sync();
    expect(await store.getVehicle(VEHICLE_ID)).toMatchObject({ accessLost: true });
    expect(await store.files.list(paperId)).toHaveLength(1);

    server.vehicles.set(VEHICLE_ID, { role, revision: ++server.revision });
    await engine.sync();
    await engine.sync();
    expect(server.live('attachment')).toHaveLength(1);
    expect(await store.counts()).toEqual(NONE);
  });

  it('takes papers and files off the phone with a vehicle no longer shared', async () => {
    server.addPaperElsewhere({ id: randomUUID() }, randomUUID());
    await engine.sync();
    server.vehicles.delete(VEHICLE_ID);
    await engine.sync();
    expect(await store.listVehicles()).toEqual([]);
    expect(files.kept.size).toBe(0);
  });

  it('starts over without fetching again the files it has', async () => {
    const paperId = randomUUID();
    server.addPaperElsewhere({ id: paperId }, randomUUID());
    await engine.sync();
    await store.resetForFullSync();
    server.calls = [];
    await engine.sync();
    expect(server.calls).toEqual(['GET /sync/changes']);
    expect((await store.files.list(paperId))[0]!.uri).not.toBeNull();
  });

  it('syncs past a kind of paper, and a kind of deletion, it does not know', async () => {
    server.extra = {
      documents: [{ id: randomUUID(), kind: 'driving_licence' }],
      deleted: [{ type: 'toll_tag', id: randomUUID() }],
    };
    server.addPaperElsewhere({ id: randomUUID() });
    expect(await engine.sync()).toBe('done');
    expect(await store.listPapers(VEHICLE_ID)).toHaveLength(1);
  });

  it('refuses a paper from someone who can only view', async () => {
    const id = await addPaper();
    server.vehicles.set(VEHICLE_ID, { role: VehicleRole.Viewer, revision: ++server.revision });
    server.faults = [new ApiError(403, 'no')];
    await engine.sync();
    expect(await store.papers.get(id)).toMatchObject({
      error: 'You can only view this vehicle, not add to it.',
    });
  });

  it('leaves nothing behind at sign-out', async () => {
    server.addPaperElsewhere({ id: randomUUID() }, randomUUID());
    await engine.sync();
    await store.wipe();
    expect(files.kept.size).toBe(0);
    expect(await store.listPapers(VEHICLE_ID)).toEqual([]);
  });
});
