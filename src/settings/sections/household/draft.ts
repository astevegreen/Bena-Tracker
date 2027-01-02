// One text field of a shared record while it is being edited. Untouched, it shows what is stored, so another
// person's change appears. Saved, it writes only what this person changed, so both people's edits survive.
import { useState } from 'react';

export interface TextDraft {
  value: string;
  set: (value: string) => void;
  /** The text to save, trimmed, or `null` when this person changed nothing. */
  changed: string | null;
  reset: () => void;
}

export function useTextDraft(stored: string): TextDraft {
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const to = draft?.to.trim();
  return {
    value: draft?.to ?? stored,
    // `from` is what was stored when the typing began.
    set: (value) => setDraft((old) => ({ from: old?.from ?? stored, to: value })),
    changed: to !== undefined && to !== draft?.from && to !== stored ? to : null,
    reset: () => setDraft(null),
  };
}
