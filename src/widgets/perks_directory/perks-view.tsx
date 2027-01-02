// The searchable reference: every perk once, folded by kind, and the credits that need a sign-up.
import { useState, type ReactNode } from 'react';
import type { Enrollment, IsoDate, Member } from '../../shared/domain/index.ts';
import { ChipButton, ChipRow, EmptyState, Field, Select, TextInput } from '../../ui/index.ts';
import type { EnrollmentActions } from './actions.ts';
import { nameOf } from './parts.tsx';
import {
  benefitSignUps,
  bySummary,
  filterPerks,
  isFiltering,
  joinPerks,
  KIND_ORDER,
  PERK_KINDS,
  perkSignUp,
  type HeldCard,
  type PerkEntry,
  type PerkFilter,
  type SignUp,
} from './perks.ts';
import { SignUpRows } from './sign-up.tsx';
import { startsEveryWord } from './words.ts';

interface Shared {
  members: readonly Member[];
  records: readonly Enrollment[];
  actions: EnrollmentActions;
}

export interface PerksViewProps extends Shared {
  held: readonly HeldCard[];
  today: IsoDate;
}

function Group({ title, open, children }: { title: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="border-t border-line">
      <summary className="min-h-11 cursor-pointer content-center font-medium">{title}</summary>
      {children}
    </details>
  );
}

function Perk({ entry, members, records, actions }: Shared & { entry: PerkEntry }) {
  return (
    <li className="grid gap-2 py-3 wrap-break-word">
      <h4 className="font-medium">{entry.name}</h4>
      {bySummary(entry).map(({ summary, on }) => (
        <div key={summary} className="grid gap-1">
          <p>{summary}</p>
          <p className="text-sm text-ink-muted">
            {on
              .map(({ held, covers, perk }) => {
                const names = covers.map((id) => nameOf(members, id));
                const whom = names.length > 0 ? ` (covers ${names.join(', ')})` : '';
                // A card's own name for it can say more, such as how long it lasts.
                const own = perk.name === entry.name ? '' : `: ${perk.name}`;
                return `${held.card.label} · ${held.template.name}${own}${whom}`;
              })
              .join('; ')}
          </p>
          {on.map((one) => {
            const signUp = perkSignUp(one);
            return signUp ? (
              <SignUpRows
                key={one.held.card.id}
                signUp={signUp}
                members={members}
                records={records}
                actions={actions}
              />
            ) : null;
          })}
        </div>
      ))}
    </li>
  );
}

const signUpMatches = (signUp: SignUp, { search, cardId }: PerkFilter): boolean => {
  if (cardId && signUp.held.card.id !== cardId) return false;
  const text = `${signUp.name} ${signUp.held.card.label} ${signUp.held.template.name} ${signUp.held.template.issuerName}`;
  return startsEveryWord(search, text);
};

export function PerksView({ held, today, members, records, actions }: PerksViewProps) {
  const [filter, setFilter] = useState<PerkFilter>({ search: '', kind: 'all', cardId: '' });
  const entries = joinPerks(held);
  const shown = filterPerks(entries, filter);
  const signUps =
    filter.kind === 'all'
      ? benefitSignUps(held, today).filter((signUp) => signUpMatches(signUp, filter))
      : [];
  const filtering = isFiltering(filter);
  const kinds = KIND_ORDER.filter((kind) => entries.some((entry) => entry.kind === kind));

  if (held.length === 0) {
    return (
      <EmptyState title="No open cards">The perks of the household’s cards show here.</EmptyState>
    );
  }

  return (
    <div className="grid gap-3">
      <Field label="Search perks">
        <TextInput
          type="search"
          value={filter.search}
          autoComplete="off"
          onChange={(event) => setFilter({ ...filter, search: event.target.value })}
        />
      </Field>
      <ChipRow label="Kind of perk">
        {(['all', ...kinds] as const).map((kind) => (
          <ChipButton
            key={kind}
            pressed={filter.kind === kind}
            onClick={() => setFilter({ ...filter, kind })}
          >
            {kind === 'all' ? 'All' : PERK_KINDS[kind]}
          </ChipButton>
        ))}
      </ChipRow>
      <Field label="Card">
        <Select
          value={filter.cardId}
          onChange={(event) => setFilter({ ...filter, cardId: event.target.value })}
        >
          <option value="">Every card</option>
          {held.map(({ card, template }) => (
            <option key={card.id} value={card.id}>
              {card.label} · {template.name}
            </option>
          ))}
        </Select>
      </Field>
      <p role="status" className="sr-only">
        {filtering ? `${shown.length} perks and ${signUps.length} sign-ups found` : ''}
      </p>
      <div>
        {kinds.map((kind) => {
          const inKind = shown.filter((entry) => entry.kind === kind);
          return inKind.length > 0 ? (
            <Group key={kind} title={`${PERK_KINDS[kind]} (${inKind.length})`} open={filtering}>
              <ul className="divide-y divide-line">
                {inKind.map((entry) => (
                  <Perk
                    key={entry.key}
                    entry={entry}
                    members={members}
                    records={records}
                    actions={actions}
                  />
                ))}
              </ul>
            </Group>
          ) : null;
        })}
        {signUps.length > 0 ? (
          <Group title={`Credits that need enrollment (${signUps.length})`} open={filtering}>
            <ul className="divide-y divide-line">
              {signUps.map((signUp) => (
                <li
                  key={`${signUp.held.card.id} ${signUp.targetId}`}
                  className="grid gap-1 py-3 wrap-break-word"
                >
                  <h4 className="font-medium">{signUp.name}</h4>
                  <SignUpRows
                    signUp={signUp}
                    members={members}
                    records={records}
                    actions={actions}
                  />
                </li>
              ))}
            </ul>
          </Group>
        ) : null}
      </div>
      {shown.length === 0 && signUps.length === 0 ? (
        <EmptyState title={filtering ? 'No perks match' : 'No perks listed'}>
          {filtering ? 'Try fewer words, or another kind or card.' : undefined}
        </EmptyState>
      ) : null}
    </div>
  );
}
