// The checkout helper: type or tap what is being bought, and see which card to use.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAiStatus } from '../../data/ai.ts';
import { useCards, useCatalog, useMembers, useRepository, useToday } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import { useCreditStates } from '../../ledger-ui/index.ts';
import {
  normalizePhrase,
  type CardInstance,
  type CategoryId,
  type LearnedAlias,
} from '../../shared/domain/index.ts';
import { Button, EmptyState, Field, Skeleton, TextInput, useToast } from '../../ui/index.ts';
import { answer } from '../answer.ts';
import { categoryName } from '../facts.ts';
import type { Interpreter } from '../interpreter.ts';
import { interpreters as installed } from '../interpreters.ts';
import { matchPhrase } from '../matcher.ts';
import { rateSwitches, templateOf } from '../rates.ts';
import type { WhichCardContext } from '../types.ts';
import { useInterpretation } from '../use-interpretation.ts';
import { useLogging } from '../use-logging.ts';
import { AnswerList } from './answer-list.tsx';
import { CategoryChips } from './category-picker.tsx';
import { RateSwitches } from './rate-switches.tsx';

const NO_ALIASES: readonly LearnedAlias[] = [];

export function WhichCard({
  autoFocus = false,
  headingLevel = 3,
  interpreters = installed,
}: {
  autoFocus?: boolean;
  /** The level of the headings inside, which depends on what is above. */
  headingLevel?: 2 | 3;
  interpreters?: readonly Interpreter[];
}) {
  const repository = useRepository();
  const catalog = useCatalog();
  const today = useToday().value;
  const cards = useCards();
  const states = useCreditStates();
  const offers = useLive(repository.offers);
  const saved = useLive(repository.aliases);
  const aliases = saved.value ?? NO_ALIASES;
  const members = useMembers().value ?? [];
  const logging = useLogging();
  const toast = useToast();
  const ai = useAiStatus().enabled;

  const [text, setText] = useState('');
  const [chip, setChip] = useState<CategoryId | null>(null);
  /** One of several matched categories, put first by a tap. */
  const [preferred, setPreferred] = useState<CategoryId | null>(null);
  const [changing, setChanging] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  const match = useMemo(
    () => matchPhrase(text, { catalog, aliases, offers: offers.value ?? [] }),
    [text, catalog, aliases, offers.value],
  );
  // No category to rank by, even where the merchant is known.
  const unknown =
    match.categoryIds.length === 0 &&
    match.perks.length === 0 &&
    normalizePhrase(match.phrase) !== '';
  const interpreted = useInterpretation(
    // Until the saved phrases and the offers are read, it may be one that the app knows.
    unknown && saved.status === 'ready' && offers.status === 'ready' ? match.phrase : null,
    catalog,
    today,
    interpreters,
    {
      busy: changing || openKey !== null,
      onLimit: () =>
        toast.show({
          message: 'Today’s AI guesses are used up. Shops and categories the app knows still work.',
        }),
    },
  );

  const aliasId = match.alias?.id;
  useEffect(() => {
    if (aliasId === undefined || today === undefined) return;
    repository.aliases
      .touch(aliasId, today)
      .catch((error: unknown) => console.error('The phrase could not be marked as used', error));
  }, [repository, aliasId, today]);

  const matched = chip ? [chip] : interpreted.length > 0 ? interpreted : match.categoryIds;
  const categoryIds =
    preferred && matched.includes(preferred)
      ? [preferred, ...matched.filter((id) => id !== preferred)]
      : matched;
  const asked = chip !== null || text.trim() !== '';

  const ready =
    today !== undefined &&
    cards.status === 'ready' &&
    states.status === 'ready' &&
    offers.status === 'ready';
  const context: WhichCardContext | null =
    asked && ready
      ? {
          query: {
            phrase: chip ? '' : match.phrase,
            categoryIds,
            ...(match.amountCents === undefined ? {} : { amountCents: match.amountCents }),
          },
          today,
          memberId: repository.memberId,
          cards: cards.value.filter((card) => card.status === 'open'),
          catalog,
          benefitStates: states.value,
          offers: offers.value,
        }
      : null;

  const suggestions = context ? answer(context) : [];
  const switches = context ? rateSwitches(context) : [];
  const held = new Map<string, CardInstance[]>();
  if (context) {
    for (const card of context.cards) {
      const id = templateOf(card, catalog, context.today)?.id;
      if (id) held.set(id, [...(held.get(id) ?? []), card]);
    }
  }
  const perks = (chip ? [] : match.perks).flatMap(({ templateId, perk }) =>
    (held.get(templateId) ?? []).map((card) => ({ card, perk })),
  );

  const ask = (next: { text: string; chip: CategoryId | null }) => {
    setText(next.text);
    setChip(next.chip);
    setPreferred(null);
    setChanging(false);
    setOpenKey(null);
  };

  const remember = (categoryId: CategoryId) => {
    setChanging(false);
    if (today === undefined) return;
    repository.aliases
      .save({
        id: normalizePhrase(match.phrase),
        categoryIds: [categoryId],
        source: 'member',
        lastUsedOn: today,
      })
      .catch((error: unknown) => {
        console.error('The phrase could not be saved', error);
        toast.show({ message: 'That could not be saved.' });
      });
  };

  const allCategories = useMemo(
    () =>
      Object.values(catalog.categories)
        .toSorted((a, b) => a.order - b.order)
        .map((category) => category.id),
    [catalog],
  );
  const named = categoryIds.map((id) => categoryName(catalog, id));
  const learned = !chip && (match.alias !== undefined || interpreted.length > 0);
  const guessed = interpreted.length > 0 || match.alias?.source === 'ai';
  const unsorted = !chip && unknown && interpreted.length === 0;
  const error = [cards, states, offers].some((live) => live.status === 'error');

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <Field
          label="Shop or purchase"
          hint={
            ai ? 'Words the app doesn’t know go to Google’s AI. Leave out anything private.' : null
          }
        >
          <TextInput
            ref={input}
            value={text}
            autoComplete="off"
            enterKeyHint="search"
            placeholder="Coffee, airline, $40 dinner"
            onChange={(event) => ask({ text: event.target.value, chip: null })}
          />
        </Field>
      </form>
      <CategoryChips
        label="Categories"
        ids={allCategories}
        catalog={catalog}
        pressed={chip}
        scroll
        onPick={(id) => ask({ text: '', chip: chip === id ? null : id })}
      />

      {!asked ? (
        <p className="text-sm text-ink-muted">Type a shop or tap a category.</p>
      ) : error ? (
        <EmptyState title="The cards can’t be read" />
      ) : !context ? (
        <Skeleton />
      ) : (
        <div ref={results} tabIndex={-1} className="grid gap-2 outline-none">
          <p role="status" className="text-sm">
            {unsorted && match.merchants.length === 0
              ? 'Not a shop or category the app knows. Showing what any purchase gets.'
              : named.length > 0
                ? `${learned ? 'Interpreted as' : 'For'}: ${named.join(', ')}${learned && guessed ? ' (AI guess)' : ''}`
                : match.merchants.length > 0
                  ? `For: ${match.merchants.join(', ')}`
                  : 'For any purchase'}
          </p>
          {learned || unsorted ? (
            <Button
              variant="quiet"
              size="sm"
              className="justify-self-start"
              aria-expanded={changing}
              onClick={() => setChanging(!changing)}
            >
              {unsorted ? 'Set the category' : 'Change'}
            </Button>
          ) : null}
          {changing ? (
            <CategoryChips
              label="Which category is it?"
              ids={allCategories}
              catalog={catalog}
              onPick={remember}
            />
          ) : categoryIds.length > 1 ? (
            <CategoryChips
              label="Earning rates for"
              ids={categoryIds}
              catalog={catalog}
              pressed={categoryIds[0] ?? null}
              onPick={setPreferred}
            />
          ) : null}
          {switches.length > 0 ? <RateSwitches switches={switches} catalog={catalog} /> : null}
          {suggestions.length === 0 ? (
            <EmptyState title="No open card to suggest" />
          ) : (
            <AnswerList
              suggestions={suggestions}
              catalog={catalog}
              headingLevel={headingLevel}
              context={{
                memberId: repository.memberId,
                members,
                productOf: (card) => templateOf(card, catalog, context.today)?.name,
                typedCents: match.amountCents,
                logging,
                openKey,
                setOpenKey,
                onLogged: () => results.current?.focus({ preventScroll: true }),
              }}
            />
          )}
          {perks.length > 0 ? (
            <section aria-label="Perks on your cards">
              <ul className="text-sm text-ink-muted">
                {perks.map(({ card, perk }) => (
                  <li key={`${card.id}:${perk.id}`}>
                    {perk.name} · {card.label}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
