import { describe, expect, it } from 'vitest';

import { FuelReceiptExtractionSpec } from './fuel-receipt.extraction';

describe('FuelReceiptExtractionSpec.normalize', () => {
  const spec = new FuelReceiptExtractionSpec();

  it('passes through valid fields', () => {
    expect(
      spec.normalize({
        date: '2026-01-15',
        quantity: 32.5,
        price: 102.5,
        totalCost: 3331.25,
        density: 748.2,
        location: 'HP Petrol Pump',
      }),
    ).toEqual({
      date: '2026-01-15',
      quantity: 32.5,
      price: 102.5,
      totalCost: 3331.25,
      density: 748.2,
      location: 'HP Petrol Pump',
    });
  });

  it('drops negative numbers, NaN, zeros and blank strings', () => {
    expect(
      spec.normalize({
        date: '   ',
        quantity: -5,
        price: Number.NaN,
        totalCost: 0,
        location: '',
      }),
    ).toEqual({
      date: undefined,
      quantity: undefined,
      price: undefined,
      totalCost: undefined,
      location: undefined,
    });
  });

  it.each([
    [
      { quantity: 20, price: 104.5 },
      { quantity: 20, price: 104.5, totalCost: 2090 },
    ],
    [
      { totalCost: 2090, price: 104.5 },
      { quantity: 20, price: 104.5, totalCost: 2090 },
    ],
    [
      { totalCost: 2090, quantity: 20 },
      { quantity: 20, price: 104.5, totalCost: 2090 },
    ],
  ])('works out the one of the three that could not be read: %o', (read, sale) => {
    expect(spec.normalize(read)).toMatchObject(sale);
  });

  it('leaves three that do not agree as they were read', () => {
    const read = { totalCost: 2090, quantity: 30, price: 104.5 };
    expect(spec.normalize(read)).toMatchObject(read);
  });

  it.each([
    [0.7482, 748.2],
    [748.2, 748.2],
    [104.5, undefined],
  ])('takes a density of %s as %s kg/m³', (read, density) => {
    expect(spec.normalize({ density: read }).density).toBe(density);
  });

  it('handles null and missing input', () => {
    expect(spec.normalize(null)).toEqual({
      date: undefined,
      quantity: undefined,
      price: undefined,
      totalCost: undefined,
      location: undefined,
    });
  });
});
