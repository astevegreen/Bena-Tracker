// A capture being confirmed: what the phone sent, and the review that logs it under the capture's id.
import { useMemo } from 'react';
import type { Capture } from '../../shared/api/index.ts';
import type { IsoDate } from '../../shared/domain/index.ts';
import { formatDay } from '../../ledger-ui/index.ts';
import { formatMoney } from '../../ui/index.ts';
import { usePurchaseLogging, type CaptureLink } from './logging.ts';
import { PurchaseReview } from './purchase-review.tsx';

export function CaptureReview({
  capture,
  day,
  onWritten,
  onLogged,
}: {
  capture: Capture;
  day: IsoDate;
  onWritten: (id: string, ...written: Parameters<CaptureLink['onWritten']>) => void;
  onLogged: () => void;
}) {
  const { id } = capture;
  const link: CaptureLink = useMemo(
    () => ({ eventId: id, onWritten: (...written) => onWritten(id, ...written) }),
    [id, onWritten],
  );
  const logging = usePurchaseLogging(day, link);
  return (
    <div className="grid gap-3">
      <p className="wrap-break-word">
        <span className="font-semibold">{capture.merchant}</span>
        {' · '}
        <span className="tabular-nums">{formatMoney(capture.amountCents)}</span>
        {' · '}
        {formatDay(day)}
      </p>
      <PurchaseReview
        purchase={{
          merchant: capture.merchant,
          amountCents: capture.amountCents,
          cardHint: capture.card,
          day,
        }}
        logging={logging}
        onLogged={onLogged}
      />
    </div>
  );
}
