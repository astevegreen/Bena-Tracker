import { Card } from '../../ui/index.ts';
import { WhichCard } from '../../which-card/view/which-card.tsx';
import { defineWidget } from '../types.ts';

function WhichCardWidget() {
  return (
    <Card title="Which card?">
      <WhichCard />
    </Card>
  );
}

export default defineWidget({
  id: 'which_card',
  order: 60,
  title: 'Which card?',
  Component: WhichCardWidget,
});
