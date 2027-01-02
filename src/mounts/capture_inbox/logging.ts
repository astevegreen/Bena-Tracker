// What the Which Card form writes for a purchase that a phone reported: like `useLogging`, but on the day of the
// purchase, which can be days ago, and with the capture's id on the claim.
import { useMemo } from 'react';
import { useClaims } from '../../data/claims.ts';
import { useRepository } from '../../data/hooks.ts';
import type { Watchable } from '../../data/watchable.ts';
import type { CardInstance, IsoDate } from '../../shared/domain/index.ts';
import { countersFor, readCounter, spendApplied } from '../../shared/ledger/spend.ts';
import { draftClaim } from '../../shared/ledger/states.ts';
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
  /** After each write. `saved` is the server's answer, and `spend` is a write with no claim to carry the id. */
  onWritten: (saved: Promise<void>, as: 'claim' | 'spend') => void;
}

/** `null` until the ledger can be written. */
export function usePurchaseLogging(day: IsoDate, capture?: CaptureLink): Logging | null {
  const { cards, offers, ledger } = useRepository();
  const claims = useClaims();
  const toast = useToast();

  return useMemo(() => {
    if (!claims) return null;
    const failed = (message: string) => (error: unknown) => {
      console.error(message, error);
      toast.show({ message });
    };

    const notSaved = capture
      ? 'That could not be saved. It is back in the inbox.'
      : 'That could not be saved.';

    /** Adds the purchase to the card's counters of `day`, and says how to take it away again. */
    const addSpend = (card: CardInstance, cents: number) => {
      const counters = countersFor(card, day);
      const loggedAt = new Date().toISOString();
      const saved = cards.addSpend(card.id, counters, cents);
      const takeBack = async () => {
        const now = (await current(cards)).find((c) => c.id === card.id);
        if (!now) return;
        // A counter set from a statement since then has its own total: what was added to it is gone.
        const added = counters.filter((ref) => {
          const counter = readCounter(now, ref);
          return counter !== null && (counter.setAt === undefined || counter.setAt < loggedAt);
        });
        await cards.addSpend(card.id, added, -cents);
      };
      return { saved, takeBack };
    };

    /** Undo goes when the write is refused: it would take away what was never added. */
    const offerUndo = (message: string, saved: Promise<void>, onAction: () => unknown) => {
      const shown = toast.show({ message, action: { label: 'Undo', onAction } });
      saved.catch((error: unknown) => {
        toast.dismiss(shown);
        failed(notSaved)(error);
      });
    };
    const undoing = (takeBack: () => Promise<unknown>) => () =>
      takeBack().catch(failed('That could not be undone.'));

    return {
      credit: (state, purchaseCents) => {
        // Not `claims.log`, which keeps the server's answer to itself.
        const { event, saved } = ledger.append(
          draftClaim(state, {
            claimedOn: day,
            amountCents: creditUsed(state, purchaseCents),
            ...(purchaseCents ? { spend: spendApplied(state.card, day, purchaseCents) } : {}),
            ...(capture && { eventId: capture.eventId }),
          }),
        );
        capture?.onWritten(saved, 'claim');
        const amount = event.amountCents > 0 ? ` ${formatMoney(event.amountCents)}` : '';
        offerUndo(`Logged${amount} · ${state.benefit.name}`, saved, () => claims.undo(event));
        return true;
      },
      offer: (offer, card, purchaseCents) => {
        const { saved, takeBack } = addSpend(card, purchaseCents);
        const redeemed = purchaseCents >= offer.minSpendCents;
        const putBack = () => offers.patch(offer.id, { status: 'added', redeemedOn: null });
        if (redeemed) {
          offers
            .patch(offer.id, { status: 'redeemed', redeemedOn: day })
            .catch(failed('The offer could not be marked as redeemed.'));
          // Without its spend the purchase is not logged, so the offer is not used either.
          saved.catch(putBack).catch(failed('The offer could not be put back.'));
        }
        capture?.onWritten(saved, 'spend');
        const what = redeemed ? 'offer redeemed at' : 'spend at';
        offerUndo(
          `Logged ${formatMoney(purchaseCents)} · ${what} ${offer.merchant}`,
          saved,
          undoing(() => Promise.all([takeBack(), redeemed && putBack()])),
        );
      },
      spend: (card, purchaseCents) => {
        const { saved, takeBack } = addSpend(card, purchaseCents);
        capture?.onWritten(saved, 'spend');
        offerUndo(
          `Logged ${formatMoney(purchaseCents)} spend · ${card.label}`,
          saved,
          undoing(takeBack),
        );
      },
    };
  }, [cards, offers, ledger, claims, toast, day, capture]);
}
