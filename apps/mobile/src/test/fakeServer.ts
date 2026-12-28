import { randomUUID } from 'node:crypto';

import { FuelType, VehicleRole, VehicleType } from '@vehicle-vault/shared';

import { ApiError, OfflineError } from '../lib/api/errors';
import type { RequestOptions } from '../lib/api/request';

type Type = 'fuel_log' | 'reminder' | 'service_record' | 'document' | 'attachment';
type NewRow = Record<string, unknown> & {
  id: string;
  vehicleId: string;
  /** Which kind of record this is; `type` is a reminder's own. */
  table: Type;
  deleted?: boolean;
};
type Row = NewRow & { revision: number };
type Fault = 'offline' | 'lost-answer' | ApiError;

export const VEHICLE_ID = '11111111-1111-4111-8111-111111111111';
const AT = '2026-12-01T00:00:00.000Z';
/** When the next of a repeating reminder is due, once one is done. */
export const NEXT_DUE = '2027-12-01T00:00:00.000Z';

/**
 * The API's sync rules in memory: idempotent creates, `If-Match`, tombstones and
 * a cursor. `faults` go to the next calls in turn; 'lost-answer' does the work
 * and then loses the reply, which is the case that makes duplicates.
 */
export class FakeServer {
  revision = 1;
  rows = new Map<string, Row>();
  vehicles = new Map<
    string,
    { revision: number; role: VehicleRole; odometer?: number; input?: object }
  >([[VEHICLE_ID, { revision: 1, role: VehicleRole.Owner }]]);
  faults: Fault[] = [];
  calls: string[] = [];
  /** Put into the feed as they are: things an older app does not know. */
  extra = { documents: [] as unknown[], deleted: [] as unknown[] };

  call = async (path: string, options: RequestOptions = {}): Promise<unknown> => {
    const method = options.method ?? 'GET';
    return this.answer(`${method} ${path.replace(/\?.*/, '')}`, () =>
      this.handle(method, path, options),
    );
  };

  download = async (path: string): Promise<void> => {
    await this.answer(`GET ${path}`, () => this.find(path.split('/')[2]!));
  };

  /** A change made on another device. */
  editElsewhere(id: string, change: Record<string, unknown>) {
    this.rows.set(id, { ...this.rows.get(id)!, ...change, revision: ++this.revision });
  }

  live(type: Type = 'fuel_log') {
    return [...this.rows.values()].filter((row) => row.table === type && !row.deleted);
  }

  /** A paper and its file, added on another device. */
  addPaperElsewhere(paper: Record<string, unknown> & { id: string }, fileId?: string) {
    this.put(paperRow({ kind: 'insurance', ...paper }, VEHICLE_ID));
    if (fileId) this.addFileElsewhere(fileId, paper.id);
  }

  addReminderElsewhere(reminder: Record<string, unknown> & { id: string; title: string }) {
    this.put({ ...reminderRow(reminder), id: reminder.id, vehicleId: VEHICLE_ID });
  }

  addFileElsewhere(id: string, ownerId: string) {
    this.put(fileRow(id, this.rows.get(ownerId)!, 'policy.pdf', 'application/pdf'));
  }

  addServiceElsewhere(service: Record<string, unknown> & { id: string }) {
    this.put({ ...serviceRow(service), id: service.id, vehicleId: VEHICLE_ID });
  }

  private async answer<T>(call: string, work: () => T): Promise<T> {
    this.calls.push(call);
    const fault = this.faults.shift();
    if (fault === 'offline') throw new OfflineError();
    if (fault instanceof ApiError) throw fault;
    const answer = work();
    if (fault === 'lost-answer') throw new OfflineError();
    return answer;
  }

  private handle(method: string, path: string, options: RequestOptions): unknown {
    if (path.startsWith('/sync/changes')) return this.changes(path);
    const parts = path.split('/').slice(1);

    if (method === 'POST' && path === '/vehicles') {
      const { id, ...input } = options.body as Input;
      if (!this.vehicles.has(id)) {
        this.vehicles.set(id, { revision: ++this.revision, role: VehicleRole.Owner, input });
      }
      return this.vehicle(id);
    }
    if (parts[2] === 'odometer') return this.moveOdometer(parts[1]!, options.body as Reading);
    if (method === 'PATCH' && parts[0] === 'vehicles' && parts.length === 2) {
      return this.editVehicle(parts[1]!, options.body as object);
    }
    if (method === 'POST' && parts[0] === 'fuel-logs') {
      return this.create(options.body, parts[2]!, (input) => ({ ...input, table: 'fuel_log' }));
    }
    if (method === 'POST' && parts[2] === 'reminders') {
      return this.create(options.body, parts[1]!, reminderRow);
    }
    if (method === 'POST' && parts[2] === 'maintenance-records') {
      const { reminderId, ...input } = options.body as Input;
      if (reminderId && !this.rows.has(input.id)) {
        const reminder = this.find(String(reminderId));
        this.put({ ...reminder, completedAt: input.serviceDate });
      }
      return this.create(input, parts[1]!, serviceRow);
    }
    if (method === 'POST' && parts[0] === 'vehicles') {
      return this.create(options.body, parts[1]!, (input) => paperRow(input, parts[1]!));
    }
    if (method === 'POST') {
      const owner = this.find(parts.at(-2)!);
      const { name, type } = options.file!;
      return this.create({ id: options.fields!.ids! }, owner.vehicleId, ({ id }) =>
        fileRow(id, owner, name, type),
      );
    }

    const row = this.find(parts.at(-1)!);
    if (options.ifMatch !== undefined && options.ifMatch !== row.revision) {
      throw new ApiError(412, 'Changed');
    }
    if (method === 'DELETE') {
      for (const file of this.live('attachment')) {
        if (ownerOf(file) === row.id) this.put({ ...file, deleted: true });
      }
      return this.put({ ...row, deleted: true });
    }
    if (row.table === 'document') {
      return this.put({ ...row, ...paperRow({ ...(options.body as Input), id: row.id }, '') });
    }
    const body = options.body as { completedAt?: string };
    if (row.table === 'reminder' && body.completedAt && row.repeatEveryMonths && !row.completedAt) {
      this.addReminderElsewhere({ id: randomUUID(), title: String(row.title), dueDate: NEXT_DUE });
    }
    const changes = Object.entries(body).map(([k, v]) => [k, v ?? undefined]);
    return this.put({ ...row, ...Object.fromEntries(changes) });
  }

  private vehicle(id: string) {
    const { revision, role, odometer = 12_000, input } = this.vehicles.get(id)!;
    return {
      id,
      registrationNumber: 'MH12AB1234',
      make: 'Hyundai',
      model: 'Creta',
      year: 2022,
      vehicleType: VehicleType.Car,
      fuelType: FuelType.Petrol,
      odometer,
      createdAt: AT,
      updatedAt: AT,
      ...input,
      revision,
      currentUserRole: role,
    };
  }

  private moveOdometer(id: string, { odometer }: Reading) {
    const stored = this.vehicles.get(id);
    if (!stored) throw new ApiError(404, 'Vehicle was not found');
    if (stored.role === VehicleRole.Viewer) throw new ApiError(403, 'You can only view this');
    if (odometer < this.vehicle(id).odometer) throw new ApiError(400, 'It already reads more');
    this.vehicles.set(id, { ...stored, odometer, revision: ++this.revision });
    return this.vehicle(id);
  }

  private editVehicle(id: string, changes: object) {
    const stored = this.vehicles.get(id);
    if (!stored) throw new ApiError(404, 'Vehicle was not found');
    if (stored.role === VehicleRole.Viewer) throw new ApiError(403, 'You can only view this');
    const input = { ...stored.input, ...changes };
    this.vehicles.set(id, { ...stored, input, revision: ++this.revision });
    return this.vehicle(id);
  }

  private find(id: string) {
    const row = this.rows.get(id);
    if (!row || row.deleted || !this.vehicles.has(row.vehicleId)) {
      throw new ApiError(404, 'Record was not found');
    }
    return row;
  }

  private create(body: unknown, vehicleId: string, build: (input: Input) => { table: Type }) {
    const input = body as Input;
    if (!this.vehicles.has(vehicleId)) throw new ApiError(404, 'Vehicle was not found');
    const stored = this.rows.get(input.id);
    if (stored?.deleted) throw new ApiError(410, 'This record has been deleted.');
    if (stored) return stored;
    return this.put({
      createdAt: AT,
      updatedAt: AT,
      ...build(input),
      id: input.id,
      vehicleId,
    } as NewRow);
  }

  private put(row: NewRow) {
    // An edit's body names no vehicle; the row it lands on does.
    const vehicleId = row.vehicleId || this.rows.get(row.id)!.vehicleId;
    const stored = { ...row, vehicleId, revision: ++this.revision };
    this.rows.set(row.id, stored);
    return stored;
  }

  private changes(path: string) {
    const since = Number(/cursor=(\d+)/.exec(path)?.[1] ?? 0);
    const changed = [...this.rows.values()].filter(
      (row) =>
        this.vehicles.has(row.vehicleId) &&
        Math.max(row.revision, this.vehicles.get(row.vehicleId)!.revision) > since,
    );
    const live = (type: Type) => changed.filter((row) => row.table === type && !row.deleted);
    return {
      vehicles: [...this.vehicles]
        .filter(([, { revision }]) => revision > since)
        .map(([id]) => this.vehicle(id)),
      fuelLogs: live('fuel_log'),
      reminders: live('reminder'),
      serviceRecords: live('service_record'),
      documents: [...live('document'), ...this.extra.documents],
      attachments: live('attachment'),
      deleted: [
        ...changed.filter((row) => row.deleted).map(({ table, id }) => ({ type: table, id })),
        ...this.extra.deleted,
      ],
      vehicleIds: [...this.vehicles.keys()],
      cursor: String(this.revision),
      hasMore: false,
    };
  }
}

type Reading = { odometer: number };
type Input = Record<string, unknown> & { id: string };

/** A reminder as the API answers with it. */
const reminderRow = (input: Input) => ({
  table: 'reminder' as const,
  type: 'service',
  status: 'upcoming',
  createdAt: AT,
  updatedAt: AT,
  ...input,
});

/** A service record as the API answers with it. */
const serviceRow = (input: Input) => ({
  table: 'service_record' as const,
  category: 'engine_oil',
  serviceDate: AT,
  odometer: 12_000,
  totalCost: 0,
  status: 'confirmed',
  createdAt: AT,
  updatedAt: AT,
  ...input,
  lineItems: ((input.lineItems ?? []) as object[]).map((line, position) => ({
    id: `${input.id}-${position}`,
    maintenanceRecordId: input.id,
    createdAt: AT,
    updatedAt: AT,
    ...line,
  })),
});

/** A document as the API answers with it, from the input it takes. */
function paperRow(input: Input, vehicleId: string): NewRow {
  const { id, kind, provider, startDate, endDate, notes, premiumAmount, insuredValue } = input;
  return {
    table: 'document',
    id,
    vehicleId,
    kind,
    provider: provider ?? null,
    number: input.policyNumber ?? input.number ?? null,
    startDate: startDate ?? null,
    endDate: endDate ?? null,
    notes: notes ?? null,
    details: { premiumAmount: premiumAmount ?? null, insuredValue: insuredValue ?? null },
    createdAt: AT,
    updatedAt: AT,
  };
}

const ownerOf = (file: Row) => file.insurancePolicyId ?? file.maintenanceRecordId;

function fileRow(id: string, owner: Row, originalFileName: string, mimeType: string): NewRow {
  return {
    table: 'attachment',
    id,
    vehicleId: owner.vehicleId,
    [owner.table === 'service_record' ? 'maintenanceRecordId' : 'insurancePolicyId']: owner.id,
    kind: mimeType === 'application/pdf' ? 'document' : 'image',
    fileName: `attachments/${id}`,
    originalFileName,
    mimeType,
    size: 1000,
    url: `/api/attachments/${id}/file`,
    uploadedAt: AT,
  };
}
