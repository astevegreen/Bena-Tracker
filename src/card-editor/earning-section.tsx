// The switches that change what a card earns: this quarter's rotating categories, spend caps that are used up, and
// a category the member picks. Each is saved the moment it is tapped.
import { useId, useRef, useState, type SubmitEvent } from 'react';
import { useCatalog, useRepository } from '../data/hooks.ts';
import { periodText } from '../ledger-ui/text.ts';
import type {
  CardInstance,
  CardTemplate,
  Catalog,
  CategoryId,
  EarningRate,
  IsoDate,
  RotatingSchedule,
  SpendCap,
} from '../shared/domain/index.ts';
import { BASE_CATEGORY } from '../shared/domain/index.ts';
import { periodOn, quarterKey } from '../shared/periods/periods.ts';
import { Button, Field, Select, Sheet, Switch } from '../ui/index.ts';
import { either } from '../which-card/facts.ts';
import { capFact } from '../which-card/rates.ts';
import { SwitchList } from './member-switches.tsx';
import { useReport } from './use-report.ts';

const inForce = (rate: EarningRate, today: IsoDate) =>
  (rate.effectiveFrom === undefined || rate.effectiveFrom <= today) &&
  (rate.effectiveTo === undefined || today <= rate.effectiveTo);

const categoryNames = (catalog: Catalog, ids: readonly CategoryId[]) =>
  either(ids.map((id) => catalog.categories[id]?.name ?? id));

const categoryOptions = (catalog: Catalog, ids: readonly CategoryId[]) =>
  ids.map((id) => ({ id, name: catalog.categories[id]?.name ?? id }));

interface Props {
  card: CardInstance;
  template: CardTemplate;
  today: IsoDate;
}

function OwnCategories({
  card,
  schedule,
  today,
  onClose,
}: {
  card: CardInstance;
  schedule: RotatingSchedule;
  today: IsoDate;
  onClose: () => void;
}) {
  const catalog = useCatalog();
  const repository = useRepository();
  const report = useReport();
  const formId = useId();
  // The quarter the sheet was opened for, even if it ends while the sheet is open.
  const [quarter] = useState(() => quarterKey(today));
  // Only a choice made here is kept, over what the card has now.
  const [edit, setEdit] = useState<string[] | null>(null);
  const live = card.rotatingCategories?.[quarter] ?? schedule.quarters[quarter]?.categoryIds ?? [];
  const chosen = edit ?? live;
  const choose = (ids: string[]) => {
    const unchanged = ids.length === live.length && ids.every((id) => live.includes(id));
    setEdit(unchanged ? null : ids);
  };
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const options = Object.values(catalog.categories)
    .filter((category) => category.id !== BASE_CATEGORY)
    .toSorted((a, b) => a.order - b.order);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (edit === null) {
      onClose();
      return;
    }
    if (edit.length === 0) {
      setError('Choose at least one category.');
      form.current?.querySelector('button')?.focus();
      return;
    }
    report(repository.cards.setRotatingCategories(card.id, quarter, edit));
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="This quarter’s categories"
      footer={
        <Button variant="primary" type="submit" form={formId} full>
          Save categories
        </Button>
      }
    >
      <form ref={form} id={formId} onSubmit={submit} noValidate>
        <SwitchList legend="Bonus categories" options={options} chosen={chosen} onChange={choose} />
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}

function Rotating({ card, template, today }: Props) {
  const catalog = useCatalog();
  const repository = useRepository();
  const report = useReport();
  const heading = useId();
  const [editing, setEditing] = useState(false);
  const schedule = template.rotating;
  if (!schedule) return null;

  const quarter = quarterKey(today);
  const entered = card.rotatingCategories?.[quarter];
  const announced = schedule.quarters[quarter];
  const covers = entered
    ? categoryNames(catalog, entered)
    : (announced?.label ?? 'Not announced in the catalog');

  return (
    <section aria-labelledby={heading} className="grid gap-2">
      <h2 id={heading} className="font-semibold">
        Rotating categories · {periodText(quarter, card.renewalDate)}
      </h2>
      <p>
        {covers}
        {entered ? <span className="text-ink-muted"> (entered by your household)</span> : null}
      </p>
      {schedule.activationRequired ? (
        <>
          <Field label="Switched on with the issuer" inline>
            <Switch
              checked={card.activatedQuarters?.[quarter] === true}
              onChange={(on) => report(repository.cards.setQuarterActivated(card.id, quarter, on))}
            />
          </Field>
          {schedule.activationUrl ? (
            <a
              href={schedule.activationUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center text-accent-text underline"
            >
              Open {template.issuerName}’s page
            </a>
          ) : null}
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setEditing(true)}>
          Set categories
        </Button>
        {entered ? (
          <Button
            size="sm"
            variant="quiet"
            onClick={() => report(repository.cards.setRotatingCategories(card.id, quarter, null))}
          >
            Use the catalog’s
          </Button>
        ) : null}
      </div>
      {editing ? (
        <OwnCategories
          card={card}
          schedule={schedule}
          today={today}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </section>
  );
}

interface Capped {
  rateId: string;
  name: string;
  terms: SpendCap;
}

function Caps({ card, template, today }: Props) {
  const catalog = useCatalog();
  const repository = useRepository();
  const report = useReport();
  const heading = useId();
  const capped: Capped[] = template.earningRates.flatMap((rate) =>
    rate.cap && inForce(rate, today)
      ? [{ rateId: rate.id, name: categoryNames(catalog, rate.categoryIds), terms: rate.cap }]
      : [],
  );
  const rotating = template.rotating;
  if (rotating?.cap) {
    capped.push({ rateId: rotating.id, name: 'Rotating categories', terms: rotating.cap });
  }
  if (capped.length === 0) return null;

  return (
    <section aria-labelledby={heading} className="grid gap-2">
      <h2 id={heading} className="font-semibold">
        Spend caps used up
      </h2>
      {capped.map(({ rateId, name, terms }) => {
        const periodKey = periodOn(terms.period, today, card.renewalDate).key;
        const reached = card.capReached?.[rateId]?.[periodKey] === true;
        return (
          <Field
            key={rateId}
            label={`${name} · ${periodText(periodKey, card.renewalDate)}`}
            hint={capFact({ terms, reached, periodKey })}
            inline
          >
            <Switch
              checked={reached}
              onChange={(on) =>
                report(repository.cards.setCapReached(card.id, rateId, periodKey, on))
              }
            />
          </Field>
        );
      })}
    </section>
  );
}

function Choices({ card, template, today }: Props) {
  const catalog = useCatalog();
  const repository = useRepository();
  const report = useReport();
  const heading = useId();
  const rates = template.earningRates.filter(
    (rate) => rate.choice?.pickedBy === 'member' && inForce(rate, today),
  );
  if (rates.length === 0) return null;
  const choose = (rateId: string, ids: string[]) =>
    report(repository.cards.setChosenCategories(card.id, rateId, ids.length > 0 ? ids : null));

  return (
    <section aria-labelledby={heading} className="grid gap-3">
      <h2 id={heading} className="font-semibold">
        Categories you picked
      </h2>
      {rates.map((rate) => {
        const slots = rate.choice?.slots ?? 1;
        const chosen = card.chosenCategories?.[rate.id] ?? [];
        const options = categoryOptions(catalog, rate.categoryIds);
        const label = `${rate.multiplier}x category`;
        return slots === 1 ? (
          <Field key={rate.id} label={label}>
            <Select
              value={chosen[0] ?? ''}
              onChange={(event) => choose(rate.id, event.target.value ? [event.target.value] : [])}
            >
              <option value="">Not picked</option>
              {options.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <SwitchList
            key={rate.id}
            legend={`${label}: pick up to ${slots}`}
            options={options}
            chosen={chosen}
            max={slots}
            onChange={(ids) => choose(rate.id, ids)}
          />
        );
      })}
    </section>
  );
}

export function EarningSections(props: Props) {
  return (
    <>
      <Rotating {...props} />
      <Caps {...props} />
      <Choices {...props} />
    </>
  );
}
