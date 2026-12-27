// Preloaded into the local API: answers for Google's Gemini, so that no photo and
// no key leaves this machine. It sees a pump in every picture, or a PUC certificate
// or a workshop's bill when that is what it was asked for.
const realFetch = globalThis.fetch;
const puc = {
  provider: 'Shree Auto PUC Centre',
  number: 'MH01203',
  startDate: '2029-01-10',
  endDate: '2030-01-09',
  amount: 100,
  confidence: 0.9,
};
const pump = { totalCost: 2090, quantity: 20, price: 104.5, density: 748.2, confidence: 0.9 };

const bill = {
  workshopName: 'Shree Motors',
  invoiceNumber: 'SM/118',
  serviceDate: '2026-05-20',
  odometer: 9300,
  totalCost: 1450,
  confidence: 0.9,
  lineItems: [
    { kind: 'part', name: 'Brake pads', normalizedCategory: 'brake_pads', lineTotal: 1100 },
    { kind: 'labor', name: 'Fitting', lineTotal: 350 },
  ],
};

globalThis.fetch = async (input, init) => {
  const { hostname } = new URL(input instanceof Request ? input.url : input);
  if (hostname !== 'generativelanguage.googleapis.com') return realFetch(input, init);
  const asked = String(init?.body);
  const seen = asked.includes('Pollution Under Control')
    ? puc
    : asked.includes('workshop job card')
      ? bill
      : pump;
  return Response.json({
    candidates: [
      { content: { role: 'model', parts: [{ text: JSON.stringify(seen) }] }, finishReason: 'STOP' },
    ],
  });
};
