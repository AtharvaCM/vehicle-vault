import { FuelType, VehicleRole, VehicleType } from '@vehicle-vault/shared';

import { ApiError, OfflineError } from '../lib/api/errors';
import type { RequestOptions } from '../lib/api/request';

type Row = Record<string, unknown> & { id: string; vehicleId: string; revision: number };
type Fault = 'offline' | 'lost-answer' | ApiError;

export const VEHICLE_ID = '11111111-1111-4111-8111-111111111111';
const AT = '2026-12-01T00:00:00.000Z';

/**
 * The API's sync rules in memory: idempotent creates, `If-Match`, tombstones and
 * a cursor. `faults` go to the next calls in turn; 'lost-answer' does the work
 * and then loses the reply, which is the case that makes duplicates.
 */
export class FakeServer {
  revision = 1;
  logs = new Map<string, Row & { deleted?: boolean }>();
  vehicles = new Map<string, { revision: number; role: VehicleRole }>([
    [VEHICLE_ID, { revision: 1, role: VehicleRole.Owner }],
  ]);
  faults: Fault[] = [];
  calls: string[] = [];

  call = async (path: string, options: RequestOptions = {}): Promise<unknown> => {
    const method = options.method ?? 'GET';
    this.calls.push(`${method} ${path.replace(/\?.*/, '')}`);
    const fault = this.faults.shift();
    if (fault === 'offline') throw new OfflineError();
    if (fault instanceof ApiError) throw fault;
    const answer = this.handle(method, path, options);
    if (fault === 'lost-answer') throw new OfflineError();
    return answer;
  };

  /** A change made on another device. */
  editElsewhere(id: string, change: Record<string, unknown>) {
    this.logs.set(id, { ...this.logs.get(id)!, ...change, revision: ++this.revision });
  }

  live() {
    return [...this.logs.values()].filter((log) => !log.deleted);
  }

  private handle(method: string, path: string, { body, ifMatch }: RequestOptions) {
    if (path.startsWith('/sync/changes')) return this.changes(path);
    const id = path.split('/').pop()!;

    if (method === 'POST') {
      const input = body as { id: string };
      if (!this.vehicles.has(id)) throw new ApiError(404, 'Vehicle was not found');
      const stored = this.logs.get(input.id);
      if (stored?.deleted) throw new ApiError(410, 'This record has been deleted.');
      if (stored) return stored;
      return this.put({ ...input, vehicleId: id, createdAt: AT, updatedAt: AT, revision: 0 });
    }

    const log = this.logs.get(id);
    if (!log || log.deleted || !this.vehicles.has(log.vehicleId)) {
      throw new ApiError(404, 'Fuel log was not found');
    }
    if (ifMatch !== undefined && ifMatch !== log.revision) throw new ApiError(412, 'Changed');
    if (method === 'DELETE') return this.put({ ...log, deleted: true });
    const changes = Object.entries(body as object).map(([k, v]) => [k, v ?? undefined]);
    return this.put({ ...log, ...Object.fromEntries(changes) });
  }

  private put(row: Row & { deleted?: boolean }) {
    const stored = { ...row, revision: ++this.revision };
    this.logs.set(row.id, stored);
    return stored;
  }

  private changes(path: string) {
    const since = Number(/cursor=(\d+)/.exec(path)?.[1] ?? 0);
    const changed = [...this.logs.values()].filter(
      (log) =>
        this.vehicles.has(log.vehicleId) &&
        Math.max(log.revision, this.vehicles.get(log.vehicleId)!.revision) > since,
    );
    return {
      vehicles: [...this.vehicles]
        .filter(([, { revision }]) => revision > since)
        .map(([id, { revision, role }]) => ({
          id,
          registrationNumber: 'MH12AB1234',
          make: 'Hyundai',
          model: 'Creta',
          year: 2022,
          vehicleType: VehicleType.Car,
          fuelType: FuelType.Petrol,
          odometer: 12_000,
          createdAt: AT,
          updatedAt: AT,
          revision,
          currentUserRole: role,
        })),
      fuelLogs: changed.filter((log) => !log.deleted),
      documents: [],
      attachments: [],
      deleted: changed.filter((log) => log.deleted).map(({ id }) => ({ type: 'fuel_log', id })),
      vehicleIds: [...this.vehicles.keys()],
      cursor: String(this.revision),
      hasMore: false,
    };
  }
}
