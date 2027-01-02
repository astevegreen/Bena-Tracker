// A searchable choice among the time zones the browser knows.
import { useId, useState } from 'react';
import type { TimeZone } from '../../../shared/domain/index.ts';
import { Button, Field, Sheet, TextInput } from '../../../ui/index.ts';

export const zoneName = (zone: TimeZone): string => zone.replaceAll('_', ' ');

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[\s/_-]+/)
    .filter(Boolean);

/** Every word typed starts somewhere in the zone's name. */
export function matchingZones(zones: readonly TimeZone[], query: string): TimeZone[] {
  const wanted = words(query);
  return zones.filter((zone) => {
    const name = words(zone).join(' ');
    return wanted.every((word) => name.includes(word));
  });
}

export interface TimeZoneSheetProps {
  current: TimeZone;
  /** Only when another zone was picked. */
  onSave: (zone: TimeZone) => void;
  onClose: () => void;
}

export function TimeZoneSheet({ current, onSave, onClose }: TimeZoneSheetProps) {
  const formId = useId();
  // As it was on opening: a change made elsewhere meanwhile is not one of this person's.
  const [opened] = useState(current);
  const [device] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [zones] = useState(() =>
    [...new Set([...Intl.supportedValuesOf('timeZone'), opened, device].filter(Boolean))].sort(),
  );
  const [picked, setPicked] = useState(opened);
  const [query, setQuery] = useState('');
  const shown = matchingZones(zones, query);

  return (
    <Sheet
      open
      onClose={onClose}
      title="Time zone"
      footer={
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-sm" aria-live="polite">
            Selected: <span className="font-medium">{zoneName(picked)}</span>
          </p>
          <Button variant="primary" type="submit" form={formId}>
            Save
          </Button>
        </div>
      }
    >
      <div className="grid gap-3">
        {device ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0">
              This device is in <span className="font-medium">{zoneName(device)}</span>.
            </p>
            {device === picked ? null : (
              <Button size="sm" onClick={() => setPicked(device)}>
                Use it
              </Button>
            )}
          </div>
        ) : null}
        <Field label="Search" hint="A city or a region">
          <TextInput
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </Field>
        <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault();
            if (picked !== opened) onSave(picked);
            onClose();
          }}
        >
          <fieldset>
            <legend className="sr-only">Time zones</legend>
            {shown.map((zone) => (
              <label key={zone} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="radio"
                  name="zone"
                  value={zone}
                  checked={zone === picked}
                  onChange={() => setPicked(zone)}
                  className="size-5 shrink-0 accent-accent"
                />
                {zoneName(zone)}
              </label>
            ))}
          </fieldset>
        </form>
        {shown.length === 0 ? <p className="text-ink-muted">No time zone matches.</p> : null}
      </div>
    </Sheet>
  );
}
