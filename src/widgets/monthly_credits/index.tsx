import { CreditWidget } from '../../ledger-ui/index.ts';
import { defineWidget } from '../types.ts';

const MonthlyCredits = () => (
  <CreditWidget
    title="Monthly credits"
    groups={[{ frequencies: ['monthly'] }]}
    empty="No open card has a monthly credit"
    grid
  />
);

export default defineWidget({
  id: 'monthly_credits',
  order: 30,
  title: 'Monthly credits',
  wide: true,
  Component: MonthlyCredits,
});
