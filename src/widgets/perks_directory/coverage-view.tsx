// Coverage Check: the open cards' protection terms, narrowed by plain words. It never answers whether something is
// covered.
import { useState, type ReactNode } from 'react';
import type { Catalog, ProtectionRule } from '../../shared/domain/index.ts';
import { ChipButton, ChipRow, EmptyState, Field, formatMoney, TextInput } from '../../ui/index.ts';
import {
  cardInPhrase,
  coversOf,
  rankRules,
  termsOf,
  type Cover,
  type OwnTerms,
  type RankRules,
} from './coverage.ts';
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

const ALL = 'All open cards';

const fullName = ({ card, template }: HeldCard) => `${card.label} · ${template.name}`;

function Own({ rule, own: { terms, on } }: { rule: ProtectionRule; own: OwnTerms }) {
  return (
    <li className="grid gap-1">
      <p className="text-sm font-medium">{on.map(fullName).join('; ')}</p>
      <p>{terms.terms}</p>
      {terms.limitCents === undefined ? null : (
        <p className="text-sm">Limit: {formatMoney(terms.limitCents)}</p>
      )}
      {terms.primary === undefined ? null : (
        <p className="text-sm">
          {terms.primary
            ? 'Primary: pays before your own insurance.'
            : 'Secondary: pays after your own insurance.'}
        </p>
      )}
      {terms.claimInfo ? <p className="text-sm">To claim: {terms.claimInfo}</p> : null}
      {terms.source ? (
        <OutsideLink href={terms.source.url}>
          {/* One child: between the link's own children the space would be lost. */}
          <span>
            Issuer’s page on {rule.name.toLowerCase()}{' '}
            <span className="sr-only">for {on.map(({ card }) => card.label).join(', ')}</span>
          </span>
        </OutsideLink>
      ) : null}
    </li>
  );
}

/** One rule and what each card says about it, folded under its name while there is nothing to look for yet. */
function CoverItem({ cover: { rule, own }, folded }: { cover: Cover; folded: boolean }) {
  const cards = own.reduce((count, { on }) => count + on.length, 0);
  const details = (
    <>
      {rule.summary ? <p className="text-sm text-ink-muted">{rule.summary}</p> : null}
      <ul aria-label={`${rule.name} by card`} className="grid gap-3">
        {own.map((one) => (
          <Own key={one.on[0]?.card.id} rule={rule} own={one} />
        ))}
      </ul>
    </>
  );
  if (!folded) {
    return (
      <li className="grid gap-2 py-3 wrap-break-word">
        <h4 className="font-medium">{rule.name}</h4>
        {details}
      </li>
    );
  }
  return (
    <li className="wrap-break-word">
      <details>
        <summary className="min-h-11 cursor-pointer content-center">
          <h4 className="inline font-medium">{rule.name}</h4>{' '}
          <span className="text-sm text-ink-muted">
            {cards} {cards === 1 ? 'card' : 'cards'}
          </span>
        </summary>
        <div className="grid gap-2 pb-3">{details}</div>
      </details>
    </li>
  );
}

interface CardPickerProps {
  held: readonly HeldCard[];
  /** The cards picked, or none for all of them. */
  picked: readonly string[];
  onPick: (cardIds: string[]) => void;
}

function CardPicker({ held, picked, onPick }: CardPickerProps) {
  const labels = held.filter(({ card }) => picked.includes(card.id)).map(({ card }) => card.label);
  return (
    <details>
      <summary className="min-h-11 cursor-pointer content-center wrap-break-word">
        Cards: <span className="font-medium">{labels.join(', ') || ALL}</span>
      </summary>
      <ChipRow label="Cards to look at">
        <ChipButton pressed={picked.length === 0} onClick={() => onPick([])}>
          {ALL}
        </ChipButton>
        {held.map((one) => {
          const { id } = one.card;
          const pressed = picked.includes(id);
          return (
            <ChipButton
              key={id}
              pressed={pressed}
              className="max-w-full"
              onClick={() =>
                onPick(pressed ? picked.filter((other) => other !== id) : [...picked, id])
              }
            >
              <span className="truncate">{fullName(one)}</span>
            </ChipButton>
          );
        })}
      </ChipRow>
    </details>
  );
}

export function CoverageView({ catalog, held, rank = rankRules, tools }: CoverageViewProps) {
  const [phrase, setPhrase] = useState('');
  // The cards picked by hand, and what the phrase named then: naming another card takes over again.
  const [pick, setPick] = useState<{ cardIds: string[]; named: string }>();

  if (held.length === 0) {
    return (
      <EmptyState title="No open cards">
        Card protections show here once there is a card.
      </EmptyState>
    );
  }

  const named = cardInPhrase(phrase, held, Object.values(catalog.protections));
  const namedId = named?.held.card.id ?? '';
  const byHand = pick && (!namedId || pick.named === namedId) ? pick.cardIds : undefined;
  const wanted = byHand ?? (namedId ? [namedId] : []);
  // A card picked here can be closed since.
  const narrowed = held.filter(({ card }) => wanted.includes(card.id));
  const chosen = narrowed.length > 0 ? narrowed : held;
  const happened = named ? named.rest : phrase;
  const asked = termsOf(happened).length > 0;

  const covers = coversOf(catalog, chosen);
  const rules = covers.map(({ rule }) => rule);
  const listed = asked
    ? rank(happened.trim(), rules).flatMap(
        ({ ruleId }) => covers.find(({ rule }) => rule.id === ruleId) ?? [],
      )
    : covers.toSorted((a, b) => a.rule.name.localeCompare(b.rule.name));
  const where =
    narrowed.length > 0 ? narrowed.map(({ card }) => card.label).join(', ') : 'all open cards';

  return (
    <div className="grid gap-3">
      <Field label="What happened" hint="Such as: flight delayed 7 hours">
        <TextInput
          type="search"
          value={phrase}
          autoComplete="off"
          onChange={(event) => setPhrase(event.target.value)}
        />
      </Field>
      {held.length > 1 ? (
        <CardPicker
          held={held}
          picked={narrowed.map(({ card }) => card.id)}
          onPick={(cardIds) => setPick({ cardIds, named: namedId })}
        />
      ) : null}
      {tools?.(asked ? happened.trim() : '', rules)}
      <p className="text-sm text-ink-muted">
        These are short summaries. The issuer’s own guide to benefits decides what applies.
      </p>
      <p role="status" className="sr-only">
        {`${listed.length} ${listed.length === 1 ? 'protection' : 'protections'} listed for ${where}`}
      </p>
      {listed.length > 0 ? (
        <ul className="divide-y divide-line">
          {listed.map((cover) => (
            <CoverItem key={cover.rule.id} cover={cover} folded={!asked && chosen.length > 1} />
          ))}
        </ul>
      ) : (
        <EmptyState
          title={covers.length > 0 ? 'No rule matched these words' : 'No protections listed'}
        >
          {covers.length > 0 ? 'Clear the box to see every protection on these cards.' : undefined}
        </EmptyState>
      )}
    </div>
  );
}
