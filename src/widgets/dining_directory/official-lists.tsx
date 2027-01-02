// Each programme's own list, and a map search. Nothing leaves the app until a link is tapped.
import { useCards, useCatalog, useToday } from '../../data/hooks.ts';
import { Card, Chip, Field, Skeleton, TextInput } from '../../ui/index.ts';
import { creditedProgrammes, listFor, mapsSearch, orderProgrammes } from './programmes.ts';

const LINK =
  'flex min-h-11 items-center rounded-xl border border-line-strong bg-surface px-4 py-2 font-medium text-accent-text';

export interface OfficialListsProps {
  city: string;
  onCity: (city: string) => void;
}

function Links({ city }: { city: string }) {
  const catalog = useCatalog();
  const cards = useCards();
  const today = useToday();
  // Held back until known, so that no link moves under a finger. If the cards can't be read, the usual order does.
  if (cards.status === 'loading' || today.status === 'loading') return <Skeleton />;
  const credited =
    cards.status === 'ready' && today.status === 'ready'
      ? creditedProgrammes(cards.value, catalog, today.value)
      : new Set<never>();
  return (
    <ul className="grid gap-2">
      {orderProgrammes(credited).map((programme) => {
        const { url, metro } = listFor(programme, city);
        return (
          <li key={programme.id} className="grid gap-1">
            <a href={url} target="_blank" rel="noreferrer" className={LINK}>
              {metro ? `${programme.list}, in ${metro}` : programme.list}
            </a>
            {credited.has(programme.id) ? (
              <p>
                <Chip tone="accent">A card here has a dining credit for {programme.name}</Chip>
              </p>
            ) : null}
          </li>
        );
      })}
      <li>
        <a href={mapsSearch(city)} target="_blank" rel="noreferrer" className={LINK}>
          Search Google Maps for restaurants
        </a>
      </li>
    </ul>
  );
}

export function OfficialLists({ city, onCity }: OfficialListsProps) {
  return (
    <Card title="Official lists">
      <div className="grid gap-3">
        <Field
          label="City"
          hint="The map search uses it, as does OpenTable for a city it lists. Your spots there come first. It isn’t saved."
        >
          <TextInput
            value={city}
            onChange={(event) => onCity(event.target.value)}
            autoComplete="off"
          />
        </Field>
        <Links city={city} />
        <p className="text-sm text-ink-muted">
          Which restaurants count can change. The programme’s own page decides on the day. Check the
          city it shows.
        </p>
      </div>
    </Card>
  );
}
