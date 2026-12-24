import type { FileStore } from '../lib/db/fileStore';

/** The phone's paper folder, as a map from name to where each file came from. */
export class MemoryFiles implements FileStore {
  kept = new Map<string, string>();
  /** Set to make the next `keep` fail, as on a full phone. */
  isFull = false;

  keep = async (name: string, fromUri: string) => {
    if (this.isFull) throw new Error('No space left on device');
    this.kept.set(name, fromUri);
  };
  remove = async (name: string) => void this.kept.delete(name);
  names = async () => [...this.kept.keys()];
  uri = (name: string) => `file:///papers/${name}`;
  temporaryUri = (name: string) => `file:///cache/${name}`;
}
