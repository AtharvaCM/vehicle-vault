import { emptyPaper, paperFormFrom, readPaperForm } from './paperForm';
import { named } from './pickFiles';

const TODAY = '2026-12-24T00:00:00.000Z';
const LATER = '2027-12-23T00:00:00.000Z';
const form = { ...emptyPaper(TODAY), endDate: LATER };

describe('readPaperForm', () => {
  it('reads a policy, and gives the same form back', () => {
    const values = { ...form, number: ' P-1 ', insuredValue: '4,50,000' };
    const read = readPaperForm('insurance', values);
    expect(read).toEqual({
      entry: {
        kind: 'insurance',
        provider: null,
        number: 'P-1',
        startDate: TODAY,
        endDate: LATER,
        notes: null,
        details: { premiumAmount: null, insuredValue: 450_000 },
      },
    });
    if ('entry' in read) {
      expect(paperFormFrom(read.entry)).toEqual({
        ...values,
        number: 'P-1',
        insuredValue: '450000',
      });
    }
  });

  it('asks for what each kind needs', () => {
    expect(readPaperForm('insurance', { ...form, endDate: null })).toEqual({
      errors: { endDate: 'Add the end date' },
    });
    expect(readPaperForm('warranty', { ...form, startDate: null })).toEqual({
      errors: { startDate: 'Add the start date', provider: 'Enter who gives the warranty' },
    });
    expect(readPaperForm('road_tax', { ...form, startDate: null, endDate: null })).toEqual({
      errors: { endDate: 'Add an expiry date, or the date it was issued' },
    });
  });

  it('refuses here what the API would refuse later', () => {
    expect(
      readPaperForm('puc', { ...form, number: 'x'.repeat(81), amount: 'ten', endDate: TODAY }),
    ).toEqual({
      errors: {
        number: 'Keep the number under 80 characters',
        amount: 'Enter an amount in numbers',
      },
    });
    expect(readPaperForm('puc', { ...form, startDate: LATER, endDate: TODAY })).toEqual({
      errors: { endDate: 'The end date is before the start date' },
    });
  });
});

it('names a file by what it is, within the API’s length', () => {
  expect(named('IMG_0042.HEIC', 'jpg')).toBe('IMG_0042.jpg');
  expect(named('.pdf', 'pdf')).toBe('file.pdf');
  expect(named('a'.repeat(300), 'pdf')).toHaveLength(180);
});
