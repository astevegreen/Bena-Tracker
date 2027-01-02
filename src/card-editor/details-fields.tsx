// The form for a card's own details, both when adding one and when editing one.
import type { CardTemplate, Member } from '../shared/domain/index.ts';
import { Field, formatMoney, Select, Switch, TextInput } from '../ui/index.ts';
import { LABEL_MAX, NO_DIGITS, NO_NUMBERS, type Details, type DetailsErrors } from './details.ts';
import { SwitchList } from './member-switches.tsx';
import { productName } from './products.ts';

export interface DetailsFieldsProps {
  draft: Details;
  errors: DetailsErrors;
  members: readonly Member[];
  /** Set only for a new card: an existing one changes its product with a date, elsewhere. */
  choices?: readonly CardTemplate[];
  /** The product of the card, when the catalog has it. */
  template: CardTemplate | undefined;
  /** The household's own setting. */
  householdWaived: boolean;
  onChange: <K extends keyof Details>(key: K, value: Details[K]) => void;
}

export const feeIsWaived = (draft: Pick<Details, 'feeWaived'>, householdWaived: boolean) =>
  draft.feeWaived === '' ? householdWaived : draft.feeWaived === 'yes';

/** What the card costs, when any of it is paid. */
export function feeText(template: CardTemplate, waived: boolean): string | null {
  if (waived) return null;
  const { annualFeeCents, authorizedUserFeeCents } = template;
  const added = authorizedUserFeeCents
    ? ` · ${formatMoney(authorizedUserFeeCents)} for each added authorized user`
    : '';
  return `${formatMoney(annualFeeCents)} annual fee${added}`;
}

function ProductOptions({ choices }: { choices: readonly CardTemplate[] }) {
  const issuers = [...new Set(choices.map((template) => template.issuerName))].toSorted();
  return issuers.map((issuer) => (
    <optgroup key={issuer} label={issuer}>
      {choices
        .filter((template) => template.issuerName === issuer)
        .map((template) => (
          <option key={template.id} value={template.id}>
            {productName(template)}
          </option>
        ))}
    </optgroup>
  ));
}

export function DetailsFields(props: DetailsFieldsProps) {
  const { draft, errors, members, choices, template, householdWaived, onChange } = props;
  const text = (key: 'label' | 'openDate' | 'renewalDate' | 'notes') => ({
    name: key,
    value: draft[key],
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => onChange(key, event.target.value),
  });
  const others = members.filter((member) => member.id !== draft.cardholderId);
  const waived = feeIsWaived(draft, householdWaived);
  const fee = template ? feeText(template, waived) : null;

  return (
    <>
      {choices ? (
        <Field label="Card" hint={fee} error={errors.templateId}>
          <Select
            name="templateId"
            value={draft.templateId}
            onChange={(event) => onChange('templateId', event.target.value)}
          >
            <option value="">Choose a card</option>
            <ProductOptions choices={choices} />
          </Select>
        </Field>
      ) : null}
      <Field label="Short name" hint={NO_DIGITS} error={errors.label}>
        <TextInput {...text('label')} maxLength={LABEL_MAX + 10} />
      </Field>
      <Field label="Cardholder" hint="Whose account it is." error={errors.cardholderId}>
        <Select
          name="cardholderId"
          value={draft.cardholderId}
          onChange={(event) => onChange('cardholderId', event.target.value)}
        >
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </Select>
      </Field>
      <SwitchList
        legend="Carried by"
        hint="Their cards come first in “Which card?”."
        options={members}
        chosen={draft.carriedBy}
        onChange={(chosen) => onChange('carriedBy', chosen)}
      />
      {others.length > 0 ? (
        <SwitchList
          legend="Also gets per-person benefits"
          hint="Added as a paid authorized user. The account counts toward their 5/24 too."
          options={others}
          chosen={draft.others}
          onChange={(chosen) => onChange('others', chosen)}
        />
      ) : null}
      <Field
        label="Authorized user"
        hint="The cardholder was added to someone else’s account, outside this household."
        inline
      >
        <Switch
          checked={draft.isAuthorizedUser}
          onChange={(checked) => onChange('isAuthorizedUser', checked)}
        />
      </Field>
      <Field label="Opened" error={errors.openDate}>
        <TextInput {...text('openDate')} type="date" />
      </Field>
      <Field
        label="Renewal date"
        hint="Any one of them: the card’s year starts on this day each year."
        error={errors.renewalDate}
      >
        <TextInput {...text('renewalDate')} type="date" />
      </Field>
      <Field label="Fee waived">
        <Select
          name="feeWaived"
          value={draft.feeWaived}
          onChange={(event) => onChange('feeWaived', event.target.value as Details['feeWaived'])}
        >
          <option value="">As the household setting ({householdWaived ? 'yes' : 'no'})</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </Select>
      </Field>
      <Field label="Notes (optional)" hint={NO_NUMBERS} error={errors.notes}>
        <TextInput {...text('notes')} />
      </Field>
    </>
  );
}
