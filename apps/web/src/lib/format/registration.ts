import { parseRegistration } from '@vehicle-vault/shared';

import { EMPTY } from './empty';

export { parseRegistration, spokenRegistration } from '@vehicle-vault/shared';
export type { RegistrationParts } from '@vehicle-vault/shared';

/** "MH 12 DM 0002", "22 BH 1234 AA": a registration as its plate prints it. "—" when there is none. */
export function registration(value: string | null | undefined) {
  const { groups } = parseRegistration(value);

  return groups.length ? groups.join(' ') : EMPTY;
}

/** The longest recognised plate, the temporary slip `T\d{4}[A-Z]{2}\d{4}[A-Z]{2}`: nothing typed past it is kept. */
const MAX_COMPACT_LENGTH = 13;

/**
 * Live formatting for the plate input: upper-cased as it is typed, and
 * grouped the moment the characters typed so far spell out a complete Indian
 * registration — "mh12dm0002" becomes "MH 12 DM 0002" the instant the last
 * digit lands. Before that it is shown plain, with no forced spacing, so a
 * plate still being typed (or something the format will never recognise)
 * never gets grouped wrong partway through.
 */
export function formatRegistrationInput(raw: string): string {
  const compact = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, MAX_COMPACT_LENGTH);
  const { kind, groups } = parseRegistration(compact);

  return kind === 'unknown' ? compact : groups.join(' ');
}
