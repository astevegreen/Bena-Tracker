import { createContext, use, useId, useState, type ComponentPropsWithRef } from 'react';
import type { ReactNode } from 'react';
import type { Cents } from '../shared/domain/primitives.ts';
import { cx } from './cx.ts';
import { parseMoney } from './money-format.ts';

interface FieldWiring {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
}

const FieldContext = createContext<FieldWiring | null>(null);

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** The label beside the control instead of above it, for a `Switch`. */
  inline?: boolean;
  /** One control: `TextInput`, `TextArea`, `MoneyInput`, `Select` or `Switch`. */
  children: ReactNode;
}

export function Field({ label, hint, error, inline = false, children }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = cx(hintId, errorId) || undefined;

  return (
    <div
      className={cx(
        'grid gap-1.5',
        inline && 'grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5',
      )}
    >
      <label htmlFor={id} className="font-medium text-ink">
        {label}
      </label>
      <FieldContext value={{ id, describedBy, invalid: Boolean(error) }}>{children}</FieldContext>
      {hint ? (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface Wired {
  id?: string | undefined;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: ComponentPropsWithRef<'input'>['aria-invalid'];
}

function useWiring(props: Wired) {
  const field = use(FieldContext);
  return {
    id: field?.id ?? props.id,
    'aria-describedby': cx(props['aria-describedby'], field?.describedBy) || undefined,
    'aria-invalid': field?.invalid ? true : props['aria-invalid'],
  };
}

// 16px at least, or iOS zooms the page when the control takes focus.
const CONTROL =
  'min-h-11 w-full min-w-0 rounded-xl border border-line-strong bg-sunken px-3 text-base text-ink placeholder:text-ink-muted aria-invalid:border-danger disabled:opacity-50';

export type TextInputProps = ComponentPropsWithRef<'input'>;

export function TextInput({ type = 'text', className, ...props }: TextInputProps) {
  const wiring = useWiring(props);
  return <input {...props} {...wiring} type={type} className={cx(CONTROL, className)} />;
}

export type TextAreaProps = ComponentPropsWithRef<'textarea'>;

export function TextArea({ className, ...props }: TextAreaProps) {
  const wiring = useWiring(props);
  return <textarea {...props} {...wiring} className={cx(CONTROL, 'py-2', className)} />;
}

export type MoneyInputProps = Omit<
  ComponentPropsWithRef<'input'>,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'inputMode'
> & {
  value: Cents | null;
  /** `cents` is null while the text is empty or isn't an amount; `text` tells the two apart. */
  onChange: (cents: Cents | null, text: string) => void;
};

const moneyText = (cents: Cents | null) =>
  cents === null ? '' : (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);

export function MoneyInput({ value, onChange, className, ...props }: MoneyInputProps) {
  const wiring = useWiring(props);
  const [draft, setDraft] = useState(() => ({ seen: value, text: moneyText(value) }));

  // A new value from outside replaces the text, unless the text already says it ("42." stays as typed).
  if (value !== draft.seen) {
    const text = parseMoney(draft.text) === value ? draft.text : moneyText(value);
    setDraft({ seen: value, text });
  }

  return (
    <input
      autoComplete="off"
      {...props}
      {...wiring}
      type="text"
      inputMode="decimal"
      value={draft.text}
      onChange={(event) => {
        const text = event.target.value;
        setDraft({ seen: draft.seen, text });
        onChange(parseMoney(text), text);
      }}
      className={cx(CONTROL, 'tabular-nums', className)}
    />
  );
}

export type SelectProps = ComponentPropsWithRef<'select'>;

export function Select({ className, ...props }: SelectProps) {
  const wiring = useWiring(props);
  return <select {...props} {...wiring} className={cx(CONTROL, className)} />;
}

export type SwitchProps = Omit<
  ComponentPropsWithRef<'button'>,
  'onChange' | 'role' | 'aria-checked' | 'type' | 'children'
> & {
  checked: boolean;
  onChange: (checked: boolean) => void;
};

export function Switch({ checked, onChange, onClick, className, ...props }: SwitchProps) {
  const wiring = useWiring(props);
  return (
    <button
      {...props}
      {...wiring}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onChange(!checked);
      }}
      className={cx(
        'inline-flex min-h-11 w-12 shrink-0 items-center justify-self-start rounded-full',
        'enabled:cursor-pointer disabled:opacity-50',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          'flex h-7 w-12 items-center rounded-full border px-[3px]',
          checked
            ? 'justify-end border-accent bg-accent text-on-accent'
            : 'justify-start border-line-strong bg-sunken text-line-strong',
        )}
      >
        {/* Drawn with a border, not a background, so forced-colours mode keeps the thumb. */}
        <span className="size-5 rounded-full border-10 border-current" />
      </span>
    </button>
  );
}
