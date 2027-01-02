import { useId, useRef, useState, type SubmitEvent } from 'react';
import { useRepository } from '../data/hooks.ts';
import { formatDay } from '../ledger-ui/text.ts';
import type { CardInstance, IsoDate } from '../shared/domain/index.ts';
import { Button, Field, formatMoney, parseMoney, Sheet, TextInput } from '../ui/index.ts';
import {
  bonusDraft,
  bonusPatch,
  checkBonus,
  newBonus,
  type BonusDraft,
  type BonusEdits,
  type BonusErrors,
} from './bonus-form.ts';
import { ConfirmSheet } from './confirm-sheet.tsx';
import { NO_NUMBERS } from './details.ts';
import { focusFirstError, useReport } from './use-report.ts';

interface BonusSheetProps {
  card: CardInstance;
  today: IsoDate;
  adding: boolean;
  onClose: () => void;
}

function BonusSheet({ card, today, adding, onClose }: BonusSheetProps) {
  const repository = useRepository();
  const report = useReport();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [edits, setEdits] = useState<BonusEdits>({});
  const [errors, setErrors] = useState<BonusErrors>({});
  const base = bonusDraft(card);
  const draft = { ...base, ...edits };

  const bind = (key: keyof BonusDraft) => ({
    name: key,
    value: draft[key],
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      // A field put back to what it is now is not a change.
      setEdits(({ [key]: _, ...rest }) => (value === base[key] ? rest : { ...rest, [key]: value }));
      setErrors(({ [key]: _, ...rest }) => rest);
    },
  });

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const found = checkBonus(draft, card, today, adding);
    setErrors(found);
    if (focusFirstError(form.current, found)) return;
    if (!adding) {
      const patch = bonusPatch(card, edits);
      if (Object.keys(patch).length > 0) {
        report(repository.cards.patchSignupBonus(card.id, patch));
      }
    } else if (card.signupBonus) {
      // Someone else added one while this form was open: adding would replace it.
      report(
        Promise.reject(new Error('The card already has a bonus.')),
        'This card already has a bonus. Edit that one.',
      );
    } else {
      report(repository.cards.patch(card.id, { signupBonus: newBonus(draft) }));
      const spent = parseMoney(draft.spent);
      if (spent) {
        report(
          repository.cards.calibrateSpend(card.id, { kind: 'signup_bonus' }, spent, draft.asOf),
        );
      }
    }
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={adding ? 'Add sign-up bonus' : 'Edit sign-up bonus'}
      footer={
        <Button variant="primary" type="submit" form={formId} full>
          Save bonus
        </Button>
      }
    >
      <form ref={form} id={formId} onSubmit={submit} noValidate className="grid gap-4">
        <Field label="Spend needed" error={errors.target}>
          <TextInput {...bind('target')} inputMode="decimal" />
        </Field>
        <Field label="Last day to spend it" error={errors.deadline}>
          <TextInput {...bind('deadline')} type="date" />
        </Field>
        <Field label="What it pays (optional)" hint={NO_NUMBERS} error={errors.reward}>
          <TextInput {...bind('reward')} />
        </Field>
        {adding ? (
          <>
            <Field
              label="Spent so far (optional)"
              hint="Everything since the card was opened."
              error={errors.spent}
            >
              <TextInput {...bind('spent')} inputMode="decimal" />
            </Field>
            <Field label="As of" hint="The statement day that figure is from." error={errors.asOf}>
              <TextInput {...bind('asOf')} type="date" />
            </Field>
          </>
        ) : null}
      </form>
    </Sheet>
  );
}

export function BonusSection({ card, today }: { card: CardInstance; today: IsoDate }) {
  const repository = useRepository();
  const report = useReport();
  const heading = useId();
  const [open, setOpen] = useState<'add' | 'edit' | 'remove' | null>(null);
  const bonus = card.signupBonus;
  const close = () => setOpen(null);

  return (
    <section aria-labelledby={heading} className="grid gap-2">
      <h2 id={heading} className="font-semibold">
        Sign-up bonus
      </h2>
      {bonus ? (
        <>
          <p>
            {formatMoney(bonus.spend.cents)} of {formatMoney(bonus.targetCents)}{' '}
            {bonus.spend.asOf ? `as of ${formatDay(bonus.spend.asOf, today)}` : 'logged so far'}
            {' · '}
            {bonus.completed ? 'Marked earned' : `by ${formatDay(bonus.deadline, today)}`}
            {bonus.reward ? ` · ${bonus.reward}` : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setOpen('edit')}>
              Edit bonus
            </Button>
            <Button
              size="sm"
              onClick={() =>
                report(repository.cards.patchSignupBonus(card.id, { completed: !bonus.completed }))
              }
            >
              {bonus.completed ? 'Mark not earned' : 'Mark earned'}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setOpen('remove')}>
              Remove bonus
            </Button>
          </div>
        </>
      ) : (
        <div>
          <Button size="sm" onClick={() => setOpen('add')}>
            Add sign-up bonus
          </Button>
        </div>
      )}
      {open === 'add' || open === 'edit' ? (
        <BonusSheet card={card} today={today} adding={open === 'add'} onClose={close} />
      ) : null}
      {open === 'remove' ? (
        <ConfirmSheet
          title="Remove bonus?"
          confirm="Remove"
          onClose={close}
          onConfirm={() => {
            report(repository.cards.patch(card.id, { signupBonus: null }));
            close();
          }}
        >
          Its target and spend are removed for everyone in the household.
        </ConfirmSheet>
      ) : null}
    </section>
  );
}
