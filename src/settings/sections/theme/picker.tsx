import { useId, useState } from 'react';
import { usePreferences } from '../../../data/hooks.ts';
import { themeById, themes } from '../../../theming/registry.ts';
import { Skeleton } from '../../../ui/index.ts';
import { Preview } from './preview.tsx';
import { useChooseTheme } from './use-choose-theme.ts';

export function ThemePicker() {
  const { value: preferences, status } = usePreferences();
  const choose = useChooseTheme();
  // What was tapped, while its save is on the way.
  const [tapped, setTapped] = useState<string | null>(null);
  const group = useId();

  if (status === 'loading') return <Skeleton />;
  if (status === 'error') return <p>Your theme can’t be read right now.</p>;
  const current = tapped ?? themeById(preferences.themeId).id;

  return (
    <fieldset className="grid gap-3">
      <legend className="sr-only">Theme</legend>
      <p className="text-ink-muted">Only for you: others in the household pick their own.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {themes.map((theme) => (
          <label
            key={theme.id}
            className="grid min-h-11 cursor-pointer gap-2 rounded-xl border border-line p-2 has-checked:border-accent has-checked:ring-1 has-checked:ring-accent has-checked:ring-inset"
          >
            <Preview theme={theme} />
            <span className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name={group}
                value={theme.id}
                checked={current === theme.id}
                onChange={() => {
                  setTapped(theme.id);
                  void choose(theme.id, preferences.themeId).then((latest) => {
                    if (latest) setTapped(null);
                  });
                }}
                className="size-5 shrink-0 accent-accent"
              />
              <span className={current === theme.id ? 'font-semibold' : undefined}>
                {theme.name}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
