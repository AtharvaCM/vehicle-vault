import {
  BHARAT_REGISTRATION,
  STANDARD_REGISTRATION,
  TEMPORARY_REGISTRATION,
} from './schemas/vehicle.schema';

export type RegistrationParts = {
  /**
   * `standard`: state · district · series · number. `bh`: year · BH ·
   * number · series. `temporary`: T · month+year · state · number · series,
   * carried by a brand-new vehicle before its permanent plate.
   */
  kind: 'standard' | 'bh' | 'temporary' | 'unknown';
  /** The groups in the order the plate prints them. */
  groups: string[];
};

/**
 * An Indian registration split into the groups a plate prints, whatever
 * spacing or case it was typed in: "mh12dm0002" and "MH-12-DM-0002" both give
 * MH · 12 · DM · 0002. Anything that is not one of the recognisable plate
 * formats (standard, Bharat series, or the temporary slip) keeps what was
 * typed, upper-cased with its spaces tidied, as a single group.
 */
export function parseRegistration(value: string | null | undefined): RegistrationParts {
  const typed = (value ?? '').trim().toUpperCase();
  const compact = typed.replace(/[^A-Z0-9]/g, '');

  const bharat = BHARAT_REGISTRATION.exec(compact);
  if (bharat) return { kind: 'bh', groups: bharat.slice(1) };

  const standard = STANDARD_REGISTRATION.exec(compact);
  if (standard) return { kind: 'standard', groups: standard.slice(1).filter(Boolean) };

  const temporary = TEMPORARY_REGISTRATION.exec(compact);
  if (temporary) return { kind: 'temporary', groups: temporary.slice(1) };

  const tidied = typed.replace(/\s+/g, ' ');
  return { kind: 'unknown', groups: tidied ? [tidied] : [] };
}

/**
 * The registration as a screen reader should say it: each character on its
 * own, groups separated by a pause ("M H, 1 2, D M, 0 0 0 2"), the way a
 * plate is read out. Left as written, "MH" is read as a word and "0002" as
 * "two".
 */
export function spokenRegistration(value: string | null | undefined) {
  const { kind, groups } = parseRegistration(value);
  if (kind === 'unknown') return groups.join(' ');

  return groups.map((group) => group.split('').join(' ')).join(', ');
}
