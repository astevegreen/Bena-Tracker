// One tap to say that a rotating quarter is switched on, or that a cap is used up. Tapping again takes it back.
import { useRepository } from '../../data/hooks.ts';
import type { Catalog } from '../../shared/domain/index.ts';
import { ChipButton, ChipRow, useToast } from '../../ui/index.ts';
import { earning } from '../facts.ts';
import type { RateSwitch } from '../rates.ts';

function words(found: RateSwitch, catalog: Catalog): string {
  const rate = earning(catalog, found.multiplier, found.currencyId);
  return found.kind === 'activation'
    ? `${found.card.label}: ${rate} switched on`
    : `${found.card.label}: ${rate} cap reached`;
}

export function RateSwitches({
  switches,
  catalog,
}: {
  switches: readonly RateSwitch[];
  catalog: Catalog;
}) {
  const { cards } = useRepository();
  const toast = useToast();

  const set = ({ kind, card, rateId, periodKey }: RateSwitch, on: boolean) =>
    kind === 'activation'
      ? cards.setQuarterActivated(card.id, periodKey, on)
      : cards.setCapReached(card.id, rateId, periodKey, on);

  const toggle = (found: RateSwitch) => {
    const save = (on: boolean) =>
      set(found, on).catch((error: unknown) => {
        console.error('The rate could not be marked', error);
        toast.show({ message: 'That could not be saved.' });
      });
    void save(!found.on);
    toast.show({
      message: `${found.on ? 'Unmarked' : 'Marked'} · ${words(found, catalog)}`,
      action: { label: 'Undo', onAction: () => save(found.on) },
    });
  };

  // Where the issuer switches a quarter on: marking it here doesn't do that.
  const links = switches.filter((s) => s.kind === 'activation' && !s.on && s.url !== undefined);

  return (
    <div>
      <p className="text-sm text-ink-muted" aria-hidden="true">
        Tap to mark for this period
      </p>
      <ChipRow label="Mark for this period">
        {switches.map((found) => (
          <ChipButton
            key={`${found.kind}:${found.card.id}:${found.rateId}`}
            pressed={found.on}
            onClick={() => toggle(found)}
          >
            {words(found, catalog)}
          </ChipButton>
        ))}
      </ChipRow>
      {links.map((found) => (
        <p key={found.card.id} className="text-sm text-ink-muted">
          {found.label ? `${found.card.label} this quarter: ${found.label}. ` : ''}
          <a
            href={found.url}
            target="_blank"
            rel="noreferrer"
            className="inline-block min-h-6 text-accent-text underline"
          >
            Switch it on with the issuer
          </a>
        </p>
      ))}
    </div>
  );
}
