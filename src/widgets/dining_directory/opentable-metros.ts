// The metro areas of OpenTable's Exclusive Tables list, as its own picker numbers them. Each address was opened
// and showed the named metro on 2027-01-01. A city that isn't here gets the general page, never a guess.

export interface Metro {
  id: number;
  /** The metro's name on OpenTable. */
  name: string;
  /** State codes a typed city may end with. */
  states: string[];
  /** Other names people type for it. */
  aliases?: string[];
  /** Several states have a city of this name, so the name alone doesn't say which. */
  needsState?: boolean;
}

const metro = (id: number, name: string, states: string, ...aliases: string[]): Metro => ({
  id,
  name,
  states: states.split(' '),
  aliases,
});

const shared = (found: Metro): Metro => ({ ...found, needsState: true });

const METROS: readonly Metro[] = [
  metro(16, 'Atlanta', 'ga'),
  metro(33, 'Austin', 'tx'),
  metro(18, 'Baltimore', 'md'),
  metro(80, 'Central Coast', 'ca'),
  shared(metro(3781, 'Charleston', 'sc')),
  metro(31, 'Charlotte', 'nc'),
  metro(3, 'Chicago', 'il'),
  metro(90, 'Cincinnati', 'oh'),
  metro(52, 'Cleveland', 'oh'),
  shared(metro(94, 'Columbus', 'oh')),
  metro(3572, 'Connecticut', 'ct'),
  metro(20, 'Dallas', 'tx'),
  metro(5, 'Denver', 'co'),
  metro(38, 'Detroit', 'mi'),
  metro(7, 'Greater Boston', 'ma', 'Boston'),
  shared(metro(3670, 'Greenville', 'sc')),
  metro(34, 'Hawaii', 'hi'),
  metro(12, 'Houston', 'tx'),
  metro(83, 'Jacksonville', 'fl'),
  metro(87, 'Kansas City', 'mo ks'),
  metro(10, 'Las Vegas', 'nv'),
  metro(6, 'Los Angeles', 'ca'),
  metro(3569, 'Maine', 'me'),
  metro(17, 'Miami', 'fl'),
  metro(46, 'Minneapolis', 'mn'),
  metro(86, 'Naples', 'fl'),
  metro(30, 'Nashville', 'tn'),
  metro(3578, 'New Jersey', 'nj'),
  metro(14, 'New Orleans', 'la'),
  metro(8, 'New York City', 'ny', 'New York', 'NYC'),
  metro(36, 'Oklahoma', 'ok', 'Oklahoma City'),
  metro(28, 'Orlando', 'fl'),
  metro(13, 'Philadelphia', 'pa'),
  metro(50, 'Phoenix', 'az'),
  metro(62, 'Pittsburgh', 'pa'),
  shared(metro(11, 'Portland', 'or')),
  metro(22, 'Raleigh', 'nc'),
  metro(3568, 'Rhode Island', 'ri'),
  shared(metro(92, 'Richmond', 'va')),
  metro(35, 'Sacramento', 'ca'),
  metro(19, 'San Antonio', 'tx'),
  metro(15, 'San Diego', 'ca'),
  metro(4, 'San Francisco', 'ca'),
  metro(3741, 'Santa Fe / Albuquerque', 'nm', 'Santa Fe', 'Albuquerque'),
  metro(2, 'Seattle', 'wa'),
  metro(48, 'St. Louis', 'mo', 'Saint Louis'),
  metro(84, 'Tampa', 'fl'),
  metro(430, 'Tulsa', 'ok'),
  metro(21, 'Utah', 'ut', 'Salt Lake City'),
  metro(9, 'Washington DC', 'dc', 'Washington, DC', 'Washington, D.C.'),
  metro(3483, 'West Palm Beach', 'fl'),
  metro(26, 'Wisconsin', 'wi', 'Milwaukee'),
];

const plain = (text: string) =>
  text.toLowerCase().replaceAll(/[.,]/g, '').replaceAll(/\s+/g, ' ').trim();

/** The metro a typed city names, by name, with or without its own state's code. */
export function metroFor(city: string): Metro | undefined {
  const typed = plain(city);
  return METROS.find(({ name, states, aliases = [], needsState }) =>
    [name, ...aliases].some((known) => {
      const wanted = plain(known);
      return (
        (!needsState && typed === wanted) || states.some((state) => typed === `${wanted} ${state}`)
      );
    }),
  );
}
