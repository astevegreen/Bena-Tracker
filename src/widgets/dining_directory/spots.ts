// How the household's spots are searched and ordered, and how the form's text becomes a spot or an edit.
import { isWebAddress } from '../../ledger-ui/web-address.ts';
import type { DiningSpot, IsoDate, Patch } from '../../shared/domain/index.ts';
import { programmeName } from './programmes.ts';

/** Text as it is compared: no capitals, accents or curly apostrophes. */
export const fold = (text: string): string =>
  text.normalize('NFKD').replaceAll(/\p{M}/gu, '').replaceAll('’', "'").toLowerCase().trim();

/** `Springfield, IL` and `springfield` are the same city here. */
const cityName = (text: string) => fold(text.split(',')[0] ?? '');

export function isInCity(spot: DiningSpot, city: string): boolean {
  const wanted = cityName(city);
  return wanted !== '' && cityName(spot.city) === wanted;
}

/** The spots that hold every word of `query`, those in `city` first, then by name. */
export function findSpots(spots: readonly DiningSpot[], query: string, city: string): DiningSpot[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return spots
    .filter((spot) => {
      const text = fold(
        [spot.name, spot.city, spot.cuisine, programmeName(spot.program), spot.notes].join('\n'),
      );
      return words.every((word) => text.includes(word));
    })
    .toSorted(
      (a, b) =>
        Number(isInCity(b, city)) - Number(isInCity(a, city)) ||
        a.name.localeCompare(b.name, 'en-US', { sensitivity: 'base' }),
    );
}

const DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** `2030-03-15` as `Mar 15, 2030`. */
export const formatDay = (date: IsoDate): string => DAY.format(new Date(`${date}T00:00:00Z`));

/** The form's fields as typed. */
export interface Draft {
  name: string;
  city: string;
  program: string;
  cuisine: string;
  url: string;
  notes: string;
}

export type DraftErrors = Partial<Record<keyof Draft, string>>;

export function draftOf(spot: DiningSpot | undefined, city: string): Draft {
  return {
    name: spot?.name ?? '',
    city: spot?.city ?? city,
    program: spot?.program ?? '',
    cuisine: spot?.cuisine ?? '',
    url: spot?.url ?? '',
    notes: spot?.notes ?? '',
  };
}

// The most the household's storage takes (`docs/firestore-layout.md`).
const LIMITS: Record<Exclude<keyof Draft, 'program'>, number> = {
  name: 200,
  city: 200,
  cuisine: 200,
  url: 2000,
  notes: 4000,
};

export function checkDraft(draft: Draft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Enter the restaurant’s name.';
  if (!draft.city.trim()) errors.city = 'Enter the city.';
  if (!draft.program) errors.program = 'Choose a programme.';
  const url = draft.url.trim();
  if (url && (/\s/.test(url) || !isWebAddress(url))) {
    errors.url = 'Enter a web address that starts with https://, or leave it empty.';
  }
  for (const [key, limit] of Object.entries(LIMITS) as [keyof typeof LIMITS, number][]) {
    if (draft[key].trim().length > limit) {
      errors[key] = `Shorten this to ${limit.toLocaleString('en-US')} characters or fewer.`;
    }
  }
  return errors;
}

type Details = Pick<DiningSpot, 'name' | 'city' | 'program' | 'cuisine' | 'url' | 'notes'>;

/** A checked draft as a spot's fields. An empty optional field is left out. */
export function detailsOf(draft: Draft): Details {
  const cuisine = draft.cuisine.trim();
  const url = draft.url.trim();
  const notes = draft.notes.trim();
  return {
    name: draft.name.trim(),
    city: draft.city.trim(),
    program: draft.program,
    ...(cuisine ? { cuisine } : {}),
    ...(url ? { url } : {}),
    ...(notes ? { notes } : {}),
  };
}

/**
 * Only what this edit changed, so that someone else's change to another field survives it. `null` clears a field.
 * `opened` is the form as it was when it opened.
 */
export function patchOf(opened: Draft, draft: Draft): Patch<DiningSpot> {
  const before: Partial<Details> = detailsOf(opened);
  const after: Partial<Details> = detailsOf(draft);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Details>;
  return Object.fromEntries(
    [...keys].filter((key) => before[key] !== after[key]).map((key) => [key, after[key] ?? null]),
  );
}
