// Restaurant ideas from a Google search by AI: only on request, only for whoever asked, and gone when the screen
// closes. Google's terms decide how they are shown: unchanged, with the search suggestions right below, no tracking on
// the links, and nothing saved. So no idea has a button that puts it in the household's list.
import { useId, useRef, useState, type SubmitEvent } from 'react';
import { useAiQuestion } from '../../data/ai.ts';
import { isWebAddress } from '../../ledger-ui/web-address.ts';
import type { DiningAnswer, DiningQuestion } from '../../shared/api/index.ts';
import { Button, Card, Field, Select, TextInput } from '../../ui/index.ts';
import { PROGRAMMES } from './programmes.ts';

/** The Worker waits twenty seconds for Google; the rest is for signing in and the way there. */
const CUTOFF_MS = 25_000;

/** The most the Worker takes. */
const MAX_CITY = 80;
const MAX_WISH = 200;

const isSafeLink = (url: string) => isWebAddress(url) && new URL(url).protocol === 'https:';

/**
 * Google's own HTML, unchanged, in a page of its own that can run nothing and reach nothing of the app. The head is
 * ours: its links open in a new tab, since Google shows no search inside another page, and don't say where from.
 */
const suggestionsPage = (html: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Google Search suggestions</title><meta name="referrer" content="no-referrer"><base target="_blank"></head><body style="margin:0">${html}</body></html>`;

function Results({ city, answer }: { city: string; answer: DiningAnswer }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <p className="text-sm text-ink-muted">
        Written by AI from a Google search for {city}. It can be wrong: check the programme’s own
        list before you book. Nothing here is saved.
      </p>
      {answer.results.length > 0 ? (
        <ul aria-label="Ideas from AI" className="divide-y divide-line">
          {answer.results.map(({ name, summary, url }, index) => (
            // Two can have the same name, and the list never changes.
            <li key={index} className="grid grid-cols-[minmax(0,1fr)] gap-1 py-3 wrap-break-word">
              <h3 className="font-medium">{name}</h3>
              <p className="text-sm">{summary}</p>
              {url && isSafeLink(url) ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open the link for ${name}`}
                  className="inline-flex min-h-11 min-w-11 items-center justify-self-start text-accent-text underline"
                >
                  Open link
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>No ideas for this search.</p>
      )}
      <iframe
        title="Google Search suggestions"
        srcDoc={suggestionsPage(answer.attributionHtml)}
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        className="h-20 w-full rounded-xl border border-line"
      />
    </div>
  );
}

export function Ideas({ city: nearby }: { city: string }) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [typedCity, setTypedCity] = useState<string | null>(null);
  const [program, setProgram] = useState('');
  const [wish, setWish] = useState('');
  const [error, setError] = useState<string>();
  const cityInput = useRef<HTMLInputElement>(null);
  const { asked, ask } = useAiQuestion<DiningQuestion, DiningAnswer>(
    (ai, question) => ai.discoverDining(question),
    CUTOFF_MS,
  );
  const city = typedCity ?? nearby;
  const asking = asked?.status === 'asking';

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (asking) return;
    const place = city.trim();
    if (!place || place.length > MAX_CITY) {
      setError(place ? 'Enter only the city.' : 'Enter a city.');
      cityInput.current?.focus();
      return;
    }
    setError(undefined);
    ask({
      city: place,
      ...(program ? { program } : {}),
      ...(wish.trim() ? { wish: wish.trim() } : {}),
    });
  };

  let note = '';
  if (asking) note = 'Searching. This can take 20 seconds.';
  else if (asked?.status === 'failed') note = `${asked.reason} The official lists still work.`;
  else if (asked) {
    const count = asked.answer.results.length;
    note = `${count} ${count === 1 ? 'idea' : 'ideas'} for ${asked.question.city}`;
  }

  return (
    <div className="lg:col-span-2">
      <Card title="More ideas">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <Button
            className="justify-self-start"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen(!open)}
          >
            Explore ideas with AI
          </Button>
          <div
            id={panelId}
            hidden={!open}
            className={open ? 'grid grid-cols-[minmax(0,1fr)] gap-3' : undefined}
          >
            <form onSubmit={submit} noValidate className="grid gap-3 lg:grid-cols-3">
              <Field label="City to search" error={error}>
                <TextInput
                  ref={cityInput}
                  value={city}
                  autoComplete="off"
                  onChange={(event) => setTypedCity(event.target.value)}
                />
              </Field>
              <Field label="Booking programme">
                <Select value={program} onChange={(event) => setProgram(event.target.value)}>
                  <option value="">Any</option>
                  {PROGRAMMES.map(({ id, name }) => (
                    <option key={id} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="What you’d like (optional)">
                <TextInput
                  value={wish}
                  maxLength={MAX_WISH}
                  autoComplete="off"
                  placeholder="Quiet, noodles, near the river"
                  onChange={(event) => setWish(event.target.value)}
                />
              </Field>
              <p className="text-sm text-ink-muted lg:col-span-3">
                This goes to Google. Leave out anything private. There are only a few searches a
                day.
              </p>
              <Button
                type="submit"
                // Not `disabled`, which would drop the focus.
                aria-disabled={asking || undefined}
                className={asking ? 'justify-self-start opacity-50' : 'justify-self-start'}
              >
                Search with AI
              </Button>
            </form>
            {/* Always there, or a screen reader may not hear it. Empty, it takes no room. */}
            <p role="status" className="text-sm empty:-mt-3">
              {note}
            </p>
            {asked?.status === 'answered' ? (
              <Results city={asked.question.city} answer={asked.answer} />
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
