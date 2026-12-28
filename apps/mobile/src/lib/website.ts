import { Linking } from 'react-native';

import { reportError } from './sentry';

const WEBSITE = 'https://vehicle-vault-eight.vercel.app';

/** Opens a page of the website in the browser. */
export function openWebsite(page: 'privacy' | 'terms') {
  Linking.openURL(`${WEBSITE}/${page}`).catch((error: unknown) => reportError('website', error));
}
