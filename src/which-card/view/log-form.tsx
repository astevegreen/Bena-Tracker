// The inline form under an answer: how much the purchase was, what that will record, and one button.
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Button, Field, formatMoney, MoneyInput } from '../../ui/index.ts';
import type { Suggestion } from '../types.ts';
import { creditUsed, type Logging } from '../use-logging.ts';

/** The amount the form opens with: what was typed, or what the reason is about. */
function startingAmount({ benefit, offer }: Suggestion, typed: number | undefined): number | null {
  if (typed !== undefined) return typed;
  if (benefit) return benefit.remainingCents;
  return offer && offer.minSpendCents > 0 ? offer.minSpendCents : null;
}

/** What saving will do, in one sentence. */
function effect({ benefit, offer, card }: Suggestion, cents: number | null): string {
  if (benefit) {
    if (benefit.remainingCents === null) {
      const also = cents ? ` and counts ${formatMoney(cents)} as spend` : '';
      return `Marks ${benefit.benefit.name} as used${also}.`;
    }
    const used = formatMoney(creditUsed(benefit, cents));
    return cents
      ? `Uses ${used} of the credit and counts ${formatMoney(cents)} as spend.`
      : `Uses ${used} of the credit.`;
  }
  if (offer) {
    return cents !== null && cents < offer.minSpendCents
      ? `Below the offer’s ${formatMoney(offer.minSpendCents)} minimum: counts as spend and leaves the offer open.`
      : 'Counts as spend and marks the offer redeemed.';
  }
  return `Counts as spend on ${card.label}.`;
}

export function LogForm({
  suggestion,
  typedCents,
  logging,
  onDone,
  onCancel,
}: {
  suggestion: Suggestion;
  typedCents: number | undefined;
  logging: Logging;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { benefit, offer, card } = suggestion;
  const [amount, setAmount] = useState(() => {
    const cents = startingAmount(suggestion, typedCents);
    return { cents, empty: cents === null };
  });
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const { cents, empty } = amount;
    // A credit can be marked used without an amount; then no spend is counted.
    const needed = !benefit || !empty;
    if (needed && (cents === null || cents <= 0)) {
      setError('Enter the amount in dollars.');
      input.current?.focus();
      return;
    }
    if (benefit) {
      if (!logging.credit(benefit, cents)) {
        setError('The day has just changed. Try again in a moment.');
        return;
      }
    } else if (offer) logging.offer(offer, card, cents ?? 0);
    else logging.spend(card, cents ?? 0);
    onDone();
  };

  return (
    <form noValidate onSubmit={submit} className="mt-2 grid gap-2 rounded-xl bg-sunken p-3">
      <Field label="Purchase amount" hint={effect(suggestion, amount.cents)} error={error}>
        <MoneyInput
          ref={input}
          value={amount.cents}
          onChange={(cents, text) => {
            setAmount({ cents, empty: text.trim() === '' });
            setError(undefined);
          }}
          className="bg-surface"
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary">
          Log
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
