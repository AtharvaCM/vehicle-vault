// One account with two vehicles, one of which has been filled up before.
const { API_URL, SEED_EMAIL: email, SEED_PASSWORD: password } = process.env;

async function post(path, body, token) {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(`${path}: ${JSON.stringify(answer)}`);
  return answer.data;
}

const { accessToken } = await post('/auth/register', { name: 'Asha', email, password });

const creta = await post(
  '/vehicles',
  {
    registrationNumber: 'MH12DM0002',
    make: 'Hyundai',
    model: 'Creta',
    year: 2022,
    vehicleType: 'car',
    fuelType: 'petrol',
    odometer: 12_000,
  },
  accessToken,
);
await post(
  '/vehicles',
  {
    registrationNumber: 'KA01EV2024',
    make: 'Ather',
    model: '450X',
    nickname: 'Office scooter',
    year: 2024,
    vehicleType: 'motorcycle',
    fuelType: 'electric',
    odometer: 3_400,
  },
  accessToken,
);
await post(
  `/fuel-logs/vehicle/${creta.id}`,
  { date: '2026-12-01T00:00:00.000Z', odometer: 12_100, quantity: 30, price: 104, totalCost: 3120 },
  accessToken,
);
