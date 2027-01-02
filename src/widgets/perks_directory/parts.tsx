// Small pieces the three views share.
import type { ReactNode } from 'react';
import type { IsoDate, Member, MemberId } from '../../shared/domain/index.ts';

export function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-11 items-center text-accent-text underline"
    >
      {children}
    </a>
  );
}

const DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export const formatDay = (date: IsoDate): string => DAY.format(new Date(`${date}T00:00:00Z`));

export const nameOf = (members: readonly Member[], id: MemberId): string =>
  members.find((member) => member.id === id)?.name ?? 'Someone';
