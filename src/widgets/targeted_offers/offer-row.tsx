import type { CardInstance, IsoDate, TargetedOffer } from '../../shared/domain/index.ts';
import { Button } from '../../ui/index.ts';
import { formatDay, rewardText } from './offers.ts';

export interface OfferRowProps {
  offer: TargetedOffer;
  today: IsoDate;
  /** Absent: the household no longer has it. */
  card: CardInstance | undefined;
  onRedeem: () => void;
  onRestore: () => void;
  onEdit: () => void;
}

function whenText({ status, redeemedOn, expiresOn }: TargetedOffer, today: IsoDate): string {
  if (status === 'redeemed') {
    return redeemedOn ? `Redeemed ${formatDay(redeemedOn)}` : 'Redeemed';
  }
  return expiresOn < today ? `Expired ${formatDay(expiresOn)}` : `Use by ${formatDay(expiresOn)}`;
}

function cardText(card: CardInstance | undefined): string {
  if (!card) return 'Card removed';
  return card.status === 'open' ? card.label : `${card.label} (closed)`;
}

export function OfferRow({ offer, today, card, onRedeem, onRestore, onEdit }: OfferRowProps) {
  const name = `${offer.merchant}, ${rewardText(offer)}`;
  return (
    <li className="grid gap-1 py-3">
      <div className="min-w-0 wrap-break-word">
        <p className="font-medium">{offer.merchant}</p>
        <p className="tabular-nums">{rewardText(offer)}</p>
        <p className="text-sm text-ink-muted">{cardText(card)}</p>
        <p className="text-sm">{whenText(offer, today)}</p>
        {offer.notes ? <p className="text-sm text-ink-muted">{offer.notes}</p> : null}
      </div>
      <div className="flex flex-wrap justify-end gap-2 py-1">
        <Button variant="quiet" size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>
          Edit
        </Button>
        {offer.status === 'redeemed' ? (
          <Button size="sm" aria-label={`Mark ${name} not redeemed`} onClick={onRestore}>
            Not redeemed
          </Button>
        ) : (
          <Button size="sm" aria-label={`Mark ${name} redeemed`} onClick={onRedeem}>
            Mark redeemed
          </Button>
        )}
      </div>
    </li>
  );
}
