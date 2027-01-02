import { useId, type ReactNode } from 'react';
import { Field, Switch } from '../ui/index.ts';

export interface SwitchListProps {
  legend: ReactNode;
  hint?: ReactNode;
  options: readonly { id: string; name: string }[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
  /** The most that can be on. Absent: any number. */
  max?: number;
}

/** Several yes-or-no choices under one heading: which members, or which categories. */
export function SwitchList({ legend, hint, options, chosen, onChange, max }: SwitchListProps) {
  const hintId = useId();
  const full = max !== undefined && chosen.length >= max;
  return (
    <fieldset className="grid gap-1" aria-describedby={hint ? hintId : undefined}>
      <legend className="font-medium">{legend}</legend>
      {hint ? (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
      {options.map(({ id, name }) => {
        const on = chosen.includes(id);
        return (
          <Field key={id} label={<span className="font-normal">{name}</span>} inline>
            <Switch
              checked={on}
              disabled={!on && full}
              onChange={(checked) =>
                onChange(checked ? [...chosen, id] : chosen.filter((other) => other !== id))
              }
            />
          </Field>
        );
      })}
    </fieldset>
  );
}
