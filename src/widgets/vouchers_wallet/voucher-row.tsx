import type { IsoDate, Voucher } from '../../shared/domain/index.ts';
import { Button, Money } from '../../ui/index.ts';
import { formatDay, KINDS } from './wallet.ts';

export interface VoucherRowProps {
  voucher: Voucher;
  today: IsoDate;
  /** Whose it is, and the card it came with, where known. */
  owner: string | undefined;
  card: string | undefined;
  onRedeem: () => void;
  onRestore: () => void;
  onEdit: () => void;
}

function whenText({ redeemed, redeemedOn, expiresOn }: Voucher, today: IsoDate): string {
  if (redeemed) return redeemedOn ? `Redeemed ${formatDay(redeemedOn)}` : 'Redeemed';
  return expiresOn < today ? `Expired ${formatDay(expiresOn)}` : `Use by ${formatDay(expiresOn)}`;
}

export function VoucherRow(props: VoucherRowProps) {
  const { voucher, today, owner, card, onRedeem, onRestore, onEdit } = props;
  const name = `${voucher.description}, ${voucher.program}`;
  return (
    <li className="grid gap-1 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 wrap-break-word">
          <p className="font-medium">{voucher.description}</p>
          <p className="text-sm text-ink-muted">
            {[voucher.program, KINDS[voucher.kind], owner, card].filter(Boolean).join(' · ')}
          </p>
          <p className="text-sm">{whenText(voucher, today)}</p>
          {voucher.notes ? <p className="text-sm text-ink-muted">{voucher.notes}</p> : null}
        </div>
        {voucher.valueCents === undefined ? null : (
          <Money cents={voucher.valueCents} className="font-medium" />
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2 py-1">
        <Button variant="quiet" size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>
          Edit
        </Button>
        {voucher.redeemed ? (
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
