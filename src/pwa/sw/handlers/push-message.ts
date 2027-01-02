import { listenForPush } from '../push-messages.ts';
import { defineHandler } from '../types.ts';

/** Shows the weekly message and opens the app from it. */
export default defineHandler({
  id: 'push-message',
  order: 20,
  install: (worker) => {
    listenForPush(worker);
  },
});
