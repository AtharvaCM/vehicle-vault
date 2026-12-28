// One account with two vehicles, one of which has been filled up before, and has a
// policy with its PDF, a reminder that repeats and a service. The other has a reminder,
// and is shared with Priya, who can view it. Meera has a car of their own, to be deleted.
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
const ather = await post(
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

await post(
  `/vehicles/${creta.id}/reminders`,
  { title: 'Engine oil change', type: 'service', dueOdometer: 12_500, repeatEveryKm: 10_000 },
  accessToken,
);

await post(
  `/vehicles/${ather.id}/reminders`,
  { title: 'Belt check', type: 'service', dueOdometer: 3_500, repeatEveryKm: 5_000 },
  accessToken,
);

await post(
  `/vehicles/${creta.id}/maintenance-records`,
  {
    category: 'periodic_service',
    serviceDate: '2026-06-10T00:00:00.000Z',
    odometer: 9_800,
    totalCost: 6450,
    workshopName: 'Hyundai Motor Plaza',
    invoiceNumber: 'HMP/2291',
    lineItems: [
      { kind: 'fluid', name: 'Engine oil', quantity: 3.5, unit: 'L', lineTotal: 2100 },
      { kind: 'labor', name: 'Labour', lineTotal: 1800 },
    ],
  },
  accessToken,
);

await post(
  `/vehicles/${creta.id}/maintenance-records`,
  {
    category: 'wheel_alignment',
    serviceDate: '2026-05-02T00:00:00.000Z',
    odometer: 9_100,
    totalCost: 900,
    status: 'draft',
    source: 'ocr',
  },
  accessToken,
);

const policy = await post(
  `/vehicles/${creta.id}/documents`,
  {
    kind: 'insurance',
    provider: 'HDFC ERGO',
    policyNumber: '2314/5678/9012',
    startDate: '2026-04-01',
    endDate: '2030-03-31',
  },
  accessToken,
);
const { accessToken: priyaToken } = await post('/auth/register', {
  name: 'Priya',
  email: 'priya@example.test',
  password,
});
const { acceptUrl } = await post(
  `/vehicles/${ather.id}/invites`,
  { email: 'priya@example.test', role: 'viewer' },
  accessToken,
);
await post('/vehicle-invites/accept', { token: acceptUrl.split('/').at(-1) }, priyaToken);

const { accessToken: meeraToken } = await post('/auth/register', {
  name: 'Meera',
  email: 'meera@example.test',
  password,
});
await post(
  '/vehicles',
  {
    registrationNumber: 'KA05MN4321',
    make: 'Tata',
    model: 'Nexon',
    year: 2023,
    vehicleType: 'suv',
    fuelType: 'petrol',
    odometer: 8_000,
  },
  meeraToken,
);

const form = new FormData();
form.append('files', new Blob([onePagePdf()], { type: 'application/pdf' }), 'policy.pdf');
const upload = await fetch(`${API_URL}/vehicle-documents/insurance/${policy.id}/attachments`, {
  method: 'POST',
  headers: { authorization: `Bearer ${accessToken}` },
  body: form,
});
if (!upload.ok) throw new Error(`Upload: ${await upload.text()}`);

/** A small PDF that says what it is, with the offsets a strict reader checks. */
function onePagePdf() {
  const text = 'BT /F1 24 Tf 72 720 Td (Policy 2314/5678/9012) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return `${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}
