import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import type { LocalStore } from '../lib/db/localStore';
import { useSave } from './useSave';

type Work = (store: LocalStore) => Promise<void>;

type Props = {
  record: { serverCopy: unknown; error: string | null; canUndo: boolean };
  /** The other device's version, in words. */
  theirs: string;
  /** Saving over a conflict is what chooses this side of it. */
  keep: Work;
  undo: Work;
  onDone?: () => void;
};

/** What the user has to know or decide about a record's sync, if anything. */
export function SyncNotice({ record, theirs, keep, undo, onDone }: Props) {
  const { isSaving, save } = useSave();

  if (record.serverCopy) {
    return (
      <Notice
        tone="soon"
        actions={
          <>
            <Button kind="secondary" busy={isSaving} onPress={() => void save(keep, onDone)}>
              Keep this version
            </Button>
            <Button kind="secondary" busy={isSaving} onPress={() => void save(undo, onDone)}>
              Use the other version
            </Button>
          </>
        }
      >
        {`This was also changed on another device, to: ${theirs}. Your version is below.`}
      </Notice>
    );
  }
  if (!record.error) return null;
  return (
    <Notice
      tone="late"
      actions={
        record.canUndo ? (
          <Button kind="secondary" busy={isSaving} onPress={() => void save(undo, onDone)}>
            Undo my change
          </Button>
        ) : undefined
      }
    >
      {`Not sent. ${record.error}`}
    </Notice>
  );
}
