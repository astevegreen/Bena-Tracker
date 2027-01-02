// What the member's calendar feed holds. Their own preferences, which the server reads when it builds the feed.
import { useId } from 'react';
import { usePreferences, useRepository } from '../../../data/hooks.ts';
import type { CalendarPreferences } from '../../../shared/domain/index.ts';
import { Field, Skeleton, Switch, useToast } from '../../../ui/index.ts';

const CHOICES: { key: keyof CalendarPreferences; label: string; hint?: string }[] = [
  { key: 'includeResets', label: 'Credit resets' },
  { key: 'includeVouchers', label: 'Voucher expirations' },
  {
    key: 'includeRenewals',
    label: 'Card renewal dates',
    hint: 'Also the credits that reset on those dates.',
  },
  { key: 'includeSignupDeadlines', label: 'Sign-up bonus deadlines' },
];

export function Contents() {
  const { preferences } = useRepository();
  const saved = usePreferences();
  const toast = useToast();
  const heading = useId();
  const note = useId();

  if (saved.status === 'loading') return <Skeleton />;
  if (saved.status === 'error') return <p>Your calendar choices can’t be read.</p>;
  const { calendar } = saved.value;

  const choose = (key: keyof CalendarPreferences, value: boolean) => {
    // The whole object: storage replaces it as one.
    preferences.patch({ calendar: { ...calendar, [key]: value } }).catch(() => {
      toast.show({ message: 'That change couldn’t be saved.' });
    });
  };

  return (
    <div role="group" aria-labelledby={heading} aria-describedby={note} className="grid gap-3">
      <div className="grid gap-1">
        <p id={heading} className="font-medium">
          What the calendar holds
        </p>
        <p id={note} className="text-sm text-ink-muted">
          Your calendar provider, such as Apple or Google, fetches the calendar from its own
          servers, so it sees what is in it, names of cards and of people in the household included.
          Renewal dates and bonus deadlines stay out until you turn them on. A change takes effect
          after the next daily run.
        </p>
      </div>
      {CHOICES.map(({ key, label, hint }) => (
        <Field key={key} label={label} hint={hint} inline>
          <Switch checked={calendar[key]} onChange={(value) => choose(key, value)} />
        </Field>
      ))}
    </div>
  );
}
