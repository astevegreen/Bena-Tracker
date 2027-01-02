import { lazy, Suspense } from 'react';
import { Sheet, Skeleton } from '../ui/index.ts';

const Editor = lazy(() => import('./editor.tsx'));

export interface CardEditorProps {
  /** `null`: add a new card. */
  cardId: string | null;
  onClose: () => void;
}

/** A sheet that adds a card or edits one. Render it to open it. */
export function CardEditor(props: CardEditorProps) {
  return (
    <Suspense
      fallback={
        <Sheet open onClose={props.onClose} title="Card">
          <Skeleton />
        </Sheet>
      }
    >
      <Editor {...props} />
    </Suspense>
  );
}
