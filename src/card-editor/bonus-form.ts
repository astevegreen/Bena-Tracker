// A sign-up bonus as its form holds it. As with the card's details, an edit writes only what this person changed.
import type { CardInstance, Cents, IsoDate, Patch, SignupBonus } from '../shared/domain/index.ts';
import { addMonths, isIsoDate } from '../shared/periods/dates.ts';
import { parseMoney } from '../ui/money-format.ts';
import { holdsCardNumber, NO_NUMBERS } from './details.ts';

export interface BonusDraft {
  target: string;
  deadline: string;
  reward: string;
  /** Only when adding one: what is spent already, and the statement it is from. */
  spent: string;
  asOf: string;
}

export type BonusEdits = Partial<BonusDraft>;
export type BonusErrors = Partial<Record<keyof BonusDraft, string>>;

const amountText = (cents: Cents) => String(cents / 100);

export function bonusDraft(card: CardInstance, today: IsoDate): BonusDraft {
  const bonus = card.signupBonus;
  return {
    target: bonus ? amountText(bonus.targetCents) : '',
    // Most bonuses give three months.
    deadline: bonus?.deadline ?? addMonths(card.openDate, 3),
    reward: bonus?.reward ?? '',
    spent: '',
    asOf: today,
  };
}

export function checkBonus(
  draft: BonusDraft,
  card: CardInstance,
  today: IsoDate,
  adding: boolean,
): BonusErrors {
  const errors: BonusErrors = {};
  const target = parseMoney(draft.target);
  if (target === null || target === 0) errors.target = 'Enter the spend it takes, such as 4000.';
  if (!isIsoDate(draft.deadline)) errors.deadline = 'Enter the last day to spend it.';
  else if (draft.deadline < card.openDate) {
    errors.deadline = 'This is before the card was opened.';
  }
  if (holdsCardNumber(draft.reward)) errors.reward = NO_NUMBERS;
  if (adding && draft.spent.trim()) {
    if (parseMoney(draft.spent) === null) errors.spent = 'Enter an amount, or leave it empty.';
    if (!isIsoDate(draft.asOf) || draft.asOf > today || draft.asOf < card.openDate) {
      errors.asOf = 'Enter a day from when the card was opened to today.';
    }
  }
  return errors;
}

/** A checked form as a new bonus, with nothing spent yet: a starting figure is set from its statement. */
export function newBonus(draft: BonusDraft): SignupBonus {
  const reward = draft.reward.trim();
  return {
    targetCents: parseMoney(draft.target) ?? 0,
    spend: { cents: 0 },
    deadline: draft.deadline,
    completed: false,
    ...(reward ? { reward } : {}),
  };
}

export function bonusPatch(
  card: CardInstance,
  edits: BonusEdits,
): Patch<Omit<SignupBonus, 'spend'>> {
  const bonus = card.signupBonus;
  const patch: Patch<Omit<SignupBonus, 'spend'>> = {};
  if (!bonus) return patch;
  const target = edits.target === undefined ? null : parseMoney(edits.target);
  if (target !== null && target !== bonus.targetCents) patch.targetCents = target;
  if (edits.deadline !== undefined && edits.deadline !== bonus.deadline) {
    patch.deadline = edits.deadline;
  }
  const reward = edits.reward?.trim();
  if (reward !== undefined && reward !== (bonus.reward ?? '')) patch.reward = reward || null;
  return patch;
}
