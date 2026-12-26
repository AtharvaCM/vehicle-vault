// Preloaded into the local API: answers for Google's Gemini, so that no photo and
// no key leaves this machine. It sees a pump in every picture, or a PUC certificate
// when that is what it was asked for.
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

globalThis.fetch = async (input, init) => {
  const { hostname } = new URL(input instanceof Request ? input.url : input);
  if (hostname !== 'generativelanguage.googleapis.com') return realFetch(input, init);
  const seen = String(init?.body).includes('Pollution Under Control') ? puc : pump;
  return Response.json({
    candidates: [
      { content: { role: 'model', parts: [{ text: JSON.stringify(seen) }] }, finishReason: 'STOP' },
    ],
  });
};
