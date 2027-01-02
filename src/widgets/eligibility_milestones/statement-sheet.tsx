// "Update from statement": sets a spend counter to what a statement says.
import { useId, useRef, useState, type SubmitEvent } from 'react';
import { focusFirstError, useReport } from '../../card-editor/use-report.ts';
import { useRepository } from '../../data/hooks.ts';
import { formatDay } from '../../ledger-ui/text.ts';
import type { IsoDate } from '../../shared/domain/index.ts';
import { isIsoDate } from '../../shared/periods/dates.ts';
import {
  Button,
  Field,
  formatMoney,
  parseMoney,
  Sheet,
  TextInput,
  useToast,
} from '../../ui/index.ts';
import type { SpendGoal } from './goals.ts';

interface Errors {
  total?: string;
  asOf?: string;
  since?: string;
}

export interface StatementSheetProps {
  goal: SpendGoal;
  today: IsoDate;
  onClose: () => void;
}

export function StatementSheet({ goal, today, onClose }: StatementSheetProps) {
  const repository = useRepository();
  const report = useReport();
  const toast = useToast();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [total, setTotal] = useState('');
  const [asOf, setAsOf] = useState(today);
  const [since, setSince] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const found: Errors = {};
    const cents = parseMoney(total);
    const extra = since.trim() ? parseMoney(since) : 0;
    if (cents === null) found.total = 'Enter the amount, such as 1250.40.';
    if (!isIsoDate(asOf) || asOf > today) found.asOf = 'Enter the statement’s day.';
    else if (asOf < goal.countsFrom) {
      found.asOf = `Use a statement from ${formatDay(goal.countsFrom)} or later.`;
    }
    if (extra === null) found.since = 'Enter an amount, or leave it empty.';
    setErrors(found);
    if (focusFirstError(form.current, found) || cents === null || extra === null) return;
    report(repository.cards.calibrateSpend(goal.card.id, goal.counter, cents + extra, asOf));
    toast.show({ message: `Updated ${goal.card.label}` });
    onClose();
  };

  const change = (key: keyof Errors, set: (value: string) => void) => ({
    name: key,
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => {
      set(event.target.value);
      setErrors(({ [key]: _, ...rest }) => rest);
    },
  });

  return (
    <Sheet
      open
      onClose={onClose}
      title="Update from statement"
      footer={
        <Button variant="primary" type="submit" form={formId} full>
          Save figure
        </Button>
      }
    >
      <form ref={form} id={formId} onSubmit={submit} noValidate className="grid gap-4">
        <p>
          {goal.card.label} · {goal.name}. Now {formatMoney(goal.spentCents)}
          {goal.asOf ? ` as of ${formatDay(goal.asOf, today)}` : ', logged so far'}.
        </p>
        <p className="text-sm text-ink-muted">
          This replaces the figure. Purchases logged in the app so far count as part of the
          statement’s total, so add below any after its day that it doesn’t show.
        </p>
        <Field label="Total on the statement" error={errors.total}>
          <TextInput
            {...change('total', setTotal)}
            value={total}
            inputMode="decimal"
            data-autofocus=""
          />
        </Field>
        <Field label="Statement day" error={errors.asOf}>
          <TextInput {...change('asOf', setAsOf)} value={asOf} type="date" />
        </Field>
        <Field label="Spent after that day (optional)" error={errors.since}>
          <TextInput {...change('since', setSince)} value={since} inputMode="decimal" />
        </Field>
      </form>
    </Sheet>
  );
}
