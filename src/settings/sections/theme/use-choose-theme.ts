import { useRepository } from '../../../data/hooks.ts';
import type { HouseholdRepository } from '../../../data/repository.ts';
import { setPageTheme } from '../../../theming/apply.ts';
import { themeById } from '../../../theming/registry.ts';
import { useToast } from '../../../ui/index.ts';

// Outlives the picker: a save can be refused after the screen has been left and opened again.
let lastChoice = 0;

/** The theme that is stored now, read afresh. `fallback` when it can't be read. */
function storedThemeId(
  preferences: HouseholdRepository['preferences'],
  fallback: string | undefined,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let read = false;
    const stop = preferences.watch(
      (value) => {
        if (read) return;
        read = true;
        resolve(value.themeId);
        // `watch` may answer before it has returned the way to stop.
        queueMicrotask(() => stop());
      },
      () => {
        resolve(fallback);
      },
    );
  });
}

/**
 * Themes the page at once and saves the choice to the member's own preferences. Resolves when the save is settled:
 * `false` when another choice has been made meanwhile, which then has the say.
 */
export function useChooseTheme(): (id: string, before: string | undefined) => Promise<boolean> {
  const { preferences } = useRepository();
  const toast = useToast();

  return async (id, before) => {
    const choice = ++lastChoice;
    setPageTheme(id);
    try {
      await preferences.patch({ themeId: id });
    } catch {
      if (choice !== lastChoice) return false;
      const stored = await storedThemeId(preferences, before);
      // A tap while it was being read has the say.
      if (choice !== lastChoice) return false;
      setPageTheme(stored);
      toast.show({
        message: `Your theme couldn’t be saved, so it’s back to ${themeById(stored).name}.`,
      });
    }
    return choice === lastChoice;
  };
}
