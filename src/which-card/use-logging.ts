// What the answer writes: a credit with its spend, an offer redeemed, or spend alone. Each offers Undo.
import { useMemo } from 'react';
import { useClaims } from '../data/claims.ts';
import { useRepository, useToday } from '../data/hooks.ts';
import type { Watchable } from '../data/watchable.ts';
import { isInPeriod } from '../ledger-ui/benefits.ts';
import type { CardInstance, TargetedOffer } from '../shared/domain/index.ts';
import { countersFor, readCounter, spendApplied } from '../shared/ledger/spend.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { formatMoney, useToast } from '../ui/index.ts';

export interface Logging {
  /**
   * Uses what the purchase covers of a credit, and counts the purchase as spend, in one write. `false`, with nothing
   * written: the credit is of a period that has just ended, and the new one is still loading.
   */
  credit(state: BenefitState, purchaseCents: number | null): boolean;
  /** Counts the purchase, and marks the offer redeemed when the purchase reaches its minimum. */
  offer(offer: TargetedOffer, card: CardInstance, purchaseCents: number): void;
  /** A purchase that used no credit. */
  spend(card: CardInstance, purchaseCents: number): void;
}

/** What is there now, asked once. */
function current<T>(source: Watchable<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const seen: { done?: boolean; stop?: () => void } = {};
    seen.stop = source.watch((value) => {
      seen.done = true;
      seen.stop?.();
      resolve(value);
    }, reject);
    // It answered before `watch` returned.
    if (seen.done) seen.stop();
  });
}

/** How much of a credit a purchase uses. */
export function creditUsed(state: BenefitState, purchaseCents: number | null): number {
  const left = state.remainingCents;
  if (left === null) return 0;
  return purchaseCents === null ? left : Math.min(left, purchaseCents);
}

/** `null` until the household's day is known. */
export function useLogging(): Logging | null {
  const { cards, offers } = useRepository();
  const claims = useClaims();
  const toast = useToast();
  const today = useToday().value;

  return useMemo(() => {
    if (!claims || today === undefined) return null;
    const failed = (message: string) => (error: unknown) => {
      console.error(message, error);
      toast.show({ message });
    };

    /** Adds a purchase to the card's counters and gives back how to take it away again. */
    const addSpend = (card: CardInstance, cents: number) => {
      const counters = countersFor(card, today);
      const loggedAt = new Date().toISOString();
      cards.addSpend(card.id, counters, cents).catch(failed('That could not be saved.'));
      return async () => {
        const now = (await current(cards)).find((c) => c.id === card.id);
        if (!now) return;
        // A counter set from a statement since then has its own total: what was added to it is gone.
        const added = counters.filter((ref) => {
          const counter = readCounter(now, ref);
          return counter !== null && (counter.setAt === undefined || counter.setAt < loggedAt);
        });
        await cards.addSpend(card.id, added, -cents);
      };
    };

    const offerUndo = (message: string, takeBack: () => Promise<unknown>) => {
      toast.show({
        message,
        action: {
          label: 'Undo',
          onAction: () => takeBack().catch(failed('That could not be undone.')),
        },
      });
    };

    return {
      credit: (state, purchaseCents) => {
        if (!isInPeriod(state, today)) return false;
        claims.log(state, {
          amountCents: creditUsed(state, purchaseCents),
          ...(purchaseCents ? { spend: spendApplied(state.card, today, purchaseCents) } : {}),
        });
        return true;
      },
      offer: (offer, card, purchaseCents) => {
        const takeSpend = addSpend(card, purchaseCents);
        const redeemed = purchaseCents >= offer.minSpendCents;
        if (redeemed) {
          offers
            .patch(offer.id, { status: 'redeemed', redeemedOn: today })
            .catch(failed('The offer could not be marked as redeemed.'));
        }
        const what = redeemed ? 'offer redeemed at' : 'spend at';
        offerUndo(`Logged ${formatMoney(purchaseCents)} · ${what} ${offer.merchant}`, async () => {
          await Promise.all([
            takeSpend(),
            redeemed && offers.patch(offer.id, { status: 'added', redeemedOn: null }),
          ]);
        });
      },
      spend: (card, purchaseCents) => {
        const takeSpend = addSpend(card, purchaseCents);
        offerUndo(`Logged ${formatMoney(purchaseCents)} spend · ${card.label}`, takeSpend);
      },
    };
  }, [cards, offers, claims, toast, today]);
}
