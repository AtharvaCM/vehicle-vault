import { emptyPaper } from './paperForm';
import { paperReadingFrom, readingAdvice } from './paperReading';
import { withReading } from './withReading';

const answer = (data: object) => ({ provider: 'gemini', extractedAt: 'now', data });
const START = '2026-04-01T00:00:00.000Z';
const END = '2027-03-31T00:00:00.000Z';

describe('paperReadingFrom', () => {
  it('reads a policy into the fields of a policy', () => {
    const data = {
      provider: 'Acko',
      policyNumber: 'P-1',
      startDate: START,
      endDate: END,
      premiumAmount: 8200,
      insuredValue: 540000,
    };
    expect(paperReadingFrom('insurance', answer(data))).toEqual({
      provider: 'Acko',
      number: 'P-1',
      startDate: START,
      endDate: END,
      premiumAmount: '8200',
      insuredValue: '540000',
    });
  });

  it('reads the number of each other kind from where that kind has it', () => {
    expect(paperReadingFrom('puc', answer({ number: 'MH-7', amount: 100 }))).toEqual({
      number: 'MH-7',
      amount: '100',
    });
    expect(
      paperReadingFrom('warranty', answer({ warrantyNumber: 'W-1', endOdometer: 100000 })),
    ).toEqual({ number: 'W-1', endOdometer: '100000' });
  });

  it('keeps the day, whatever the hour', () => {
    const reading = paperReadingFrom('puc', answer({ endDate: '2027-03-31T18:30:00.000Z' }));
    expect(reading?.endDate).toBe(END);
  });

  it('says so when it was no such paper', () => {
    expect(paperReadingFrom('puc', answer({}))).toBeNull();
    expect(paperReadingFrom('puc', answer({ notes: 'A cat' }))).toBeNull();
  });
});

it('names the dates that were not found', () => {
  expect(readingAdvice({ startDate: START, endDate: END })).not.toContain('found');
  expect(readingAdvice({ startDate: START })).toContain('no end date was found');
  expect(readingAdvice({})).toContain('no start date or end date was found');
});

it('does not write over what was typed meanwhile', () => {
  const before = emptyPaper(START);
  const current = { ...before, number: 'typed' };
  expect(withReading(current, before, { number: 'read', provider: 'Acko' })).toMatchObject({
    number: 'typed',
    provider: 'Acko',
  });
});
