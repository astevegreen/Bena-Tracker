// The installed app's shortcut opens this: the helper alone, ready to type.
import { Card } from '../../ui/index.ts';
import { WhichCard } from '../../which-card/view/which-card.tsx';
import { defineRoute } from '../types.ts';

function WhichCardScreen() {
  return (
    <Card>
      <WhichCard autoFocus headingLevel={2} />
    </Card>
  );
}

export default defineRoute({
  id: 'which-card',
  order: 20,
  path: '/which-card',
  title: 'Which card?',
  Component: WhichCardScreen,
});
