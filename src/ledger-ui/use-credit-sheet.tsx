import { useState, type ReactNode } from 'react';
import { useBenefitStates } from '../data/hooks.ts';
import type { ClaimEvent } from '../shared/domain/index.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { BenefitSheet } from './benefit-sheet.tsx';
import { benefitKey } from './benefits.ts';
import { LogAmountSheet } from './log-amount-sheet.tsx';

type View =
  | { kind: 'details' | 'amount'; state: BenefitState }
  | { kind: 'correct'; state: BenefitState; claim: ClaimEvent };

export interface CreditSheet {
  /** Opens a credit: its details and entries, or straight on the form for another amount or day. */
  open: (state: BenefitState, view?: 'details' | 'amount') => void;
  /** Whether one is open. */
  isOpen: boolean;
  /** Render this once, outside anything that goes away when the credit is used. */
  sheet: ReactNode;
}

/** A credit's sheets, one at a time. They follow the credit while it changes, on this device or another. */
export function useCreditSheet(): CreditSheet {
  const states = useBenefitStates();
  const [view, setView] = useState<View | null>(null);
  const close = () => {
    setView(null);
  };

  let state: BenefitState | undefined;
  if (view) {
    const key = benefitKey(view.state);
    // While the states load again, as at midnight, the sheet keeps what it has, and the form what was typed.
    state = states.value ? states.value.find((s) => benefitKey(s) === key) : view.state;
  }

  let sheet: ReactNode = null;
  if (view && state) {
    const current = state;
    if (view.kind === 'correct') {
      const back = () => {
        setView({ kind: 'details', state: current });
      };
      sheet = <LogAmountSheet state={current} claim={view.claim} onClose={back} />;
    } else if (view.kind === 'amount') {
      sheet = <LogAmountSheet state={current} onClose={close} />;
    } else {
      sheet = (
        <BenefitSheet
          state={current}
          onClose={close}
          onAmount={() => {
            setView({ kind: 'amount', state: current });
          }}
          onCorrect={(claim) => {
            setView({ kind: 'correct', state: current, claim });
          }}
        />
      );
    }
  }

  return {
    open: (next, kind = 'details') => {
      setView({ kind, state: next });
    },
    isOpen: sheet !== null,
    sheet,
  };
}
