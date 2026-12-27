import { MaintenanceCategory, MaintenanceLineItemKind } from '@vehicle-vault/shared';

import { billAdvice, billReadingFrom, detailsFrom, linesOff } from './billReading';

const TODAY = '2026-12-27T00:00:00.000Z';
const read = (data: object) =>
  billReadingFrom({ provider: 'gemini', extractedAt: 'now', data }, TODAY);
const oil = { kind: 'fluid', name: 'Oil', normalizedCategory: 'engine_oil', lineTotal: 2100 };
const labour = { kind: 'labor', name: 'Labour', lineTotal: 400 };

describe('billReadingFrom', () => {
  it('reads a bill into the form, with its number and lines beside it', () => {
    const reading = read({
      vendorName: 'City Garage',
      invoiceNumber: 'CG/7',
      serviceDate: '2026-12-20T18:30:00.000Z',
      odometer: 12_400,
      totalCost: 2500,
      nextDueDate: '2027-12-20T00:00:00.000Z',
      nextDueOdometer: 22_400,
      lineItems: [labour, oil],
    });
    expect(reading?.fields).toEqual({
      category: MaintenanceCategory.EngineOil,
      date: '2026-12-20T00:00:00.000Z',
      odometer: '12400',
      totalCost: '2500',
      workshop: 'City Garage',
      nextDueDate: '2027-12-20T00:00:00.000Z',
      nextDueOdometer: '22400',
    });
    expect(reading?.bill).toMatchObject({
      invoiceNumber: 'CG/7',
      lines: [
        { name: 'Labour', position: 0 },
        { name: 'Oil', position: 1 },
      ],
    });
  });

  it('leaves out dates that cannot be right', () => {
    const { fields } = read({
      odometer: 12_400,
      serviceDate: '2062-12-20T00:00:00.000Z',
      nextDueDate: '2026-12-20T00:00:00.000Z',
      nextDueOdometer: 12_400,
    })!;
    expect(fields).toEqual({ odometer: '12400' });
  });

  it('adds the lines up when no total is printed, and drops a line it does not know', () => {
    const reading = read({ lineItems: [oil, labour, { kind: 'mystery', name: 'What' }] });
    expect(reading?.fields.totalCost).toBe('2500');
    expect(reading?.bill.lines).toHaveLength(2);
  });

  it('says so when it was no bill', () => {
    expect(read({})).toBeNull();
    expect(read({ notes: 'A cat' })).toBeNull();
  });
});

describe('the lines of a bill', () => {
  const lines = [
    { kind: MaintenanceLineItemKind.Part, name: 'Filter', quantity: 2, unitPrice: 150 },
    { kind: MaintenanceLineItemKind.Discount, name: 'Offer', lineTotal: 50 },
  ];

  it('are kept only if they come to the total', () => {
    expect(linesOff(lines, 250)).toBeNull();
    expect(linesOff(lines, 300)).toBe(250);
    expect(linesOff([], 300)).toBeNull();
    const bill = { invoiceNumber: 'A/1', lines };
    expect(detailsFrom(bill, 250).items).toHaveLength(2);
    expect(detailsFrom(bill, 300)).toMatchObject({
      invoiceNumber: 'A/1',
      items: [],
      readLines: [],
    });
  });
});

it('names what was not found', () => {
  expect(billAdvice({ date: TODAY, odometer: '1', totalCost: '1' })).not.toContain('found');
  expect(billAdvice({ date: TODAY, totalCost: '1' })).toContain('no odometer reading was found');
});
