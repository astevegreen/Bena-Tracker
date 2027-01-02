import { useId, useRef, useState, type SubmitEvent } from 'react';
import { BASE_CATEGORY } from '../../shared/domain/index.ts';
import type {
  CardInstance,
  CategoryId,
  IsoDate,
  SpendCategory,
  TargetedOffer,
} from '../../shared/domain/index.ts';
import { Button, ChipButton, ChipRow, Field, Sheet, TextInput } from '../../ui/index.ts';
import { checkDraft, draftOf, type Draft, type DraftErrors } from './offers.ts';

export interface OfferFormProps {
  /** Absent: a new one. */
  offer?: TargetedOffer | undefined;
  today: IsoDate;
  cards: readonly CardInstance[];
  categories: readonly SpendCategory[];
  /** `opened` is the form as it was before any typing. */
  onSave: (draft: Draft, opened: Draft) => void;
  onDelete?: (() => void) | undefined;
  onClose: () => void;
}

type TextKey = Exclude<keyof Draft, 'categoryIds' | 'cardInstanceId'>;

export function OfferForm(props: OfferFormProps) {
  const { offer, today, cards, categories, onSave, onDelete, onClose } = props;
  const formId = useId();
  const cardError = useId();
  const form = useRef<HTMLFormElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  // Kept from the first render: a change made elsewhere must not look like one of this form's.
  const [opened] = useState(() => draftOf(offer, cards));
  const [draft, setDraft] = useState(opened);
  const [errors, setErrors] = useState<DraftErrors>({});

  const bind = (key: TextKey) => ({
    name: key,
    value: draft[key],
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      setDraft((current) => ({ ...current, [key]: value }));
    },
  });

  const toggle = (id: CategoryId) => {
    setDraft((current) => ({
      ...current,
      categoryIds: current.categoryIds.includes(id)
        ? current.categoryIds.filter((other) => other !== id)
        : [...current.categoryIds, id],
    }));
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const found = checkDraft(draft, offer ? undefined : today);
    setErrors(found);
    if (Object.keys(found).length === 0) {
      onSave(draft, opened);
      return;
    }
    const first = [...(form.current?.elements ?? [])].find(
      (element) => (element.getAttribute('name') ?? '') in found,
    );
    // Unfolded for any error in it: what is wrong there must be seen, and a folded field can't take focus.
    if (more.current && (found.notes || found.categoryIds)) more.current.open = true;
    if (first instanceof HTMLElement) first.focus();
  };

  const offered = cards.filter(
    (card) => card.status === 'open' || card.id === opened.cardInstanceId,
  );
  // "Everything else" says nothing about where an offer applies.
  const pickable = categories.filter(
    ({ id }) => id !== BASE_CATEGORY || opened.categoryIds.includes(id),
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title={offer ? 'Edit offer' : 'Add offer'}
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
        <Field label="Merchant" error={errors.merchant}>
          <TextInput
            {...bind('merchant')}
            autoComplete="off"
            data-autofocus={offer ? undefined : ''}
          />
        </Field>
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Minimum spend" hint="Empty: any amount" error={errors.minSpend}>
            <TextInput {...bind('minSpend')} inputMode="decimal" autoComplete="off" />
          </Field>
          <Field label="Reward" hint="Dollars back" error={errors.reward}>
            <TextInput {...bind('reward')} inputMode="decimal" autoComplete="off" />
          </Field>
        </div>
        <Field label="Last day to use it" error={errors.expiresOn}>
          <TextInput {...bind('expiresOn')} type="date" />
        </Field>
        <fieldset
          // With no card to pick, the group itself is what an invalid form points to.
          {...(offered.length === 0 ? { name: 'cardInstanceId', tabIndex: -1 } : {})}
          aria-describedby={errors.cardInstanceId ? cardError : undefined}
        >
          <legend className="font-medium text-ink">Card</legend>
          {offered.length === 0 ? (
            <p id={cardError} className={errors.cardInstanceId ? 'text-danger' : 'text-ink-muted'}>
              There is no open card to add an offer to.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2 pt-1.5">
              {offered.map((card) => (
                <label
                  key={card.id}
                  className="relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-surface px-3.5 text-sm font-medium wrap-anywhere has-checked:border-accent has-checked:bg-accent has-checked:text-on-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
                >
                  <input
                    type="radio"
                    name="cardInstanceId"
                    value={card.id}
                    checked={draft.cardInstanceId === card.id}
                    aria-invalid={errors.cardInstanceId ? true : undefined}
                    onChange={() =>
                      setDraft((current) => ({ ...current, cardInstanceId: card.id }))
                    }
                    className="sr-only"
                  />
                  {card.status === 'open' ? card.label : `${card.label} (closed)`}
                </label>
              ))}
            </div>
          )}
          {errors.cardInstanceId && offered.length > 0 ? (
            <p id={cardError} className="pt-1.5 text-sm text-danger">
              {errors.cardInstanceId}
            </p>
          ) : null}
        </fieldset>
        <details ref={more}>
          <summary className="min-h-11 cursor-pointer content-center text-ink-muted">
            Categories and notes (optional)
          </summary>
          <div className="grid gap-4 pt-1">
            <div>
              <p className="text-sm text-ink-muted">
                With a category, “Which card?” can find this offer without the merchant’s name.
              </p>
              <ChipRow label="Categories">
                {pickable.map((category) => (
                  <ChipButton
                    key={category.id}
                    name="categoryIds"
                    pressed={draft.categoryIds.includes(category.id)}
                    onClick={() => toggle(category.id)}
                  >
                    {category.name}
                  </ChipButton>
                ))}
              </ChipRow>
              {errors.categoryIds ? (
                <p className="text-sm text-danger">{errors.categoryIds}</p>
              ) : null}
            </div>
            <Field label="Notes" hint="Leave out offer and promo codes." error={errors.notes}>
              <TextInput {...bind('notes')} autoComplete="off" />
            </Field>
          </div>
        </details>
      </form>
    </Sheet>
  );
}
