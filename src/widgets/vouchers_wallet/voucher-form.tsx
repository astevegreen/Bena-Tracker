import { useId, useRef, useState, type SubmitEvent } from 'react';
import type { CardInstance, IsoDate, Member, Voucher } from '../../shared/domain/index.ts';
import { Button, Field, Select, Sheet, TextInput } from '../../ui/index.ts';
import { checkDraft, draftOf, KINDS, type Draft, type DraftErrors } from './wallet.ts';

export interface VoucherFormProps {
  /** Absent: a new one. */
  voucher?: Voucher | undefined;
  today: IsoDate;
  members: readonly Member[];
  cards: readonly CardInstance[];
  /** `opened` is the form as it was before any typing. */
  onSave: (draft: Draft, opened: Draft) => void;
  onDelete?: (() => void) | undefined;
  onClose: () => void;
}

const NO_CODES = 'Leave out redemption codes and certificate numbers.';

export function VoucherForm(props: VoucherFormProps) {
  const { voucher, today, members, cards, onSave, onDelete, onClose } = props;
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // Kept from the first render: a change made elsewhere must not look like one of this form's.
  const [opened] = useState(() => draftOf(voucher, today));
  const [draft, setDraft] = useState(opened);
  const [errors, setErrors] = useState<DraftErrors>({});

  const bind = (key: keyof Draft) => ({
    name: key,
    value: draft[key],
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      setDraft((current) => ({ ...current, [key]: value }));
    },
  });

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const found = checkDraft(draft);
    setErrors(found);
    const first = [...(form.current?.elements ?? [])].find(
      (element) => (element.getAttribute('name') ?? '') in found,
    );
    if (first instanceof HTMLElement) first.focus();
    else onSave(draft, opened);
  };

  const offered = cards.filter(
    (card) => card.status === 'open' || card.id === opened.cardInstanceId,
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title={voucher ? 'Edit voucher' : 'Add voucher'}
      footer={
        <div className="flex gap-2">
          {onDelete ? (
            <Button variant="danger" onClick={onDelete}>
              Delete
            </Button>
          ) : null}
          <Button variant="primary" type="submit" form={formId} className="ml-auto">
            Save
          </Button>
        </div>
      }
    >
      <form ref={form} id={formId} onSubmit={submit} noValidate className="grid gap-4">
        <Field label="Kind">
          <Select {...bind('kind')}>
            {Object.entries(KINDS).map(([kind, name]) => (
              <option key={kind} value={kind}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Issued by" hint="An airline, hotel or card programme" error={errors.program}>
          <TextInput {...bind('program')} autoComplete="off" />
        </Field>
        <Field label="Description" hint={NO_CODES} error={errors.description}>
          <TextInput {...bind('description')} autoComplete="off" />
        </Field>
        <Field
          label="Dollar value (optional)"
          hint="Leave empty if it has none, such as a free night."
          error={errors.value}
        >
          <TextInput {...bind('value')} inputMode="decimal" autoComplete="off" />
        </Field>
        <Field label="Issued on" error={errors.issuedOn}>
          <TextInput {...bind('issuedOn')} type="date" />
        </Field>
        <Field label="Last day to use it" error={errors.expiresOn}>
          <TextInput {...bind('expiresOn')} type="date" />
        </Field>
        <Field label="Whose">
          <Select {...bind('memberId')}>
            <option value="">The household</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Card (optional)">
          <Select {...bind('cardInstanceId')}>
            <option value="">No card</option>
            {offered.map((card) => (
              <option key={card.id} value={card.id}>
                {card.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notes (optional)" hint={NO_CODES}>
          <TextInput {...bind('notes')} autoComplete="off" />
        </Field>
      </form>
    </Sheet>
  );
}
