// The coming dates, each with a link that fills in an event in Google Calendar. It is the one way that works on an
// Android phone alone, where Google's app can't subscribe to an address.
import { useState } from 'react';
import {
  useBenefitStates,
  useCards,
  useCatalog,
  useMembers,
  usePreferences,
  useRepository,
  useSettings,
  useToday,
} from '../../../data/hooks.ts';
import { useLive } from '../../../data/live.ts';
import { formatDay } from '../../../ledger-ui/text.ts';
import { calendarEvents, chosenEvents } from '../../../shared/calendar/index.ts';
import { Button, ButtonLink, Sheet, Skeleton } from '../../../ui/index.ts';
import { googleEventLink } from './links.ts';

export function Dates() {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid justify-items-start gap-2">
      <p className="font-medium">Only a few dates?</p>
      <p className="text-sm text-ink-muted">
        Add them one by one to Google Calendar, right from your phone.
      </p>
      <Button onClick={() => setOpen(true)}>Pick dates to add</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add dates to Google Calendar">
        <DateList />
      </Sheet>
    </div>
  );
}

function DateList() {
  const catalog = useCatalog();
  const settings = useSettings();
  const members = useMembers();
  const cards = useCards();
  const vouchers = useLive(useRepository().vouchers);
  const preferences = usePreferences();
  const states = useBenefitStates();
  const today = useToday();

  const parts = [settings, members, cards, vouchers, preferences, states, today];
  if (parts.some(({ status }) => status === 'error')) return <p>The dates can’t be read.</p>;
  if (
    !settings.value ||
    !members.value ||
    !cards.value ||
    !vouchers.value ||
    !preferences.value ||
    !states.value ||
    !today.value
  ) {
    return <Skeleton />;
  }

  const from = today.value;
  const events = calendarEvents({
    data: {
      settings: settings.value,
      members: [...members.value],
      cards: [...cards.value],
      vouchers: [...vouchers.value],
      // Only resets up to today need it. The list is for what is still ahead.
      ledger: [],
    },
    catalog,
    today: from,
    states: states.value,
    statesOn: () => [],
  }).filter(({ date }) => date > from);
  const chosen = chosenEvents(events, preferences.value.calendar);

  if (chosen.length === 0) {
    return <p>There are no dates ahead. The switches on this page decide which kinds show here.</p>;
  }
  return (
    <div className="grid gap-3">
      <p className="text-sm text-ink-muted">
        Each button opens Google Calendar with the date filled in: save it there. These are copies,
        so they don’t change when something changes here.
      </p>
      <ul className="divide-y divide-line">
        {chosen.map((event) => (
          <li key={event.uid} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium wrap-break-word">{event.summary}</p>
              <p className="text-sm text-ink-muted">{formatDay(event.date, from)}</p>
            </div>
            <ButtonLink
              size="sm"
              href={googleEventLink(event)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Add ${event.summary}, ${formatDay(event.date, from)}`}
            >
              Add
            </ButtonLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
