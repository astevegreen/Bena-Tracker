import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { useClaims } from '../data/claims.ts';
import { useCatalog, useToday } from '../data/hooks.ts';
import type { Cents, ClaimEvent, IsoDate } from '../shared/domain/index.ts';
import { spendApplied } from '../shared/ledger/spend.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { isIsoDate } from '../shared/periods/dates.ts';
import { Button, Field, formatMoney, MoneyInput, Sheet, Switch, TextInput } from '../ui/index.ts';
import { isInPeriod, stateOnDay, useBenefitEvents } from './benefits.ts';
import { periodText } from './text.ts';
import { isWebAddress } from './web-address.ts';

export interface LogAmountSheetProps {
  state: BenefitState;
  /** The entry to correct. It is voided, and what the form says is logged in its place. */
  claim?: ClaimEvent | undefined;
  /** The purchase behind a new entry: it is added to the card's spend, and caps the amount first filled in. */
  purchaseCents?: Cents | undefined;
  /** Asked for when the sheet is dismissed, and after it has saved. */
  onClose: () => void;
  /** Called with the new entry, before `onClose`. */
  onLogged?: ((claim: ClaimEvent) => void) | undefined;
}

/** The claim without the words that the form may have cleared: a correction keeps what it isn't given. */
function withoutWords(claim: ClaimEvent): ClaimEvent {
  const { notes: _notes, externalUrl: _externalUrl, ...rest } = claim;
  return rest;
}

/** What is left in the period that the chosen day falls in. */
function leftText(state: BenefitState): string | null {
  if (state.remainingCents === null) return null;
  const { key } = state.period;
  // A credit that runs for years, or once, has no period to name before its first use.
  const named = !key.startsWith('MY') && state.benefit.frequency !== 'one_time';
  const where = named ? ` in ${periodText(key, state.card.renewalDate)}` : '';
  return `${formatMoney(state.remainingCents)} left${where}`;
}

/** Logs a part of a credit, a pending one, or one used on another day; or corrects an entry. Mount it to open it. */
export function LogAmountSheet(props: LogAmountSheetProps) {
  const { state, claim, purchaseCents, onClose, onLogged } = props;
  const claims = useClaims();
  const catalog = useCatalog();
  const today = useToday().value;
  const events = useBenefitEvents(state);
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);

  /** `undefined` until someone types: the amount is then what is left for the chosen day. */
  const [typed, setTyped] = useState<Cents | null | undefined>(claim?.amountCents);
  const [pending, setPending] = useState(claim?.status === 'pending');
  const [pickedDay, setPickedDay] = useState<string | null>(claim?.claimedOn ?? null);
  const [notes, setNotes] = useState(claim?.notes ?? '');
  const [address, setAddress] = useState(claim?.externalUrl ?? '');
  const [words, setWords] = useState(Boolean(claim?.notes ?? claim?.externalUrl));
  const [attempts, setAttempts] = useState(0);

  const day = pickedDay ?? today ?? '';
  const target = onDay(day);
  const { valueCents, remainingCents } = target ?? state;
  const hasAmount = valueCents !== null;
  const amount =
    typed === undefined ? Math.min(remainingCents ?? 0, purchaseCents ?? Infinity) || null : typed;
  const errors = {
    amount: hasAmount && target ? amountError(amount, target) : undefined,
    day: dayError(),
    address:
      address.trim() === '' || isWebAddress(address.trim())
        ? undefined
        : 'Enter a web address that starts with https://.',
  };
  const undone = (events.value ?? []).some(
    (event) => event.type === 'void' && event.voidsEventId === claim?.eventId,
  );
  // Errors show once someone has tried to save, and go as soon as they are mended.
  const shown: Partial<typeof errors> = attempts > 0 ? errors : {};

  useEffect(() => {
    if (attempts > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempts]);

  /** The credit as it was on `date`. `null`: it wasn't there; `undefined`: that isn't known. */
  function onDay(date: IsoDate): BenefitState | null | undefined {
    if (!today || !isIsoDate(date) || date > today) return undefined;
    // An entry may keep its day, whatever the card says now.
    if (date < state.card.openDate && date !== claim?.claimedOn) return null;
    if (!claim && isInPeriod(state, date)) return state;
    if (!events.value) return undefined;
    return stateOnDay({
      state,
      date,
      today,
      events: events.value,
      catalog,
      without: claim?.eventId,
    });
  }

  function dayError(): string | undefined {
    if (!isIsoDate(day)) return 'Enter the day it was used.';
    if (today && day > today) return 'Enter today or an earlier day.';
    if (target === null) return 'This credit wasn’t on the card that day. Enter another day.';
    if (target === undefined) {
      return events.status === 'error'
        ? 'The earlier entries can’t be read. Try again later.'
        : 'The earlier entries are still loading. Try again in a moment.';
    }
    if (!claim && target.status === 'locked') return 'It was locked then. Enter another day.';
    if (target.valueCents === null && target.claims.length > 0) {
      return 'It is logged for that time already. Enter another day.';
    }
    return undefined;
  }

  const save = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (undone) return;
    if (!claims || !target || errors.amount || errors.day || errors.address) {
      setAttempts(attempts + 1);
      return;
    }
    const input = {
      ...(hasAmount && amount !== null && { amountCents: amount }),
      status: pending ? ('pending' as const) : ('claimed' as const),
      claimedOn: day,
      ...(notes.trim() && { notes: notes.trim() }),
      ...(address.trim() && { externalUrl: address.trim() }),
    };
    const logged = claim
      ? claims.replace(withoutWords(claim), target, input)
      : claims.log(target, {
          ...input,
          ...(purchaseCents !== undefined && {
            spend: spendApplied(state.card, day, purchaseCents),
          }),
        });
    onLogged?.(logged);
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={claim ? 'Correct entry' : 'Log an amount'}
      footer={
        <Button type="submit" form={formId} variant="primary" full disabled={!claims || undone}>
          {claim ? 'Save correction' : 'Log'}
        </Button>
      }
    >
      <form ref={form} id={formId} noValidate onSubmit={save} className="grid gap-4">
        <p className="text-ink-muted">
          {state.benefit.name} · {state.card.label}
        </p>
        <p role="status" className={undone ? undefined : 'sr-only'}>
          {undone ? 'This entry has been undone since, so it can’t be corrected.' : ''}
        </p>
        {hasAmount ? (
          <Field label="Amount" hint={target ? leftText(target) : null} error={shown.amount}>
            <MoneyInput
              value={amount}
              onChange={setTyped}
              // Typing replaces the amount that is filled in.
              onFocus={(event) => {
                event.currentTarget.select();
              }}
              data-autofocus=""
            />
          </Field>
        ) : null}
        <Field label="Pending" hint="Bought, but not credited yet" inline>
          <Switch checked={pending} onChange={setPending} />
        </Field>
        <Field label="Day used" error={shown.day}>
          <TextInput
            type="date"
            value={day}
            max={today}
            onChange={(event) => {
              setPickedDay(event.target.value);
            }}
          />
        </Field>
        {words ? (
          <>
            <Field label="Note">
              <TextInput
                value={notes}
                autoComplete="off"
                onChange={(event) => {
                  setNotes(event.target.value);
                }}
                // The button that showed this field is gone, and had the focus.
                autoFocus={!claim}
              />
            </Field>
            <Field label="Link" error={shown.address}>
              <TextInput
                type="url"
                value={address}
                autoComplete="off"
                onChange={(event) => {
                  setAddress(event.target.value);
                }}
              />
            </Field>
          </>
        ) : (
          <Button
            variant="quiet"
            className="-ml-4 justify-self-start"
            onClick={() => {
              setWords(true);
            }}
          >
            Add a note or link
          </Button>
        )}
      </form>
    </Sheet>
  );
}

function amountError(amount: Cents | null, target: BenefitState): string | undefined {
  const left = target.remainingCents ?? 0;
  if (left === 0) return 'Nothing is left for that day. Enter another day.';
  if (amount === null || amount === 0) return 'Enter an amount above $0.';
  if (amount > left) return `Enter ${formatMoney(left)} or less: that is what is left.`;
  return undefined;
}
