import { describe, expect, it, vi } from 'vitest';

import { hideDeleted, liveFilterFor, withoutDeleted } from './soft-delete';

describe('soft-delete filter', () => {
  it('knows what makes a row of each model live', () => {
    expect(liveFilterFor('FuelLog')).toEqual({ deletedAt: null });
    // No marker of its own: hidden through the vehicle it belongs to.
    expect(liveFilterFor('Accessory')).toEqual({ vehicle: { deletedAt: null } });
    expect(liveFilterFor('MaintenanceLineItem')).toEqual({
      maintenanceRecord: { deletedAt: null },
    });
    expect(liveFilterFor('Claim')).toEqual({ insurancePolicy: { deletedAt: null } });
    expect(liveFilterFor('User')).toBeNull();
  });

  it('adds itself to a read, keeping the unique field and any AND already there', () => {
    expect(hideDeleted('FuelLog', 'findUnique', { where: { id: 'a' } })).toEqual({
      where: { id: 'a', AND: [{ deletedAt: null }] },
    });
    expect(hideDeleted('FuelLog', 'findMany', undefined)).toEqual({ where: { deletedAt: null } });
    expect(hideDeleted('FuelLog', 'findMany', { where: { AND: { vehicleId: 'v' } } })).toEqual({
      where: { AND: [{ vehicleId: 'v' }, { deletedAt: null }] },
    });
  });

  it('reaches nested lists, counts and relation conditions', () => {
    expect(
      hideDeleted('Vehicle', 'findMany', {
        where: { members: { some: { userId: 'u' } }, fuelLogs: { none: {} } },
        include: { fuelLogs: true, _count: { select: { fuelLogs: true } } },
      }),
    ).toEqual({
      where: {
        members: { some: { userId: 'u', AND: [{ vehicle: { deletedAt: null } }] } },
        fuelLogs: { none: { AND: [{ deletedAt: null }] } },
        AND: [{ deletedAt: null }],
      },
      include: {
        fuelLogs: { where: { deletedAt: null } },
        _count: { select: { fuelLogs: { where: { deletedAt: null } } } },
      },
    });
  });

  it('leaves dates and creates alone', () => {
    const since = new Date();
    expect(hideDeleted('FuelLog', 'findMany', { where: { date: { gte: since } } })).toEqual({
      where: { date: { gte: since }, AND: [{ deletedAt: null }] },
    });
    const create = { data: { id: 'a' } };
    expect(hideDeleted('FuelLog', 'create', create)).toEqual(create);
  });

  it('wraps the delegates of a client and nothing else', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const client = withoutDeleted({ fuelLog: { findMany }, $connect: () => 'connected' });

    await client.fuelLog.findMany({ where: { vehicleId: 'v' } });

    expect(findMany).toHaveBeenCalledWith({
      where: { vehicleId: 'v', AND: [{ deletedAt: null }] },
    });
    expect(client.$connect()).toBe('connected');
  });
});
