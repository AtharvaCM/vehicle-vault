import { AuthResponseSchema, AuthUserSchema } from '@vehicle-vault/shared';
import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

const KEY = 'vehicle-vault.session';
const ENDED = 'vehicle-vault.ended';

const SessionSchema = z.object({
  user: AuthUserSchema,
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});
export type Session = z.infer<typeof SessionSchema>;

/** The answer to a sign-in or a refresh, as the session it starts. */
export function sessionFrom(response: unknown): Session {
  const { user, accessToken, refreshToken } = AuthResponseSchema.parse(response);
  return { user, accessToken, refreshToken };
}

/** The signed-in session, in Android's encrypted storage. */
export const sessionStore = {
  async load(): Promise<Session | null> {
    const stored = await SecureStore.getItemAsync(KEY);
    if (!stored) return null;
    try {
      return SessionSchema.parse(JSON.parse(stored));
    } catch {
      return null;
    }
  },
  save: (session: Session) => SecureStore.setItemAsync(KEY, JSON.stringify(session)),
  /** With why, if it was not the user's doing: it can end while nobody is looking. */
  async clear(endedMessage: string | null) {
    await SecureStore.deleteItemAsync(KEY);
    if (endedMessage) await SecureStore.setItemAsync(ENDED, endedMessage);
    else await SecureStore.deleteItemAsync(ENDED);
  },
  endedMessage: () => SecureStore.getItemAsync(ENDED),
};
