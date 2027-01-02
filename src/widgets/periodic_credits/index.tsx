import { CreditWidget } from '../../ledger-ui/index.ts';
import { defineWidget } from '../types.ts';

const PeriodicCredits = () => (
  <CreditWidget
    title="Quarterly and half-year credits"
    groups={[
      { title: 'This quarter', frequencies: ['quarterly'] },
      { title: 'This half-year', frequencies: ['semi_annual'] },
    ]}
    empty="No open card has a quarterly or half-year credit"
  />
);

export default defineWidget({
  id: 'periodic_credits',
  order: 40,
  title: 'Quarterly and half-year credits',
  Component: PeriodicCredits,
});
