import { useCallback } from 'react';
import { useToast } from '../ui/index.ts';

/** Says so when the store refuses a write. A write is never waited for: offline it resolves much later. */
export function useReport() {
  const toast = useToast();
  return useCallback(
    (saved: Promise<void>, failure = 'That could not be saved.') => {
      saved.catch((error: unknown) => {
        console.error(failure, error);
        toast.show({ message: failure });
      });
    },
    [toast],
  );
}

/** Puts the focus on the first field of `form` that has an error. `false`: there is none. */
export function focusFirstError(form: HTMLFormElement | null, errors: object): boolean {
  const first = [...(form?.elements ?? [])].find(
    (element) => (element.getAttribute('name') ?? '') in errors,
  );
  if (first instanceof HTMLElement) first.focus();
  return Object.keys(errors).length > 0;
}
