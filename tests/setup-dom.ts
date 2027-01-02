import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// How long `findBy…` and `waitFor` keep looking. The default of 1 s is too short for the app's first load on a busy PC.
// Kept under the 5 s Vitest gives a whole test, so one missing text usually fails with its own message.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  localStorage.clear();
});
