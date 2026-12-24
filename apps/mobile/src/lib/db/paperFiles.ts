import type { VehicleDocumentKind } from '@vehicle-vault/shared';

import { splitPapers } from '../papers';
import type { SqlDatabase } from './database';
import { fileName, type FileStore } from './fileStore';
import type { LocalPaperFile } from './paperRow';
import type { Lock } from './syncedTable';

export type NewFile = { id: string; name: string; mimeType: string; size: number; uri: string };
export type ServerFile = Omit<NewFile, 'uri'> & { paperId: string };
export type PendingFile = LocalPaperFile & { kind: VehicleDocumentKind; isDeleted: boolean };

type FileRow = {
  id: string;
  paper_id: string;
  name: string;
  mime_type: string;
  size: number;
  dirty: number;
  deleted: number;
  sent: number;
  error: string | null;
  saved: number;
};

/**
 * The photos and PDFs of papers: a row each, and the contents in the file
 * store. Simpler than a `SyncedTable`, because a file is never edited.
 */
export class PaperFiles {
  constructor(
    private readonly db: SqlDatabase,
    private readonly lock: Lock,
    private readonly transaction: (work: () => Promise<void>) => Promise<void>,
    private readonly files: FileStore,
  ) {}

  // --- What screens use -------------------------------------------------------

  async list(paperId: string): Promise<LocalPaperFile[]> {
    const rows = await this.db.getAllAsync<FileRow>(
      'SELECT * FROM paper_files WHERE paper_id = ? AND deleted = 0 ORDER BY rowid',
      [paperId],
    );
    return rows.map((row) => this.toLocal(row));
  }

  /** Moves the file in. If either half fails, neither is kept and the original stays. */
  add(paperId: string, file: NewFile): Promise<void> {
    return this.transaction(async () => {
      await this.db.runAsync(
        `INSERT INTO paper_files (id, paper_id, name, mime_type, size, dirty, saved)
         VALUES (?, ?, ?, ?, ?, 1, 1)`,
        [file.id, paperId, file.name, file.mimeType, file.size],
      );
      await this.files.keep(fileName(file.id, file.mimeType), file.uri);
    });
  }

  delete(id: string): Promise<void> {
    return this.lock(async () => {
      const row = await this.db.getFirstAsync<FileRow & { access_lost: number | null }>(
        `SELECT f.*, v.access_lost FROM paper_files f
         LEFT JOIN papers p ON p.id = f.paper_id
         LEFT JOIN vehicles v ON v.id = p.vehicle_id
         WHERE f.id = ?`,
        [id],
      );
      if (!row) return;
      // One whose upload got no answer may be on the server: that is asked to delete it too.
      const serverHasNone = row.dirty === 1 && (row.sent === 0 || row.error !== null);
      if (serverHasNone || row.access_lost === 1) {
        await this.remove(id);
      } else {
        await this.db.runAsync(
          'UPDATE paper_files SET deleted = 1, dirty = 1, error = NULL WHERE id = ?',
          [id],
        );
      }
    });
  }

  // --- What the sync engine uses ----------------------------------------------

  /** Files to upload or delete, for papers the server has. */
  async pending(): Promise<PendingFile[]> {
    const rows = await this.db.getAllAsync<FileRow & { kind: VehicleDocumentKind }>(
      `SELECT f.*, p.kind FROM paper_files f
       JOIN papers p ON p.id = f.paper_id JOIN vehicles v ON v.id = p.vehicle_id
       WHERE f.dirty = 1 AND f.error IS NULL
         AND p.revision IS NOT NULL AND p.deleted = 0 AND v.access_lost = 0
       ORDER BY f.rowid`,
      [],
    );
    return rows.map((row) => ({
      ...this.toLocal(row),
      kind: row.kind,
      isDeleted: row.deleted === 1,
    }));
  }

  markSent(id: string): Promise<void> {
    return this.set(id, 'sent = 1');
  }

  /** Uploaded. One deleted here meanwhile stays to be deleted there. */
  confirmStored(id: string): Promise<void> {
    return this.set(id, 'dirty = deleted');
  }

  confirmGone(id: string): Promise<void> {
    return this.lock(() => this.remove(id));
  }

  /** Holds it back until the user acts. A refused delete is shown again. */
  markRefused(id: string, message: string): Promise<void> {
    return this.lock(async () => {
      await this.db.runAsync('UPDATE paper_files SET error = ?, deleted = 0 WHERE id = ?', [
        message,
        id,
      ]);
    });
  }

  /**
   * Files to bring to this phone before anyone asks: those of the papers that
   * count now. One that was replaced is fetched when it is opened.
   */
  async toFetch(): Promise<LocalPaperFile[]> {
    const papers = await this.db.getAllAsync<{
      id: string;
      vehicleId: string;
      kind: VehicleDocumentKind;
      startDate: string | null;
      endDate: string | null;
    }>(
      `SELECT id, vehicle_id AS vehicleId, kind, start_date AS startDate, end_date AS endDate
       FROM papers WHERE deleted = 0`,
      [],
    );
    const vehicleIds = [...new Set(papers.map(({ vehicleId }) => vehicleId))];
    const current = vehicleIds.flatMap(
      (id) => splitPapers(papers.filter(({ vehicleId }) => vehicleId === id)).current,
    );
    const rows = await this.db.getAllAsync<FileRow>(
      `SELECT * FROM paper_files WHERE saved = 0 AND deleted = 0
         AND paper_id IN (SELECT value FROM json_each(?)) ORDER BY rowid`,
      [JSON.stringify(current.map(({ id }) => id))],
    );
    return rows.map((row) => this.toLocal(row));
  }

  temporaryUri(file: LocalPaperFile): string {
    return this.files.temporaryUri(fileName(file.id, file.mimeType));
  }

  /** Keeps a finished download, unless the file was deleted while it was on its way. */
  keepFetched(file: LocalPaperFile, fromUri: string): Promise<void> {
    return this.lock(async () => {
      const row = await this.db.getFirstAsync('SELECT id FROM paper_files WHERE id = ?', [file.id]);
      if (!row) return;
      await this.files.keep(fileName(file.id, file.mimeType), fromUri);
      await this.db.runAsync('UPDATE paper_files SET saved = 1 WHERE id = ?', [file.id]);
    });
  }

  /**
   * Makes the folder and the rows agree: contents no row points at go, and a row
   * says whether its contents are there. Under the lock, so that a file being
   * added is never seen half way.
   */
  reconcile(): Promise<void> {
    return this.lock(async () => {
      const rows = await this.db.getAllAsync<FileRow>('SELECT * FROM paper_files', []);
      const kept = new Set(await this.files.names());
      for (const row of rows) {
        const isThere = kept.delete(fileName(row.id, row.mime_type));
        if (isThere === (row.saved === 1)) continue;
        await this.db.runAsync('UPDATE paper_files SET saved = ? WHERE id = ?', [
          Number(isThere),
          row.id,
        ]);
      }
      for (const name of kept) await this.files.remove(name);
    });
  }

  // --- Inside a write -----------------------------------------------------------

  async applyFromServer(file: ServerFile): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO paper_files (id, paper_id, name, mime_type, size, sent)
       VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, sent = 1, dirty = deleted,
         error = CASE WHEN deleted = 1 THEN error END`,
      [file.id, file.paperId, file.name, file.mimeType, file.size],
    );
  }

  /** The row only; `reconcile` takes the contents. */
  async remove(id: string): Promise<void> {
    await this.db.runAsync('DELETE FROM paper_files WHERE id = ?', [id]);
  }

  async removeOf(paperId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM paper_files WHERE paper_id = ?', [paperId]);
  }

  /** Files go with their paper. Not while a feed is part way: a file can come before its paper. */
  async removeOrphans(): Promise<void> {
    await this.db.runAsync(
      'DELETE FROM paper_files WHERE paper_id NOT IN (SELECT id FROM papers)',
      [],
    );
  }

  // --- Internals ----------------------------------------------------------------

  private set(id: string, assignment: string): Promise<void> {
    return this.lock(async () => {
      await this.db.runAsync(`UPDATE paper_files SET ${assignment} WHERE id = ?`, [id]);
    });
  }

  private toLocal(row: FileRow): LocalPaperFile {
    return {
      id: row.id,
      paperId: row.paper_id,
      name: row.name,
      mimeType: row.mime_type,
      size: row.size,
      isUnsent: row.dirty === 1,
      error: row.error,
      uri: row.saved === 1 ? this.files.uri(fileName(row.id, row.mime_type)) : null,
    };
  }
}
