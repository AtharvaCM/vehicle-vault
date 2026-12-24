import type { LocalPaper, PaperEntry } from '../lib/db/paperRow';
import { PAPER_WORDS, validityOf } from '../lib/papers';
import { SyncNotice } from './SyncNotice';

export function PaperNotice({ paper, onDone }: { paper: LocalPaper; onDone?: () => void }) {
  return (
    <SyncNotice
      record={paper}
      theirs={paper.serverCopy ? described(paper.serverCopy) : ''}
      keep={(store) => store.papers.edit(paper.id, paper)}
      undo={(store) => store.papers.undo(paper.id)}
      onDone={onDone}
    />
  );
}

function described(theirs: PaperEntry) {
  const { number, issuer } = PAPER_WORDS[theirs.kind];
  return [
    validityOf(theirs).words,
    `${number} ${theirs.number ?? 'not recorded'}`,
    `${issuer} ${theirs.provider ?? 'not recorded'}`,
  ].join(', ');
}
