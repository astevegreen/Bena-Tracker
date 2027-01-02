import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// How long `findBy…` and `waitFor` keep looking. The default of 1 s is too short for the app's first load on a busy PC.
// It stays under Vitest's 5 s for a whole test, so a text that never comes still fails with its own message.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  localStorage.clear();
});
