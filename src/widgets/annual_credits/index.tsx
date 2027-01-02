import { CreditWidget } from '../../ledger-ui/index.ts';
import { defineWidget } from '../types.ts';

// Credits that come back after several years, or never, have no widget of their own, so they end this one.
const AnnualCredits = () => (
  <CreditWidget
    title="Annual and longer credits"
    groups={[
      { title: 'Calendar year', frequencies: ['annual'] },
      { title: 'Cardmember year', frequencies: ['cardmember_year'] },
      { title: 'Every few years, or once', frequencies: ['multi_year', 'one_time'] },
    ]}
    empty="No open card has an annual or longer credit"
  />
);

export default defineWidget({
  id: 'annual_credits',
  order: 50,
  title: 'Annual and longer credits',
  Component: AnnualCredits,
});
