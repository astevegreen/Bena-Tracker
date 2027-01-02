// A value to carry into another app: shown in full, with a button that copies it.
import { useRef, type Ref } from 'react';
import { Button, Field, TextArea, TextInput, useToast } from '../ui/index.ts';

export function CopyField({
  label,
  what = label.toLowerCase(),
  hint,
  value,
  inputRef,
}: {
  label: string;
  /** Its name in the middle of a sentence. */
  what?: string;
  hint?: string;
  value: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const toast = useToast();
  const lines = value.split('\n').length;
  const box = useRef<HTMLDivElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.show({ message: `Copied the ${what}.` });
    } catch {
      // No clipboard here: select it, so that the device's own copy command works.
      box.current
        ?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
        ?.select();
      toast.show({ message: 'It couldn’t be copied. Select it and copy it yourself.' });
    }
  };

  return (
    <div ref={box} className="grid gap-2">
      <Field label={label} hint={hint}>
        {lines > 1 ? (
          <TextArea
            value={value}
            rows={lines}
            readOnly
            className="resize-none font-mono"
            onFocus={(event) => event.currentTarget.select()}
          />
        ) : (
          <TextInput
            ref={inputRef}
            value={value}
            readOnly
            className="font-mono"
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
      </Field>
      <Button size="sm" className="justify-self-start" onClick={() => void copy()}>
        Copy {what}
      </Button>
    </div>
  );
}
