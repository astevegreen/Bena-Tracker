import { useId, useRef, useState, type SubmitEvent } from 'react';
import type { DiningSpot } from '../../shared/domain/index.ts';
import { Button, Field, Select, Sheet, TextInput } from '../../ui/index.ts';
import { PROGRAMMES } from './programmes.ts';
import { checkDraft, draftOf, type Draft, type DraftErrors } from './spots.ts';

export interface SpotFormProps {
  /** Absent: a new one. */
  spot?: DiningSpot | undefined;
  /** Fills a new spot's city. */
  city: string;
  /** `opened` is the form as it was before any typing. */
  onSave: (draft: Draft, opened: Draft) => void;
  onDelete?: (() => void) | undefined;
  onClose: () => void;
}

export function SpotForm({ spot, city, onSave, onDelete, onClose }: SpotFormProps) {
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // Kept from the first render: a change made elsewhere must not look like one of this form's.
  const [opened] = useState(() => draftOf(spot, city));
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

  const choices: { id: string; name: string }[] = [...PROGRAMMES, { id: 'other', name: 'Other' }];
  // One stored by another version stays as it is unless someone picks again.
  if (opened.program && !choices.some((choice) => choice.id === opened.program)) {
    choices.push({ id: opened.program, name: opened.program });
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={spot ? 'Edit spot' : 'Add spot'}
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
        {spot ? null : (
          <p className="text-sm text-ink-muted">Saving marks it as confirmed today.</p>
        )}
        <Field label="Restaurant" error={errors.name}>
          <TextInput {...bind('name')} autoComplete="off" />
        </Field>
        <Field label="City" error={errors.city}>
          <TextInput {...bind('city')} autoComplete="off" />
        </Field>
        <Field label="Programme" error={errors.program}>
          <Select {...bind('program')}>
            <option value="">Choose one</option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cuisine (optional)" error={errors.cuisine}>
          <TextInput {...bind('cuisine')} autoComplete="off" />
        </Field>
        <Field label="Link (optional)" error={errors.url}>
          <TextInput {...bind('url')} type="url" autoComplete="off" />
        </Field>
        <Field label="Notes (optional)" error={errors.notes}>
          <TextInput {...bind('notes')} autoComplete="off" />
        </Field>
      </form>
    </Sheet>
  );
}
