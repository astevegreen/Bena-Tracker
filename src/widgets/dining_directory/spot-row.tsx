import { useRef } from 'react';
import { isWebAddress } from '../../ledger-ui/web-address.ts';
import type { DiningSpot, IsoDate } from '../../shared/domain/index.ts';
import { Button } from '../../ui/index.ts';
import { programmeName } from './programmes.ts';
import { formatDay } from './spots.ts';

export interface SpotRowProps {
  spot: DiningSpot;
  today: IsoDate;
  /** Who entered it, where known. */
  addedBy: string | undefined;
  onConfirm: () => void;
  onEdit: () => void;
}

export function SpotRow({ spot, today, addedBy, onConfirm, onEdit }: SpotRowProps) {
  const editButton = useRef<HTMLButtonElement>(null);
  const name = `${spot.name}, ${spot.city}`;
  const confirmed = spot.verifiedOn
    ? `Last confirmed ${formatDay(spot.verifiedOn)}`
    : 'Not confirmed yet';
  return (
    <li className="grid gap-1 py-3">
      <div className="min-w-0 wrap-break-word">
        <h3 className="font-medium">{spot.name}</h3>
        <p className="text-sm text-ink-muted">
          {[spot.city, programmeName(spot.program), spot.cuisine].filter(Boolean).join(' · ')}
        </p>
        <p className="text-sm">{confirmed}</p>
        {addedBy ? <p className="text-sm text-ink-muted">Added by {addedBy}</p> : null}
        {spot.notes ? <p className="text-sm text-ink-muted">{spot.notes}</p> : null}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 py-1">
        {/* A backup can hold anything here, so only a web address becomes a link. */}
        {spot.url && isWebAddress(spot.url) ? (
          <a
            href={spot.url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open the link for ${name}`}
            className="mr-auto inline-flex min-h-11 min-w-11 items-center text-accent-text underline"
          >
            Open link
          </a>
        ) : null}
        <Button
          ref={editButton}
          variant="quiet"
          size="sm"
          aria-label={`Edit ${name}`}
          onClick={onEdit}
        >
          Edit
        </Button>
        {spot.verifiedOn === today ? null : (
          <Button
            size="sm"
            aria-label={`Confirm today: ${name}`}
            onClick={() => {
              onConfirm();
              // This button is about to go.
              setTimeout(() => editButton.current?.focus({ preventScroll: true }));
            }}
          >
            Confirm today
          </Button>
        )}
      </div>
    </li>
  );
}
