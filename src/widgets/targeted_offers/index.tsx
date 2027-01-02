import { useRef, useState } from 'react';
import { useCards, useCatalog, useRepository, useToday } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import { newId } from '../../data/repository.ts';
import type { CardInstance, IsoDate, TargetedOffer } from '../../shared/domain/index.ts';
import { Button, Card, EmptyState, Sheet, Skeleton, useToast } from '../../ui/index.ts';
import { defineWidget } from '../types.ts';
import { OfferForm } from './offer-form.tsx';
import { OfferRow } from './offer-row.tsx';
import { detailsOf, patchOf, rewardText, sortIntoPiles, type Draft } from './offers.ts';

const TITLE = 'Offers';

/** The sheet that is open: the form for a new or an existing offer, or the question before a delete. */
type Open = { form: TargetedOffer | 'new' } | { confirm: TargetedOffer } | null;

interface OfferListProps {
  offers: readonly TargetedOffer[];
  today: IsoDate;
  cards: readonly CardInstance[];
  onEdit: (offer: TargetedOffer) => void;
  onRedeem: (offer: TargetedOffer) => void;
  onRestore: (offer: TargetedOffer) => void;
}

function OfferList({ offers, today, cards, onEdit, onRedeem, onRestore }: OfferListProps) {
  return (
    <ul className="divide-y divide-line">
      {offers.map((offer) => (
        <OfferRow
          key={offer.id}
          offer={offer}
          today={today}
          card={cards.find((card) => card.id === offer.cardInstanceId)}
          onEdit={() => onEdit(offer)}
          onRedeem={() => onRedeem(offer)}
          onRestore={() => onRestore(offer)}
        />
      ))}
    </ul>
  );
}

function TargetedOffers() {
  const repository = useRepository();
  const catalog = useCatalog();
  const offers = useLive(repository.offers);
  const cards = useCards();
  const today = useToday();
  const toast = useToast();
  const [open, setOpen] = useState<Open>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  if ([offers, cards, today].some((part) => part.status === 'error')) {
    return (
      <Card title={TITLE}>
        <EmptyState title="The offers can’t be read" />
      </Card>
    );
  }
  if (offers.status !== 'ready' || cards.status !== 'ready' || today.status !== 'ready') {
    return (
      <Card title={TITLE}>
        <Skeleton />
      </Card>
    );
  }

  const { active, redeemed, expired } = sortIntoPiles(offers.value, today.value);
  const done = [...redeemed, ...expired];
  const doneCounts = [
    redeemed.length > 0 ? `Redeemed (${redeemed.length})` : '',
    expired.length > 0 ? `Expired (${expired.length})` : '',
  ];

  const report = (saved: Promise<void>, failure: string) => {
    saved.catch(() => toast.show({ message: failure }));
  };
  // What held the focus is about to leave its place.
  const refocus = () => {
    setTimeout(() => addButton.current?.focus({ preventScroll: true }));
  };
  const close = () => setOpen(null);

  const save = (draft: Draft, opened: Draft) => {
    const editing = open && 'form' in open && open.form !== 'new' ? open.form : null;
    close();
    const changes = editing ? patchOf(opened, draft) : {};
    // Saved as it was: nothing to write.
    if (editing && Object.keys(changes).length === 0) return;
    const saved = editing
      ? repository.offers.patch(editing.id, changes)
      : repository.offers.put({ id: newId(), status: 'added', ...detailsOf(draft) });
    report(saved, 'That could not be saved.');
  };

  const remove = (offer: TargetedOffer) => {
    report(repository.offers.remove(offer.id), 'That could not be deleted.');
    close();
    refocus();
  };

  const restore = (id: string) => {
    report(
      repository.offers.patch(id, { status: 'added', redeemedOn: null }),
      'That could not be saved.',
    );
  };

  // The mark only: a purchase and its spend are logged from "Which card?".
  const redeem = (offer: TargetedOffer) => {
    // One marked after its last day was used by then.
    const redeemedOn = offer.expiresOn < today.value ? offer.expiresOn : today.value;
    report(
      repository.offers.patch(offer.id, { status: 'redeemed', redeemedOn }),
      'That could not be saved.',
    );
    toast.show({
      message: `Redeemed · ${offer.merchant}`,
      action: { label: 'Undo', onAction: () => restore(offer.id) },
    });
    refocus();
  };

  const listProps: Omit<OfferListProps, 'offers'> = {
    today: today.value,
    cards: cards.value,
    onEdit: (offer) => setOpen({ form: offer }),
    onRedeem: redeem,
    onRestore: (offer) => {
      restore(offer.id);
      refocus();
    },
  };

  return (
    <Card
      title={TITLE}
      action={
        <Button ref={addButton} size="sm" onClick={() => setOpen({ form: 'new' })}>
          Add offer
        </Button>
      }
    >
      {active.length > 0 ? (
        <OfferList offers={active} {...listProps} />
      ) : (
        <EmptyState title="No active offers">
          Merchant offers added to a card can be kept here.
        </EmptyState>
      )}
      {done.length > 0 ? (
        <details className="border-t border-line">
          <summary className="min-h-11 cursor-pointer content-center text-ink-muted">
            {doneCounts.filter(Boolean).join(' · ')}
          </summary>
          <OfferList offers={done} {...listProps} />
        </details>
      ) : null}
      {open && 'form' in open ? (
        <OfferForm
          offer={open.form === 'new' ? undefined : open.form}
          today={today.value}
          cards={cards.value}
          categories={Object.values(catalog.categories).toSorted((a, b) => a.order - b.order)}
          onSave={save}
          onDelete={
            open.form === 'new' ? undefined : () => setOpen({ confirm: open.form as TargetedOffer })
          }
          onClose={close}
        />
      ) : null}
      {open && 'confirm' in open ? (
        <Sheet
          open
          onClose={close}
          title="Delete offer?"
          footer={
            <div className="flex justify-end gap-2">
              <Button onClick={close} data-autofocus="">
                Keep it
              </Button>
              <Button variant="danger" onClick={() => remove(open.confirm)}>
                Delete offer
              </Button>
            </div>
          }
        >
          <p>
            {open.confirm.merchant}, {rewardText(open.confirm)}, is removed for everyone in the
            household. This can’t be undone.
          </p>
        </Sheet>
      ) : null}
    </Card>
  );
}

export default defineWidget({
  id: 'targeted_offers',
  order: 70,
  title: TITLE,
  Component: TargetedOffers,
});
