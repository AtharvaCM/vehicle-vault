import { MaintenanceCategory, VehicleType } from '@vehicle-vault/shared';

import { NO_DETAILS, type ServiceEntry } from './db/serviceRow';
import { emptyService, readServiceForm, serviceFormFrom } from './serviceForm';
import { nextDueWords, serviceOptions } from './services';

const TODAY = '2026-12-24T00:00:00.000Z';
const filled = { ...emptyService(TODAY), odometer: '12,100', totalCost: '2,500.50' };

describe('the service form', () => {
  it('reads what was typed', () => {
    expect(readServiceForm({ ...filled, workshop: ' City Garage ' })).toEqual({
      entry: {
        reminderId: null,
        category: MaintenanceCategory.PeriodicService,
        date: TODAY,
        odometer: 12_100,
        totalCost: 2500.5,
        workshop: 'City Garage',
        notes: null,
        nextDueDate: null,
        nextDueOdometer: null,
        details: NO_DETAILS,
      },
    });
  });

  it('says what is missing', () => {
    expect(readServiceForm(emptyService(TODAY))).toEqual({
      errors: {
        odometer: 'Enter the odometer reading at the service',
        totalCost: 'Enter the total on the bill, or 0 if it was free',
      },
    });
    expect(readServiceForm({ ...filled, odometer: '0', nextDueOdometer: 'x' })).toEqual({
      errors: {
        odometer: 'Enter the odometer reading at the service',
        nextDueOdometer: 'Enter the next reading in kilometres',
      },
    });
    expect(readServiceForm({ ...filled, totalCost: '0' })).toHaveProperty('entry');
  });

  it('gives back an entry it was filled from, the bill and all', () => {
    const entry: ServiceEntry = {
      category: MaintenanceCategory.Coolant,
      date: TODAY,
      odometer: 9000,
      totalCost: 800,
      workshop: null,
      notes: 'Red kind',
      nextDueDate: '2028-12-24T00:00:00.000Z',
      nextDueOdometer: 49_000,
      reminderId: null,
      details: { isDraft: false, invoiceNumber: 'A/1', items: [] },
    };
    expect(readServiceForm(serviceFormFrom(entry), entry)).toEqual({ entry });
  });
});

describe('the words for a service', () => {
  it('offers the usual work, a chain only for a motorcycle, and the chosen one always', () => {
    const values = (...args: Parameters<typeof serviceOptions>) =>
      serviceOptions(...args).map(({ value }) => value);
    const { Coolant, ChainService, EngineOil } = MaintenanceCategory;
    expect(values(VehicleType.Car, Coolant, false)).toContain(Coolant);
    expect(values(VehicleType.SUV, EngineOil, false)).not.toContain(ChainService);
    expect(values(VehicleType.Motorcycle, EngineOil, false)).toContain(ChainService);
    expect(values(VehicleType.Car, EngineOil, true)).toHaveLength(
      Object.values(MaintenanceCategory).length,
    );
  });

  it('says when to come back', () => {
    const nextDueDate = '2027-12-24T00:00:00.000Z';
    expect(nextDueWords({ nextDueDate: null, nextDueOdometer: null })).toBeNull();
    expect(nextDueWords({ nextDueDate, nextDueOdometer: null })).toBe('24 Dec 2027');
    expect(nextDueWords({ nextDueDate, nextDueOdometer: 22_100 })).toBe(
      '24 Dec 2027 or 22,100 km, whichever comes first',
    );
  });
});
