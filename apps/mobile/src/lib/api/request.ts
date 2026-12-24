import { ApiError, OfflineError } from './errors';

const TIMEOUT_MS = 20_000;
/** A photo of a few megabytes, on a weak signal. */
const UPLOAD_TIMEOUT_MS = 120_000;

export type UploadFile = { uri: string; name: string; type: string };

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Sent as a multipart form, with `fields`, in place of `body`. */
  file?: UploadFile;
  fields?: Record<string, string>;
  token?: string;
  /** The revision the change was made against. */
  ifMatch?: number;
};

type Envelope = { data?: unknown; error?: { message?: unknown } };

/** One call to the API: the envelope's `data`, or an `OfflineError` or `ApiError`. */
export async function request(
  baseUrl: string,
  path: string,
  { method = 'GET', body, file, fields = {}, token, ifMatch }: RequestOptions = {},
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), file ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);

  let status: number;
  let text: string;
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(ifMatch === undefined ? {} : { 'If-Match': `"${ifMatch}"` }),
      },
      body: file ? formOf(file, fields) : body === undefined ? undefined : JSON.stringify(body),
    });
    status = response.status;
    text = await response.text();
  } catch {
    throw new OfflineError();
  } finally {
    clearTimeout(timer);
  }

  let envelope: Envelope;
  try {
    envelope = text ? (JSON.parse(text) as Envelope) : {};
  } catch {
    // A hotel's sign-in page, or a proxy's error page: not our API talking.
    throw new OfflineError();
  }

  if (status >= 200 && status < 300) return envelope.data;
  const message = envelope.error?.message;
  throw new ApiError(status, typeof message === 'string' ? message : 'The server refused that.');
}

function formOf(file: UploadFile, fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  // React Native reads the file from its URI; the web's types know only blobs.
  form.append('files', file as unknown as Blob);
  return form;
}
