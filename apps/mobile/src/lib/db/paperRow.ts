import type {
  CreateVehicleDocumentInput,
  VehicleDocument,
  VehicleDocumentKind,
} from '@vehicle-vault/shared';

import type { LocalRecord, ServerRecord, SyncColumns, TableShape } from './syncedTable';

/** What only some kinds have. A field the kind lacks is simply not there. */
export type PaperDetails = {
  premiumAmount?: number | null;
  insuredValue?: number | null;
  type?: string | null;
  endOdometer?: number | null;
  amount?: number | null;
};

/** A vehicle document, in the app's words: a policy, a warranty, an RC, a PUC or road tax. */
export type PaperEntry = {
  kind: VehicleDocumentKind;
  provider: string | null;
  number: string | null;
  startDate: string | null;
  endDate: string | null;
  notes: string | null;
  details: PaperDetails;
};

export type ServerPaper = ServerRecord<PaperEntry>;
export type LocalPaper = LocalRecord<PaperEntry>;

export type LocalPaperFile = {
  id: string;
  paperId: string;
  name: string;
  mimeType: string;
  size: number;
  isUnsent: boolean;
  error: string | null;
  /** Where its contents are on this phone; null while they are only on the server. */
  uri: string | null;
};

export type PaperRow = SyncColumns & {
  kind: string;
  provider: string | null;
  number: string | null;
  start_date: string | null;
  end_date: string | null;
  notes: string | null;
  details: string;
};

/** The field each kind's number goes by in the API's input. */
const NUMBER_FIELDS = {
  insurance: 'policyNumber',
  warranty: 'warrantyNumber',
  registration: 'number',
  puc: 'number',
  road_tax: 'number',
} as const satisfies Record<VehicleDocumentKind, string>;

const iso = (date: Date | null) => date?.toISOString() ?? null;

/** A document as the API sends it. Details it does not know are left alone, never sent back. */
export function paperFromApi(document: VehicleDocument): ServerPaper {
  return {
    id: document.id,
    vehicleId: document.vehicleId,
    revision: document.revision ?? 0,
    kind: document.kind,
    provider: document.provider,
    number: document.number,
    startDate: iso(document.startDate),
    endDate: iso(document.endDate),
    notes: document.notes,
    details: document.details as PaperDetails,
  };
}

const DETAIL_FIELDS = {
  insurance: ['premiumAmount', 'insuredValue'],
  warranty: ['type', 'endOdometer'],
  registration: ['amount'],
  puc: ['amount'],
  road_tax: ['amount'],
} as const satisfies Record<VehicleDocumentKind, readonly (keyof PaperDetails)[]>;

/** The API's input for a paper, nulls and all, so what is cleared here is cleared there. */
export function paperBody(entry: PaperEntry) {
  return {
    kind: entry.kind,
    provider: entry.provider,
    [NUMBER_FIELDS[entry.kind]]: entry.number,
    startDate: entry.startDate,
    endDate: entry.endDate,
    notes: entry.notes,
    ...Object.fromEntries(
      DETAIL_FIELDS[entry.kind].map((field) => [
        field,
        entry.details[field as keyof PaperDetails] ?? null,
      ]),
    ),
  } as Record<string, unknown> & Pick<CreateVehicleDocumentInput, 'kind'>;
}

const sameText = (a: string | null | undefined, b: string | null | undefined) =>
  (a?.trim() || null) === (b?.trim() || null);
const sameDay = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);
const sameNumber = (a: number | null | undefined, b: number | null | undefined) =>
  a == null || b == null ? (a ?? null) === (b ?? null) : Math.abs(a - b) < 0.005;

export const paperShape: TableShape<PaperEntry, PaperRow> = {
  table: 'papers',
  columns: ['kind', 'provider', 'number', 'start_date', 'end_date', 'notes', 'details'],
  params: (entry) => [
    entry.kind,
    entry.provider,
    entry.number,
    entry.startDate,
    entry.endDate,
    entry.notes,
    JSON.stringify(entry.details),
  ],
  entryOf: (row) => ({
    kind: row.kind as VehicleDocumentKind,
    provider: row.provider,
    number: row.number,
    startDate: row.start_date,
    endDate: row.end_date,
    notes: row.notes,
    details: JSON.parse(row.details) as PaperDetails,
  }),
  isSame: (a, b) =>
    a.kind === b.kind &&
    sameText(a.provider, b.provider) &&
    sameText(a.number, b.number) &&
    sameText(a.notes, b.notes) &&
    sameDay(a.startDate, b.startDate) &&
    sameDay(a.endDate, b.endDate) &&
    sameText(a.details.type, b.details.type) &&
    sameNumber(a.details.amount, b.details.amount) &&
    sameNumber(a.details.premiumAmount, b.details.premiumAmount) &&
    sameNumber(a.details.insuredValue, b.details.insuredValue) &&
    sameNumber(a.details.endOdometer, b.details.endOdometer),
  // A photo that never got out may exist nowhere else.
  keepWhenLost: 'id IN (SELECT paper_id FROM paper_files WHERE dirty = 1 AND deleted = 0)',
};
