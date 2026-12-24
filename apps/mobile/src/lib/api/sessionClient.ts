import { type Session, sessionFrom } from '../auth/session';
import { ApiError, SessionExpiredError } from './errors';
import type { Download } from './download';
import { request, type RequestOptions } from './request';

type Hooks = {
  /** Stores the new tokens. Awaited before they are used: the old ones are spent. */
  onRefreshed: (session: Session) => Promise<void>;
  onExpired: () => void;
};

/**
 * Calls the API as one signed-in user, refreshing the access token when it runs
 * out. A refresh that cannot reach the server leaves the user signed in; only
 * the server saying no ends the session.
 */
export class SessionClient {
  private refreshing: Promise<void> | null = null;
  private closed = false;

  constructor(
    private readonly baseUrl: string,
    private session: Session,
    private readonly hooks: Hooks,
    private readonly downloadFile: Download,
  ) {}

  get userId() {
    return this.session.user.id;
  }

  call(path: string, options: Omit<RequestOptions, 'token'> = {}): Promise<unknown> {
    return this.authorized((token) => request(this.baseUrl, path, { ...options, token }));
  }

  /** Fetches a file to `toUri`. */
  download(path: string, toUri: string): Promise<void> {
    return this.authorized((token) => this.downloadFile(`${this.baseUrl}${path}`, toUri, token));
  }

  private async authorized<T>(work: (token: string) => Promise<T>): Promise<T> {
    const token = this.session.accessToken;
    try {
      return await this.send(work, token);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    // Someone else's refresh may already have finished while this call was out.
    if (token === this.session.accessToken) await this.refresh();
    try {
      return await this.send(work, this.session.accessToken);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) this.expire();
      throw error;
    }
  }

  /** Ends the session on the server and stops this client. Works offline too, on this side. */
  async signOut(): Promise<void> {
    const { refreshToken } = this.session;
    this.closed = true;
    await request(this.baseUrl, '/auth/logout', { method: 'POST', body: { refreshToken } }).catch(
      () => undefined,
    );
  }

  /** Answers nothing once signed out, so a late reply is not stored after the wipe. */
  private async send<T>(work: (token: string) => Promise<T>, token: string): Promise<T> {
    if (this.closed) throw new SessionExpiredError();
    const answer = await work(token);
    if (this.closed) throw new SessionExpiredError();
    return answer;
  }

  private refresh(): Promise<void> {
    this.refreshing ??= this.exchange().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async exchange() {
    let answer: unknown;
    try {
      answer = await request(this.baseUrl, '/auth/refresh', {
        method: 'POST',
        body: { refreshToken: this.session.refreshToken },
      });
    } catch (error) {
      if (error instanceof ApiError && !error.isTemporary) this.expire();
      throw error;
    }
    if (this.closed) throw new SessionExpiredError();
    this.session = sessionFrom(answer);
    await this.hooks.onRefreshed(this.session);
  }

  private expire(): never {
    if (!this.closed) {
      this.closed = true;
      this.hooks.onExpired();
    }
    throw new SessionExpiredError();
  }
}
