import { useRef, useState, type SubmitEvent } from 'react';
import { Button, Field, TextInput } from '../../../ui/index.ts';
import { useTextDraft } from '../household/draft.ts';
import { TAB_LABEL_MAX } from './operations.ts';

export interface TabNameProps {
  /** Where the tab comes, from 1. */
  place: number;
  label: string;
  onRename: (label: string) => void;
}

export function TabName({ place, label, onRename }: TabNameProps) {
  const name = useTextDraft(label);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (name.value.trim() === '') {
      setError('Enter a name for the tab.');
      input.current?.focus();
      return;
    }
    if (name.changed !== null) onRename(name.changed);
    name.reset();
    // The button that was tapped goes away.
    input.current?.focus();
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-2">
      <Field label={`Name of tab ${place}`} error={error}>
        <TextInput
          ref={input}
          value={name.value}
          onChange={(event) => {
            setError(undefined);
            name.set(event.target.value);
          }}
          maxLength={TAB_LABEL_MAX}
          autoComplete="off"
        />
      </Field>
      {name.changed !== null ? (
        <Button type="submit" size="sm" variant="primary" className="justify-self-start">
          Save name
        </Button>
      ) : null}
    </form>
  );
}
