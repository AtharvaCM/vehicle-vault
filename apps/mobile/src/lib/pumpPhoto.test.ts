import { doesNotAddUp, readingFrom } from './pumpPhoto';

const TODAY = '2026-12-24T00:00:00.000Z';
const read = (data: object) => readingFrom({ provider: 'gemini', data }, TODAY);

it('reads the amount, quantity, density and station', () => {
  expect(
    read({ totalCost: 2090, quantity: 20, price: 104.5, density: 748.2, location: 'HP' }),
  ).toEqual({ totalCost: '2090', quantity: '20', price: null, density: '748.2', location: 'HP' });
});

it('keeps a price that does not follow from the other two', () => {
  expect(read({ totalCost: 2090, quantity: 20, price: 99 })).toMatchObject({ price: '99' });
  expect(read({ totalCost: 2090, price: 104.5 })).toMatchObject({ price: '104.5' });
});

it('says so when there was no fill-up to read', () => {
  expect(read({})).toBeNull();
  expect(read({ density: 748 })).toBeNull();
});

it.each([
  ['2026-12-20', '2026-12-20T00:00:00.000Z'],
  ['2026-12-25', undefined],
  ['2015-01-01', undefined],
  ['20/12/26', undefined],
])('takes the date %s as %s', (date, expected) => {
  expect(read({ totalCost: 100, date })?.date).toBe(expected);
});

it('spots a misread number, but not rounding', () => {
  expect(doesNotAddUp({ totalCost: '2090', quantity: '30', price: '104.5' })).toBe(true);
  expect(doesNotAddUp({ totalCost: '2000', quantity: '19.14', price: '104.5' })).toBe(false);
  expect(doesNotAddUp({ totalCost: '2000', quantity: '19.14', price: null })).toBe(false);
});
