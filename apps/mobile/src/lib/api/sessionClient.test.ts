import type { Session } from '../auth/session';
import { ApiError, OfflineError, SessionExpiredError } from './errors';
import type { Download } from './download';
import { SessionClient } from './sessionClient';

const user = {
  id: 'user-1',
  name: 'Asha',
  email: 'asha@example.test',
  role: 'user',
  emailVerified: true,
  allowedCatalogSources: [],
  emailVerificationDueAt: null,
};
const session = (n: number) =>
  ({ user, accessToken: `access-${n}`, refreshToken: `refresh-${n}` }) as unknown as Session;

type Reply = { status: number; body: unknown } | 'offline';

describe('SessionClient', () => {
  const onRefreshed = jest.fn(async () => undefined);
  const onExpired = jest.fn();
  const refreshes: string[] = [];
  let validToken: string;
  let refresh: () => Reply;
  let client: SessionClient;
  const downloads: string[] = [];
  const download: Download = async (url, _toUri, token) => {
    downloads.push(`${url} ${token}`);
    if (token !== validToken) throw new ApiError(401, 'Unauthorized');
  };

  beforeEach(() => {
    onRefreshed.mockClear();
    onExpired.mockClear();
    refreshes.length = 0;
    validToken = 'access-2';
    refresh = () => ({ status: 200, body: { data: session(2) } });
    downloads.length = 0;
    client = new SessionClient('http://api.test', session(1), { onRefreshed, onExpired }, download);
    global.fetch = jest.fn(async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      let reply: Reply;
      if (url.endsWith('/auth/refresh')) {
        refreshes.push((JSON.parse(init.body as string) as { refreshToken: string }).refreshToken);
        reply = refresh();
      } else {
        reply =
          headers.Authorization === `Bearer ${validToken}`
            ? { status: 200, body: { data: 'yes' } }
            : { status: 401, body: { error: { message: 'Unauthorized' } } };
      }
      if (reply === 'offline') throw new TypeError('Network request failed');
      const { status, body } = reply;
      return { status, text: async () => JSON.stringify(body) };
    }) as unknown as typeof fetch;
  });

  it('refreshes once for calls that run out together, and stores the new tokens', async () => {
    await expect(Promise.all([client.call('/a'), client.call('/b')])).resolves.toEqual([
      'yes',
      'yes',
    ]);
    expect(refreshes).toEqual(['refresh-1']);
    expect(onRefreshed).toHaveBeenCalledWith(session(2));
  });

  it('stays signed in when the refresh cannot reach the server', async () => {
    refresh = () => 'offline';
    await expect(client.call('/a')).rejects.toBeInstanceOf(OfflineError);
    expect(onExpired).not.toHaveBeenCalled();
    refresh = () => ({ status: 503, body: {} });
    await expect(client.call('/a')).rejects.toBeInstanceOf(ApiError);
    expect(onExpired).not.toHaveBeenCalled();
    refresh = () => ({ status: 200, body: { data: session(2) } });
    await expect(client.call('/a')).resolves.toBe('yes');
  });

  it('ends the session, once, when the server refuses the refresh', async () => {
    refresh = () => ({ status: 401, body: { error: { message: 'Expired' } } });
    const calls = await Promise.allSettled([client.call('/a'), client.call('/b')]);
    for (const call of calls) {
      expect(call).toMatchObject({ reason: expect.any(SessionExpiredError) });
    }
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('drops an answer that arrives after signing out', async () => {
    validToken = 'access-1';
    const late = client.call('/a');
    const ended = client.signOut();
    await expect(late).rejects.toBeInstanceOf(SessionExpiredError);
    await ended;
  });

  it('treats a page that is not our API as no connection', async () => {
    global.fetch = jest.fn(async () => ({
      status: 200,
      text: async () => '<html>Hotel Wi-Fi</html>',
    })) as unknown as typeof fetch;
    await expect(client.call('/a')).rejects.toBeInstanceOf(OfflineError);
  });

  it('refreshes for a download as for any call', async () => {
    await client.download('/attachments/1/file', 'file:///cache/1.pdf');
    expect(downloads).toEqual([
      'http://api.test/attachments/1/file access-1',
      'http://api.test/attachments/1/file access-2',
    ]);
  });
});
