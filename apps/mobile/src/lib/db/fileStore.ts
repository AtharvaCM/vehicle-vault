/** Where the files of papers are kept. An interface so tests need no phone. */
export interface FileStore {
  /** Takes over the file at `fromUri` under this name. */
  keep(name: string, fromUri: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** The names of all files kept. */
  names(): Promise<string[]>;
  uri(name: string): string;
  /** Somewhere to download to, before the file is known to be whole. */
  temporaryUri(name: string): string;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** The extension matters: other apps go by it when a file is opened in them. */
export const fileName = (id: string, mimeType: string) => `${id}.${EXTENSIONS[mimeType] ?? 'bin'}`;
