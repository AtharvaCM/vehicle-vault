/** No answer: no signal, or the server took too long. Whether it acted is unknown. */
export class OfflineError extends Error {
  readonly name = 'OfflineError';
  constructor() {
    super('No connection. Check your signal and try again.');
  }
}

/** The server answered, and said no. */
export class ApiError extends Error {
  readonly name = 'ApiError';
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }

  /** Worth sending again unchanged, later. */
  get isTemporary() {
    return this.status >= 500 || this.status === 429 || this.status === 408;
  }
}

/** The session is over and cannot be refreshed; the user has to sign in again. */
export class SessionExpiredError extends Error {
  readonly name = 'SessionExpiredError';
  constructor() {
    super('Your session has ended. Sign in again.');
  }
}

export function messageOf(error: unknown): string {
  const isOurs =
    error instanceof OfflineError ||
    error instanceof ApiError ||
    error instanceof SessionExpiredError;
  return isOurs ? error.message : 'Something went wrong. Try again.';
}
