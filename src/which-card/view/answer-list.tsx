// The ranked answer: reasons to use a card first, then what each card earns, grouped by what it earns in so that no
// currency is set against another.
import { useState } from 'react';
import type { Catalog } from '../../shared/domain/index.ts';
import { Button } from '../../ui/index.ts';
import type { Suggestion } from '../types.ts';
import { SuggestionRow, type RowContext } from './suggestion-row.tsx';

function groupsOf(suggestions: readonly Suggestion[]): [string, Suggestion[]][] {
  const groups = new Map<string, Suggestion[]>();
  for (const suggestion of suggestions) {
    const { currencyId } = suggestion;
    if (currencyId === undefined) continue;
    groups.set(currencyId, [...(groups.get(currencyId) ?? []), suggestion]);
  }
  return [...groups];
}

export function AnswerList({
  suggestions,
  catalog,
  context,
  headingLevel,
}: {
  suggestions: readonly Suggestion[];
  catalog: Catalog;
  context: RowContext;
  headingLevel: 2 | 3;
}) {
  const [all, setAll] = useState(false);
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const Subheading = headingLevel === 2 ? 'h3' : 'h4';
  const reasons = suggestions.filter((s) => s.currencyId === undefined);
  const hidden = suggestions.some((s) => s.outranked);
  const groups = groupsOf(suggestions.filter((s) => all || !s.outranked));
  const rows = (list: readonly Suggestion[]) => (
    <ul className="divide-y divide-line">
      {list.map((suggestion) => (
        <SuggestionRow key={suggestion.key} suggestion={suggestion} context={context} />
      ))}
    </ul>
  );

  return (
    <>
      {reasons.length > 0 ? (
        <section aria-label="Credits, offers and bonuses">{rows(reasons)}</section>
      ) : null}
      {groups.length > 0 ? (
        <section>
          <Heading className="mt-2 font-semibold">Earning rates</Heading>
          {groups.map(([currencyId, list]) => (
            <div key={currencyId}>
              <Subheading className="mt-2 text-sm text-ink-muted">
                {catalog.currencies[currencyId]?.name ?? currencyId}
              </Subheading>
              {rows(list)}
            </div>
          ))}
        </section>
      ) : null}
      {hidden ? (
        <Button variant="quiet" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show the top cards only' : 'Show all cards'}
        </Button>
      ) : null}
    </>
  );
}
