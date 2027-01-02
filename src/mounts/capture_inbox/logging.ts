// What the Which Card form writes for a purchase that a phone reported: like `useLogging`, but on the day of the
// purchase, which can be days ago, and with the capture's id on the claim.
import { useMemo } from 'react';
import { useClaims } from '../../data/claims.ts';
import { useRepository } from '../../data/hooks.ts';
import type { Watchable } from '../../data/watchable.ts';
import type { CardInstance, IsoDate } from '../../shared/domain/index.ts';
import { countersFor, readCounter, spendApplied } from '../../shared/ledger/spend.ts';
import { formatMoney, useToast } from '../../ui/index.ts';
import { creditUsed, type Logging } from '../../which-card/use-logging.ts';

/** What is there now, asked once. */
function current<T>(source: Watchable<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const seen: { done?: boolean; stop?: () => void } = {};
    seen.stop = source.watch((value) => {
      seen.done = true;
      seen.stop?.();
      resolve(value);
    }, reject);
    if (seen.done) seen.stop();
  });
}

export interface CaptureLink {
  /** Goes on the claim, so that logging the same capture again adds nothing. */
  eventId: string;
  /** After a write that has no claim to carry the id: an offer, or spend alone. */
  onSpendLogged: () => void;
}

/** `null` until the ledger can be written. */
export function usePurchaseLogging(day: IsoDate, capture?: CaptureLink): Logging | null {
  const { cards, offers } = useRepository();
  const claims = useClaims();
  const toast = useToast();

  return useMemo(() => {
    if (!claims) return null;
    const failed = (message: string) => (error: unknown) => {
      console.error(message, error);
      toast.show({ message });
    };

    /** Adds the purchase to the card's counters of `day` and gives back how to take it away again. */
    const addSpend = (card: CardInstance, cents: number) => {
      const counters = countersFor(card, day);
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
        claims.log(state, {
          claimedOn: day,
          amountCents: creditUsed(state, purchaseCents),
          ...(purchaseCents ? { spend: spendApplied(state.card, day, purchaseCents) } : {}),
          ...(capture && { eventId: capture.eventId }),
        });
        return true;
      },
      offer: (offer, card, purchaseCents) => {
        const takeSpend = addSpend(card, purchaseCents);
        const redeemed = purchaseCents >= offer.minSpendCents;
        if (redeemed) {
          offers
            .patch(offer.id, { status: 'redeemed', redeemedOn: day })
            .catch(failed('The offer could not be marked as redeemed.'));
        }
        capture?.onSpendLogged();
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
        capture?.onSpendLogged();
        offerUndo(`Logged ${formatMoney(purchaseCents)} spend · ${card.label}`, takeSpend);
      },
    };
  }, [cards, offers, claims, toast, day, capture]);
}
