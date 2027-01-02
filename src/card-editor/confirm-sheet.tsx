import type { ReactNode } from 'react';
import { Button, Sheet } from '../ui/index.ts';

export interface ConfirmSheetProps {
  title: string;
  /** The button that does it. */
  confirm: string;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function ConfirmSheet({ title, confirm, onConfirm, onClose, children }: ConfirmSheetProps) {
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} data-autofocus="">
            Keep it
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {confirm}
          </Button>
        </div>
      }
    >
      <p>{children}</p>
    </Sheet>
  );
}
