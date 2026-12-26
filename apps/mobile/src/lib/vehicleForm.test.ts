import {
  FuelType,
  INVALID_REGISTRATION_MESSAGE,
  type Vehicle,
  VehicleCreateRequestSchema,
  VehicleType,
  VehicleUpdateSchema,
} from '@vehicle-vault/shared';

import { newId } from './id';
import {
  emptyVehicle,
  readOdometer,
  readVehicleForm,
  vehicleChanges,
  vehicleValues,
} from './vehicleForm';

jest.mock('./id', () => ({ newId: () => '33333333-3333-4333-8333-333333333333' }));

const now = new Date('2026-12-25T00:00:00.000Z');
const filled = {
  ...emptyVehicle,
  registrationNumber: 'mh 12 ab 1234',
  make: ' Hyundai ',
  model: 'Creta',
  year: '2022',
  odometer: '12,000',
};

describe('readVehicleForm', () => {
  it('reads what the API takes', () => {
    const read = readVehicleForm(filled, now);
    if ('errors' in read) throw new Error(JSON.stringify(read.errors));
    expect(read.vehicle).toMatchObject({
      registrationNumber: 'MH12AB1234',
      make: 'Hyundai',
      year: 2022,
      odometer: 12_000,
      nickname: undefined,
    });
    expect(VehicleCreateRequestSchema.safeParse({ id: newId(), ...read.vehicle }).success).toBe(
      true,
    );
  });

  it('says what is missing', () => {
    expect(readVehicleForm(emptyVehicle, now)).toEqual({
      errors: {
        registrationNumber: INVALID_REGISTRATION_MESSAGE,
        make: 'Enter the make',
        model: 'Enter the model',
        year: 'Enter the year it was made',
        odometer: 'Enter the odometer reading',
      },
    });
  });

  it('takes next year’s model, but no later', () => {
    expect(readVehicleForm({ ...filled, year: '2027' }, now)).toHaveProperty('vehicle');
    expect(readVehicleForm({ ...filled, year: '2028' }, now)).toEqual({
      errors: { year: 'Check the year' },
    });
  });
});

describe('readOdometer', () => {
  it('takes the same reading or a higher one', () => {
    expect(readOdometer('12,000', 12_000)).toEqual({ reading: 12_000 });
    expect(readOdometer('12500', 12_000)).toEqual({ reading: 12_500 });
  });

  it('refuses a lower one, a part of a kilometre and none', () => {
    expect(readOdometer('11999', 12_000)).toEqual({
      error: expect.stringContaining('It already reads 12,000 km'),
    });
    expect(readOdometer('12000.5', 12_000)).toHaveProperty('error');
    expect(readOdometer('', 12_000)).toEqual({ error: 'Enter the odometer reading' });
  });
});

describe('vehicleChanges', () => {
  const vehicle: Vehicle = {
    id: 'v',
    registrationNumber: 'MH12AB1234',
    make: 'Hyundai',
    model: 'Creta',
    variant: 'SX',
    year: 2022,
    vehicleType: VehicleType.Car,
    fuelType: FuelType.Petrol,
    nickname: 'Blue',
    odometer: 12_000,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const edit = (changes: Partial<ReturnType<typeof vehicleValues>>) => {
    const read = readVehicleForm({ ...vehicleValues(vehicle), ...changes }, now);
    if ('errors' in read) throw new Error(JSON.stringify(read.errors));
    return vehicleChanges(vehicle, read.vehicle);
  };

  it('has nothing to send for a form left as it was', () => expect(edit({})).toEqual({}));

  it('names only what changed, and clears a nickname with null', () => {
    expect(edit({ year: '2023' })).toEqual({ year: 2023 });
    expect(edit({ nickname: ' ' })).toEqual({ nickname: null });
  });

  it('drops the trim with the model it was of, as the API takes it', () => {
    const changes = edit({ model: 'Venue' });
    expect(changes).toEqual({ model: 'Venue', variant: null });
    expect(VehicleUpdateSchema.safeParse(changes).success).toBe(true);
  });
});
