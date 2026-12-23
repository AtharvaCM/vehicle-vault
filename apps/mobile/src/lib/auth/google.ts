import { GoogleSignin } from '@react-native-google-signin/google-signin';

import { googleWebClientId } from '../env';

export const isGoogleAvailable = googleWebClientId !== undefined;

if (googleWebClientId) GoogleSignin.configure({ webClientId: googleWebClientId });

/** Android's own account picker: a Google id token for the API to check, or null if closed. */
export async function pickGoogleAccount(): Promise<string | null> {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const answer = await GoogleSignin.signIn();
  if (answer.type !== 'success') return null;
  if (!answer.data.idToken) throw new Error('Google returned no id token.');
  return answer.data.idToken;
}

/** So that the next sign-in asks which account, instead of reusing this one. */
export async function forgetGoogleAccount() {
  if (isGoogleAvailable) await GoogleSignin.signOut().catch(() => undefined);
}
