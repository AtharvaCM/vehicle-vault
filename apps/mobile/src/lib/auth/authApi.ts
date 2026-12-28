import type { LoginSchema, RegisterSchema } from '@vehicle-vault/shared';
import type { z } from 'zod';

import { request } from '../api/request';
import { apiBaseUrl } from '../env';
import { type Session, sessionFrom } from './session';

const post = async (path: string, body: unknown): Promise<Session> =>
  sessionFrom(await request(apiBaseUrl(), path, { method: 'POST', body }));

export const authApi = {
  login: (credentials: z.infer<typeof LoginSchema>) => post('/auth/login', credentials),
  register: (account: z.infer<typeof RegisterSchema>) => post('/auth/register', account),
  /** Has a link to choose a new password emailed. Says nothing of whether there is an account. */
  requestPasswordReset: async (email: string): Promise<void> => {
    await request(apiBaseUrl(), '/auth/password-reset/request', {
      method: 'POST',
      body: { email },
    });
  },
  google: (idToken: string) => post('/auth/oauth/google/native', { idToken }),
};
