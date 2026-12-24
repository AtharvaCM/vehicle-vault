import { request } from './request';

// React Native's own, which is what the phone sends; Jest would give Node's.
const NativeFormData = jest.requireActual<{ default: typeof FormData }>(
  'react-native/Libraries/Network/FormData',
).default;

it('uploads a file under the name it has, spaces and all', async () => {
  const original = global.FormData;
  global.FormData = NativeFormData;
  const fetch = jest.fn(async (_url: string, _init: RequestInit) => ({
    status: 201,
    text: async () => '{"data":[]}',
  }));
  global.fetch = fetch as unknown as typeof global.fetch;
  try {
    await request('http://api.test', '/files', {
      method: 'POST',
      file: { uri: 'file:///a.pdf', name: "पॉलिसी (Asha's).pdf", type: 'application/pdf' },
      fields: { ids: 'id-1' },
    });
  } finally {
    global.FormData = original;
  }

  const init = fetch.mock.calls[0]![1];
  const parts = (init.body as unknown as { getParts: () => object[] }).getParts();
  expect(parts).toMatchObject([
    { fieldName: 'ids', string: 'id-1' },
    {
      uri: 'file:///a.pdf',
      headers: {
        'content-type': 'application/pdf',
        'content-disposition':
          'form-data; name="files"; filename*=UTF-8\'\'' +
          '%E0%A4%AA%E0%A5%89%E0%A4%B2%E0%A4%BF%E0%A4%B8%E0%A5%80%20%28Asha%27s%29.pdf',
      },
    },
  ]);
  // The boundary is the network layer's to write.
  expect(init.headers).not.toHaveProperty('Content-Type');
});
