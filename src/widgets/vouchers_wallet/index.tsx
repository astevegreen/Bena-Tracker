import { useRef, useState } from 'react';
import { useCards, useMembers, useRepository, useToday } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import { newId } from '../../data/repository.ts';
import type { CardInstance, IsoDate, Member, Voucher } from '../../shared/domain/index.ts';
import { Button, Card, EmptyState, Sheet, Skeleton, useToast } from '../../ui/index.ts';
import { defineWidget } from '../types.ts';
import { VoucherForm } from './voucher-form.tsx';
import { VoucherRow } from './voucher-row.tsx';
import { detailsOf, patchOf, sortIntoPiles, type Draft } from './wallet.ts';

const TITLE = 'Vouchers';

/** The sheet that is open: the form for a new or an existing voucher, or the question before a delete. */
type Open = { form: Voucher | 'new' } | { confirm: Voucher } | null;

interface VoucherListProps {
  vouchers: readonly Voucher[];
  today: IsoDate;
  people: readonly Member[];
  cards: readonly CardInstance[];
  onEdit: (voucher: Voucher) => void;
  onRedeem: (voucher: Voucher) => void;
  onRestore: (voucher: Voucher) => void;
}

function VoucherList(props: VoucherListProps) {
  const { vouchers, today, people, cards, onEdit, onRedeem, onRestore } = props;
  return (
    <ul className="divide-y divide-line">
      {vouchers.map((voucher) => (
        <VoucherRow
          key={voucher.id}
          voucher={voucher}
          today={today}
          owner={people.find((person) => person.id === voucher.memberId)?.name}
          card={cards.find((card) => card.id === voucher.cardInstanceId)?.label}
          onEdit={() => onEdit(voucher)}
          onRedeem={() => onRedeem(voucher)}
          onRestore={() => onRestore(voucher)}
        />
      ))}
    </ul>
  );
}

function VouchersWallet() {
  const repository = useRepository();
  const vouchers = useLive(repository.vouchers);
  const members = useMembers();
  const cards = useCards();
  const today = useToday();
  const toast = useToast();
  const [open, setOpen] = useState<Open>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const parts = [vouchers, members, cards, today];
  if (parts.some((part) => part.status === 'error')) {
    return (
      <Card title={TITLE}>
        <EmptyState title="The vouchers can’t be read" />
      </Card>
    );
  }
  if (
    vouchers.status !== 'ready' ||
    members.status !== 'ready' ||
    cards.status !== 'ready' ||
    today.status !== 'ready'
  ) {
    return (
      <Card title={TITLE}>
        <Skeleton />
      </Card>
    );
  }

  const { active, done } = sortIntoPiles(vouchers.value, today.value);
  const people = members.value.toSorted((a, b) => a.order - b.order);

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
    const saved = editing
      ? repository.vouchers.patch(editing.id, patchOf(opened, draft))
      : repository.vouchers.put({ id: newId(), redeemed: false, ...detailsOf(draft) });
    report(saved, 'That could not be saved.');
    close();
  };

  const remove = (voucher: Voucher) => {
    report(repository.vouchers.remove(voucher.id), 'That could not be deleted.');
    close();
    refocus();
  };

  const restore = (id: string) =>
    repository.vouchers.patch(id, { redeemed: false, redeemedOn: null });

  const redeem = (voucher: Voucher) => {
    // One marked after its last day was used by then.
    const redeemedOn = voucher.expiresOn < today.value ? voucher.expiresOn : today.value;
    report(
      repository.vouchers.patch(voucher.id, { redeemed: true, redeemedOn }),
      'That could not be saved.',
    );
    toast.show({
      message: `Redeemed · ${voucher.description}`,
      action: { label: 'Undo', onAction: () => restore(voucher.id) },
    });
    refocus();
  };

  const listProps: Omit<VoucherListProps, 'vouchers'> = {
    today: today.value,
    people,
    cards: cards.value,
    onEdit: (voucher) => setOpen({ form: voucher }),
    onRedeem: redeem,
    onRestore: (voucher) => {
      report(restore(voucher.id), 'That could not be saved.');
      refocus();
    },
  };

  return (
    <Card
      title={TITLE}
      action={
        <Button ref={addButton} size="sm" onClick={() => setOpen({ form: 'new' })}>
          Add voucher
        </Button>
      }
    >
      {active.length > 0 ? (
        <VoucherList vouchers={active} {...listProps} />
      ) : (
        <EmptyState title="No active vouchers">
          Free nights, companion tickets and travel credits can be kept here.
        </EmptyState>
      )}
      {done.length > 0 ? (
        <details className="border-t border-line">
          <summary className="min-h-11 cursor-pointer content-center text-ink-muted">
            Redeemed and expired ({done.length})
          </summary>
          <VoucherList vouchers={done} {...listProps} />
        </details>
      ) : null}
      {open && 'form' in open ? (
        <VoucherForm
          voucher={open.form === 'new' ? undefined : open.form}
          today={today.value}
          members={people}
          cards={cards.value}
          onSave={save}
          onDelete={
            open.form === 'new' ? undefined : () => setOpen({ confirm: open.form as Voucher })
          }
          onClose={close}
        />
      ) : null}
      {open && 'confirm' in open ? (
        <Sheet
          open
          onClose={close}
          title="Delete voucher?"
          footer={
            <div className="flex justify-end gap-2">
              <Button onClick={close} data-autofocus="">
                Keep it
              </Button>
              <Button variant="danger" onClick={() => remove(open.confirm)}>
                Delete voucher
              </Button>
            </div>
          }
        >
          <p>
            {open.confirm.description}, {open.confirm.program}, is removed for everyone in the
            household. This can’t be undone.
          </p>
        </Sheet>
      ) : null}
    </Card>
  );
}

export default defineWidget({
  id: 'vouchers_wallet',
  order: 100,
  title: TITLE,
  Component: VouchersWallet,
});
