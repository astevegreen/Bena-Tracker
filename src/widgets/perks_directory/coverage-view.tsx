// Coverage Check: one card's protection terms, narrowed by plain words. It never answers whether something is covered.
import { useState, type ReactNode } from 'react';
import type { CardProtection, Catalog, ProtectionRule } from '../../shared/domain/index.ts';
import { EmptyState, Field, formatMoney, Select, TextInput } from '../../ui/index.ts';
import { cardInPhrase, rankRules, termsOf, type RankRules } from './coverage.ts';
import { OutsideLink } from './parts.tsx';
import type { HeldCard } from './perks.ts';

export interface CoverageViewProps {
  catalog: Catalog;
  held: readonly HeldCard[];
  /** The ordering of the rules for a phrase. */
  rank?: RankRules;
  /** Shown under the box. `phrase` is empty until it says what happened. */
  tools?: (phrase: string, rules: readonly ProtectionRule[]) => ReactNode;
}

const ruleOf = (catalog: Catalog, id: string): ProtectionRule =>
  catalog.protections[id] ?? { id, name: id, summary: '', keywords: [] };

function Protection({ rule, own }: { rule: ProtectionRule; own: CardProtection }) {
  return (
    <li className="grid gap-1 py-3 wrap-break-word">
      <h4 className="font-medium">{rule.name}</h4>
      {rule.summary ? <p className="text-sm text-ink-muted">{rule.summary}</p> : null}
      <p>{own.terms}</p>
      {own.limitCents === undefined ? null : (
        <p className="text-sm">Limit: {formatMoney(own.limitCents)}</p>
      )}
      {own.primary === undefined ? null : (
        <p className="text-sm">
          {own.primary
            ? 'Primary: pays before your own insurance.'
            : 'Secondary: pays after your own insurance.'}
        </p>
      )}
      {own.claimInfo ? <p className="text-sm">To claim: {own.claimInfo}</p> : null}
      {own.source ? (
        <OutsideLink href={own.source.url}>Issuer’s page on {rule.name.toLowerCase()}</OutsideLink>
      ) : null}
    </li>
  );
}

export function CoverageView({ catalog, held, rank = rankRules, tools }: CoverageViewProps) {
  const [phrase, setPhrase] = useState('');
  // The card picked by hand, and what the phrase named then: naming another card takes over again.
  const [pick, setPick] = useState<{ cardId: string; named: string }>();

  if (held.length === 0) {
    return (
      <EmptyState title="No open cards">
        Card protections show here once there is a card.
      </EmptyState>
    );
  }

  const named = cardInPhrase(phrase, held, Object.values(catalog.protections));
  const namedId = named?.held.card.id ?? '';
  const chosenId = pick && (!namedId || pick.named === namedId) ? pick.cardId : namedId;
  const chosen = held.find(({ card }) => card.id === chosenId) ?? (held[0] as HeldCard);
  const happened = named ? named.rest : phrase;
  const asked = termsOf(happened).length > 0;

  const own = chosen.template.protections;
  const rules = own.map((protection) => ruleOf(catalog, protection.ruleId));
  const listed = asked
    ? rank(happened.trim(), rules).flatMap(
        ({ ruleId }) => rules.find((rule) => rule.id === ruleId) ?? [],
      )
    : rules;

  return (
    <div className="grid gap-3">
      <Field label="Which card">
        <Select
          value={chosen.card.id}
          onChange={(event) => setPick({ cardId: event.target.value, named: namedId })}
        >
          {held.map(({ card, template }) => (
            <option key={card.id} value={card.id}>
              {card.label} · {template.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="What happened" hint="Such as: flight delayed 7 hours">
        <TextInput
          type="search"
          value={phrase}
          autoComplete="off"
          onChange={(event) => setPhrase(event.target.value)}
        />
      </Field>
      {tools?.(asked ? happened.trim() : '', rules)}
      <p className="text-sm text-ink-muted">
        These are short summaries. The issuer’s own guide to benefits decides what applies.
      </p>
      <p role="status" className="sr-only">
        {`${listed.length} protections listed for ${chosen.card.label}`}
      </p>
      {listed.length > 0 ? (
        <ul className="divide-y divide-line">
          {listed.map((rule) => (
            <Protection
              key={rule.id}
              rule={rule}
              own={own.find((protection) => protection.ruleId === rule.id) as CardProtection}
            />
          ))}
        </ul>
      ) : (
        <EmptyState
          title={own.length > 0 ? 'No rule matched these words' : 'No protections listed'}
        >
          {own.length > 0 ? 'Clear the box to see all of this card’s protections.' : undefined}
        </EmptyState>
      )}
    </div>
  );
}
