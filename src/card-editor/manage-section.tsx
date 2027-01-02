// Closing and reopening an account, changing it to another product, and deleting a record that holds nothing.
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { useCatalog, useRepository } from '../data/hooks.ts';
import { useLive } from '../data/live.ts';
import { formatDay } from '../ledger-ui/text.ts';
import type { CardInstance, CardTemplate, IsoDate, LedgerEvent } from '../shared/domain/index.ts';
import { Button, Field, Select, Sheet, TextInput, useToast } from '../ui/index.ts';
import { ConfirmSheet } from './confirm-sheet.tsx';
import {
  changeDayError,
  changePatch,
  closeDayError,
  closePatch,
  hasHistory,
  REOPEN,
  undoChangePatch,
} from './lifecycle.ts';
import { productName, products } from './products.ts';
import { focusFirstError, useReport } from './use-report.ts';

interface DaySheetProps {
  card: CardInstance;
  today: IsoDate;
  onClose: () => void;
}

function CloseCardSheet({ card, today, onClose }: DaySheetProps) {
  const repository = useRepository();
  const report = useReport();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [day, setDay] = useState(today);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const found = closeDayError(card, day, today);
    setError(found);
    if (focusFirstError(form.current, found ? { closedOn: found } : {})) return;
    report(repository.cards.patch(card.id, closePatch(day)));
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Close card"
      footer={
        <Button variant="primary" type="submit" form={formId} full>
          Mark closed
        </Button>
      }
    >
      <form ref={form} id={formId} onSubmit={submit} noValidate className="grid gap-4">
        <p>Its history stays, and it still counts toward 5/24.</p>
        <Field label="Closed on" error={error}>
          <TextInput
            name="closedOn"
            type="date"
            value={day}
            onChange={(event) => {
              setDay(event.target.value);
              setError(null);
            }}
          />
        </Field>
      </form>
    </Sheet>
  );
}

function ChangeProductSheet({
  card,
  today,
  onClose,
  choices,
}: DaySheetProps & { choices: readonly CardTemplate[] }) {
  const repository = useRepository();
  const report = useReport();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [templateId, setTemplateId] = useState('');
  const [day, setDay] = useState(today);
  const [errors, setErrors] = useState<{ templateId?: string; changedOn?: string }>({});

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (!templateId) found.templateId = 'Choose the card it became.';
    const dayError = changeDayError(card, day, today);
    if (dayError) found.changedOn = dayError;
    setErrors(found);
    if (focusFirstError(form.current, found)) return;
    report(repository.cards.patch(card.id, changePatch(card, templateId, day)));
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Change to another card"
      footer={
        <Button variant="primary" type="submit" form={formId} full>
          Save change
        </Button>
      }
    >
      <form ref={form} id={formId} onSubmit={submit} noValidate className="grid gap-4">
        <p>For a product change or downgrade: the account stays, with its opening date.</p>
        <Field label="Now this card" error={errors.templateId}>
          <Select
            name="templateId"
            value={templateId}
            onChange={(event) => {
              setTemplateId(event.target.value);
              setErrors(({ templateId: _, ...rest }) => rest);
            }}
          >
            <option value="">Choose a card</option>
            {choices.map((template) => (
              <option key={template.id} value={template.id}>
                {productName(template)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Changed on" error={errors.changedOn}>
          <TextInput
            name="changedOn"
            type="date"
            value={day}
            onChange={(event) => {
              setDay(event.target.value);
              setErrors(({ changedOn: _, ...rest }) => rest);
            }}
          />
        </Field>
      </form>
    </Sheet>
  );
}

const ALL_YEARS = ['0000-01-01', '9999-12-31'] as const;

/**
 * Whether anything is recorded against the card: `known` for what is on screen, `null` until it can be told, and
 * `now` asks the ledger again.
 */
function useHistory(card: CardInstance) {
  const repository = useRepository();
  const [events, setEvents] = useState<readonly LedgerEvent[] | null>(null);
  const vouchers = useLive(repository.vouchers).value;
  const offers = useLive(repository.offers).value;
  const enrollments = useLive(repository.enrollments).value;
  useEffect(() => {
    let active = true;
    repository.ledger.between(...ALL_YEARS).then(
      (all) => {
        if (active) setEvents(all);
      },
      // Without the ledger there is no telling, so nothing is offered for deletion.
      (error: unknown) => console.error('The ledger can’t be read.', error),
    );
    return () => {
      active = false;
    };
  }, [repository]);
  const linked = vouchers && offers && enrollments ? { vouchers, offers, enrollments } : null;
  return {
    known: events && linked ? hasHistory(card, events, linked) : null,
    now: async () =>
      !linked || hasHistory(card, await repository.ledger.between(...ALL_YEARS), linked),
  };
}

export interface ManageSectionProps {
  card: CardInstance;
  today: IsoDate;
  /** After the card is deleted. */
  onDeleted: () => void;
}

export function ManageSection({ card, today, onDeleted }: ManageSectionProps) {
  const catalog = useCatalog();
  const repository = useRepository();
  const report = useReport();
  const toast = useToast();
  const heading = useId();
  const history = useHistory(card);
  const [open, setOpen] = useState<'close' | 'change' | 'undo' | 'delete' | null>(null);
  const close = () => setOpen(null);

  const issuer = catalog.cards[card.templateId]?.issuerId;
  const choices = products(catalog).filter(
    (template) =>
      template.id !== card.templateId && (issuer === undefined || template.issuerId === issuer),
  );
  const undo = undoChangePatch(card);

  const remove = async () => {
    // Something may have been logged while the question was open.
    if (await history.now()) {
      toast.show({ message: 'Something is recorded on this card, so it was kept.' });
      close();
      return;
    }
    report(repository.cards.remove(card.id), 'That could not be deleted.');
    onDeleted();
  };

  return (
    <section aria-labelledby={heading} className="grid gap-2">
      <h2 id={heading} className="font-semibold">
        Account
      </h2>
      {card.previousTemplates?.length ? (
        <ul className="text-sm text-ink-muted">
          {card.previousTemplates
            .toSorted((a, b) => a.until.localeCompare(b.until))
            .map((past) => (
              <li key={`${past.templateId}-${past.until}`}>
                {productName(catalog.cards[past.templateId])} until {formatDay(past.until, today)}
              </li>
            ))}
        </ul>
      ) : null}
      {card.status === 'closed' ? (
        <p>{card.closedOn ? `Closed ${formatDay(card.closedOn, today)}` : 'Closed'}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {card.status === 'open' ? (
          <>
            <Button size="sm" onClick={() => setOpen('close')}>
              Close card
            </Button>
            {choices.length > 0 ? (
              <Button size="sm" onClick={() => setOpen('change')}>
                Change to another card
              </Button>
            ) : null}
          </>
        ) : (
          <Button size="sm" onClick={() => report(repository.cards.patch(card.id, REOPEN))}>
            Reopen card
          </Button>
        )}
        {undo ? (
          <Button size="sm" variant="quiet" onClick={() => setOpen('undo')}>
            Undo card change
          </Button>
        ) : null}
        {history.known === false ? (
          <Button size="sm" variant="danger" onClick={() => setOpen('delete')}>
            Delete card
          </Button>
        ) : null}
      </div>
      {history.known ? (
        <p className="text-sm text-ink-muted">
          Something is recorded on this card, so it can be closed but not deleted.
        </p>
      ) : null}
      {open === 'close' ? <CloseCardSheet card={card} today={today} onClose={close} /> : null}
      {open === 'change' ? (
        <ChangeProductSheet card={card} today={today} choices={choices} onClose={close} />
      ) : null}
      {open === 'undo' && undo ? (
        <ConfirmSheet
          title="Undo card change?"
          confirm="Undo change"
          onClose={close}
          onConfirm={() => {
            report(repository.cards.patch(card.id, undo));
            close();
          }}
        >
          The account goes back to being {productName(catalog.cards[undo.templateId ?? ''])}, as if
          the last change had not happened.
        </ConfirmSheet>
      ) : null}
      {open === 'delete' && history.known === false ? (
        <ConfirmSheet
          title="Delete card?"
          confirm="Delete card"
          onClose={close}
          onConfirm={() => {
            remove().catch(() => toast.show({ message: 'That could not be deleted.' }));
          }}
        >
          {card.label} is removed for everyone in the household. This can’t be undone. Close it
          instead if it was ever a real account.
        </ConfirmSheet>
      ) : null}
    </section>
  );
}
