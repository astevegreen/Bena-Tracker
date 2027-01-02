// One section on a Settings page: its card and, behind a question mark beside the title, its short instructions.
import { useState } from 'react';
import { HelpIcon } from '../ui/icons/help.tsx';
import { Card, IconButton, Sheet } from '../ui/index.ts';
import type { SettingsSection } from './types.ts';

export function SectionCard({ title, Component, Help }: SettingsSection) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Card
        title={title}
        action={
          Help ? (
            <IconButton label={`Help: ${title}`} onClick={() => setOpen(true)}>
              <HelpIcon />
            </IconButton>
          ) : null
        }
      >
        <Component />
      </Card>
      {/* After the card: inside it, this heading would come between the title and the headings under it. */}
      {Help ? (
        <Sheet open={open} onClose={() => setOpen(false)} title={`${title}: how it works`}>
          <Help />
        </Sheet>
      ) : null}
    </>
  );
}
