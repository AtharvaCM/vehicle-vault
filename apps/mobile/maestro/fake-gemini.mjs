// Preloaded into the local API: answers for Google's Gemini, so that no photo and
// no key leaves this machine. It sees a pump in every picture.
const realFetch = globalThis.fetch;
const pump = { totalCost: 2090, quantity: 20, price: 104.5, density: 748.2, confidence: 0.9 };

globalThis.fetch = async (input, init) => {
  const { hostname } = new URL(input instanceof Request ? input.url : input);
  if (hostname !== 'generativelanguage.googleapis.com') return realFetch(input, init);
  return Response.json({
    candidates: [
      { content: { role: 'model', parts: [{ text: JSON.stringify(pump) }] }, finishReason: 'STOP' },
    ],
  });
};
