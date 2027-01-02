import { useId, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
import {
  useCards,
  useCatalog,
  useMembers,
  useRepository,
  useSettings,
  useToday,
} from '../data/hooks.ts';
import { newId } from '../data/repository.ts';
import type { CardInstance, HouseholdSettings, IsoDate, Member } from '../shared/domain/index.ts';
import { Button, EmptyState, Sheet, Skeleton, useToast } from '../ui/index.ts';
import { BonusSection } from './bonus-section.tsx';
import type { CardEditorProps } from './card-editor.tsx';
import { DetailsFields, feeIsWaived, feeText } from './details-fields.tsx';
import {
  checkDetails,
  detailsOfCard,
  detailsPatch,
  merged,
  newCard,
  newDetails,
  type Details,
  type DetailsErrors,
  type Edits,
} from './details.ts';
import { EarningSections } from './earning-section.tsx';
import { ManageSection } from './manage-section.tsx';
import { productName, productOn, products } from './products.ts';
import { focusFirstError, useReport } from './use-report.ts';

interface Household {
  members: readonly Member[];
  settings: HouseholdSettings;
  today: IsoDate;
}

const same = (a: Details[keyof Details], b: Details[keyof Details]) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((id) => b.includes(id))
    : a === b;

/** What this person changed in the form, and the errors next to its fields. */
function useEdits() {
  const [edits, setEdits] = useState<Edits>({});
  const [errors, setErrors] = useState<DetailsErrors>({});
  const form = useRef<HTMLFormElement>(null);
  /** `base`: the form without this change. A field put back to what it was is not a change. */
  const change = <K extends keyof Details>(key: K, value: Details[K], base?: Details) => {
    setEdits((current) => {
      const { [key]: _, ...rest } = current;
      return base && same(base[key], value) ? rest : { ...rest, [key]: value };
    });
    setErrors(({ [key]: _, ...rest }) => rest);
  };
  /** Shows the errors and focuses the first. `false`: there are none. */
  const refuse = (found: DetailsErrors) => {
    setErrors(found);
    return focusFirstError(form.current, found);
  };
  return { edits, errors, form, change, refuse };
}

interface FrameProps {
  title: string;
  onClose: () => void;
  formId: string;
  save: string;
  children: ReactNode;
}

function Frame({ title, onClose, formId, save, children }: FrameProps) {
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <Button variant="primary" type="submit" form={formId} full>
          {save}
        </Button>
      }
    >
      {children}
    </Sheet>
  );
}

function AddCard({ members, settings, today, onClose }: Household & { onClose: () => void }) {
  const catalog = useCatalog();
  const repository = useRepository();
  const report = useReport();
  const toast = useToast();
  const formId = useId();
  const { edits, errors, form, change, refuse } = useEdits();
  const draft = newDetails(members, today, edits);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (refuse(checkDetails(draft, today))) return;
    const card = newCard(newId(), draft);
    report(repository.cards.put(card));
    toast.show({ message: `Added ${card.label}` });
    onClose();
  };

  return (
    <Frame title="Add card" onClose={onClose} formId={formId} save="Add card">
      <form ref={form} id={formId} onSubmit={submit} noValidate className="grid gap-4">
        <DetailsFields
          draft={draft}
          errors={errors}
          members={members}
          choices={products(catalog)}
          template={catalog.cards[draft.templateId]}
          householdWaived={settings.feeWaived}
          onChange={(key, value) => change(key, value)}
        />
      </form>
    </Frame>
  );
}

function EditCard({
  card,
  members,
  settings,
  today,
  onClose,
}: Household & { card: CardInstance; onClose: () => void }) {
  const catalog = useCatalog();
  const repository = useRepository();
  const report = useReport();
  const toast = useToast();
  const formId = useId();
  const detailsHeading = useId();
  const { edits, errors, form, change, refuse } = useEdits();
  const base = detailsOfCard(card);
  const draft = merged(base, edits);
  const template = productOn(card, catalog, today);
  const fee = template ? feeText(template, feeIsWaived(draft, settings.feeWaived)) : null;
  const open = card.status === 'open';

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (refuse(checkDetails(draft, today, card))) return;
    const patch = detailsPatch(card, edits);
    if (Object.keys(patch).length > 0) {
      report(repository.cards.patch(card.id, patch));
      toast.show({ message: `Saved ${draft.label.trim()}` });
    }
    onClose();
  };

  return (
    <Frame title={card.label} onClose={onClose} formId={formId} save="Save details">
      <div className="grid gap-6">
        <p className="text-ink-muted">
          {productName(template)}
          {fee ? ` · ${fee}` : ''}
        </p>
        <BonusSection card={card} today={today} />
        {open && template ? (
          <EarningSections card={card} template={template} today={today} />
        ) : null}
        <section aria-labelledby={detailsHeading} className="grid gap-4">
          <h2 id={detailsHeading} className="font-semibold">
            Details
          </h2>
          <form ref={form} id={formId} onSubmit={submit} noValidate className="grid gap-4">
            <DetailsFields
              draft={draft}
              errors={errors}
              members={members}
              template={template}
              householdWaived={settings.feeWaived}
              onChange={(key, value) => change(key, value, base)}
            />
          </form>
        </section>
        <ManageSection card={card} today={today} onDeleted={onClose} />
      </div>
    </Frame>
  );
}

function Message({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open onClose={onClose} title="Card">
      {children}
    </Sheet>
  );
}

export default function Editor({ cardId, onClose }: CardEditorProps) {
  const cards = useCards();
  const members = useMembers();
  const settings = useSettings();
  const today = useToday();

  if ([cards, members, settings, today].some((part) => part.status === 'error')) {
    return (
      <Message onClose={onClose}>
        <EmptyState title="The card can’t be read" />
      </Message>
    );
  }
  if (
    cards.status !== 'ready' ||
    members.status !== 'ready' ||
    settings.status !== 'ready' ||
    today.status !== 'ready'
  ) {
    return (
      <Message onClose={onClose}>
        <Skeleton />
      </Message>
    );
  }

  const household: Household = {
    members: members.value.toSorted((a, b) => a.order - b.order),
    settings: settings.value,
    today: today.value,
  };
  if (cardId === null) return <AddCard {...household} onClose={onClose} />;
  const card = cards.value.find((other) => other.id === cardId);
  if (!card) {
    return (
      <Message onClose={onClose}>
        <EmptyState title="This card is no longer here" />
      </Message>
    );
  }
  return <EditCard {...household} card={card} onClose={onClose} />;
}
