import { FuelType } from '@vehicle-vault/shared';

import { emptyForm, formFrom, type FuelFormValues, readFuelForm } from './fuelForm';

const date = '2026-12-24T00:00:00.000Z';
const filled: FuelFormValues = {
  ...emptyForm(date),
  totalCost: '2,090',
  quantity: '20.5',
  odometer: '12,500',
};

describe('readFuelForm', () => {
  it('works out the price, and leaves out what was left blank', () => {
    expect(readFuelForm(filled, FuelType.Petrol)).toEqual({
      entry: {
        date,
        density: null,
        totalCost: 2090,
        quantity: 20.5,
        odometer: 12_500,
        price: 101.95,
        isFullTank: true,
        location: null,
        paymentMethod: null,
        notes: null,
      },
    });
  });

  it('keeps a price that was typed', () => {
    expect(readFuelForm({ ...filled, price: '99' }, FuelType.Petrol)).toMatchObject({
      entry: { price: 99 },
    });
  });

  it('has no full tank for an electric', () => {
    expect(readFuelForm(filled, FuelType.Electric)).toMatchObject({ entry: { isFullTank: null } });
  });

  it('asks for the three fields, not for the price they give', () => {
    expect(readFuelForm(emptyForm(date), FuelType.Petrol)).toEqual({
      errors: {
        totalCost: 'Enter the amount you paid',
        quantity: 'Enter the quantity',
        odometer: 'Enter the odometer reading',
      },
    });
  });

  it.each([
    ['totalCost', '0', 'Amount paid must be more than 0'],
    ['quantity', 'abc', 'Enter the quantity'],
    ['odometer', '12.5', 'Enter the reading in whole kilometres'],
    ['odometer', '-5', 'Enter the odometer reading'],
  ])('refuses %s of %s', (field, value, message) => {
    expect(readFuelForm({ ...filled, [field]: value }, FuelType.Petrol)).toMatchObject({
      errors: { [field]: message },
    });
  });

  it('takes a density in kg/m³, and refuses one that is not', () => {
    expect(readFuelForm({ ...filled, density: '748.2' }, FuelType.Petrol)).toMatchObject({
      entry: { density: 748.2 },
    });
    expect(readFuelForm({ ...filled, density: '7482' }, FuelType.Petrol)).toMatchObject({
      errors: { density: expect.stringContaining('kg/m³') },
    });
  });
});

it('gives back the same entry when opened and saved untouched', () => {
  for (const price of [null, '99.99']) {
    const read = readFuelForm({ ...filled, price, notes: 'Highway' }, FuelType.Petrol);
    if (!('entry' in read)) throw new Error('expected an entry');
    expect(readFuelForm(formFrom(read.entry), FuelType.Petrol)).toEqual(read);
  }
});
