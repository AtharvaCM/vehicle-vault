import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import type { LocalPaper, PaperEntry } from '../lib/db/paperRow';
import { PAPER_WORDS, validityOf } from '../lib/papers';
import { useSave } from './useSave';

/** What the user has to know or decide about a paper's sync, if anything. */
export function PaperNotice({ paper, onDone }: { paper: LocalPaper; onDone?: () => void }) {
  const { isSaving, save } = useSave();
  const undo = () => void save((store) => store.papers.undo(paper.id), onDone);

  if (paper.serverCopy) {
    return (
      <Notice
        tone="soon"
        actions={
          <>
            <Button
              kind="secondary"
              busy={isSaving}
              // Saving over a conflict is what chooses this side of it.
              onPress={() =>
                void save((store) => store.papers.edit(paper.id, entryOf(paper)), onDone)
              }
            >
              Keep this version
            </Button>
            <Button kind="secondary" busy={isSaving} onPress={undo}>
              Use the other version
            </Button>
          </>
        }
      >
        {`This was also changed on another device, to: ${described(paper.serverCopy)}. Your version is below.`}
      </Notice>
    );
  }
  if (!paper.error) return null;
  return (
    <Notice
      tone="late"
      actions={
        paper.canUndo ? (
          <Button kind="secondary" busy={isSaving} onPress={undo}>
            Undo my change
          </Button>
        ) : undefined
      }
    >
      {`Not sent. ${paper.error}`}
    </Notice>
  );
}

const entryOf = ({
  kind,
  provider,
  number,
  startDate,
  endDate,
  notes,
  details,
}: PaperEntry): PaperEntry => ({ kind, provider, number, startDate, endDate, notes, details });

function described(theirs: PaperEntry) {
  const { number, issuer } = PAPER_WORDS[theirs.kind];
  return [
    validityOf(theirs).words,
    `${number} ${theirs.number ?? 'not recorded'}`,
    `${issuer} ${theirs.provider ?? 'not recorded'}`,
  ].join(', ');
}
