import { useRef } from 'react';
import type { CardInstance, Member, MemberId } from '../../shared/domain/index.ts';
import { Button } from '../../ui/index.ts';
import { carries, whoCarries } from '../facts.ts';
import type { Suggestion } from '../types.ts';
import type { Logging } from '../use-logging.ts';
import { LogForm } from './log-form.tsx';

export interface RowContext {
  memberId: MemberId;
  members: readonly Member[];
  /** The product's name, for the card. */
  productOf: (card: CardInstance) => string | undefined;
  typedCents: number | undefined;
  logging: Logging | null;
  /** The key of the one row whose form is open. */
  openKey: string | null;
  setOpenKey: (key: string | null) => void;
  /** After something was logged: the row may be gone. */
  onLogged: () => void;
}

export function SuggestionRow({
  suggestion,
  context,
}: {
  suggestion: Suggestion;
  context: RowContext;
}) {
  const { card, title, detail, benefit, offer } = suggestion;
  const { memberId, members, productOf, logging, openKey, setOpenKey } = context;
  const opener = useRef<HTMLButtonElement>(null);
  const open = openKey === suggestion.key;
  const owner = benefit?.memberId && members.find((m) => m.id === benefit.memberId);
  const action = benefit || offer ? 'Use & Log' : 'Log spend';
  const product = productOf(card);

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2">
            <span className="font-semibold">{card.label}</span>
            {product ? <span className="text-sm text-ink-muted">{product}</span> : null}
          </p>
          {carries(card, memberId) ? null : (
            <p className="text-sm font-medium wrap-break-word">{whoCarries(card, members)}</p>
          )}
          <p>{title}</p>
          {owner ? <p className="text-sm text-ink-muted">For {owner.name}</p> : null}
          {detail ? <p className="text-sm wrap-break-word text-ink-muted">{detail}</p> : null}
        </div>
        <Button
          ref={opener}
          size="sm"
          className="shrink-0"
          disabled={!logging}
          aria-expanded={open}
          aria-label={`${action}: ${title}, ${card.label}${owner ? `, ${owner.name}` : ''}`}
          onClick={() => setOpenKey(open ? null : suggestion.key)}
        >
          {action}
        </Button>
      </div>
      {open && logging ? (
        <LogForm
          suggestion={suggestion}
          typedCents={context.typedCents}
          logging={logging}
          onDone={() => {
            setOpenKey(null);
            context.onLogged();
          }}
          onCancel={() => {
            setOpenKey(null);
            opener.current?.focus();
          }}
        />
      ) : null}
    </li>
  );
}
