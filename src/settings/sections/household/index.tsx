import { useId, useRef, useState, type SubmitEvent } from 'react';
import { useRepository, useSettings } from '../../../data/hooks.ts';
import type { HouseholdSettings, Patch } from '../../../shared/domain/index.ts';
import { Button, Field, Skeleton, Switch, TextInput, useToast } from '../../../ui/index.ts';
import { defineSettingsSection } from '../../types.ts';
import { useTextDraft } from './draft.ts';
import { TimeZoneSheet, zoneName } from './time-zone-sheet.tsx';

/** A number followed by words, as in `12 Oak Street`. A ZIP code alone is not one. */
const looksLikeStreet = (area: string) => /^\s*\d{1,4}[a-z]?\s+\p{L}/iu.test(area);

function HouseholdSection() {
  const settings = useSettings();
  if (settings.status === 'loading') return <Skeleton />;
  if (settings.status === 'error') return <p>The household’s settings can’t be read.</p>;
  return <Household settings={settings.value} />;
}

function Household({ settings }: { settings: HouseholdSettings }) {
  const repository = useRepository();
  const toast = useToast();
  const name = useTextDraft(settings.name);
  const homeArea = useTextDraft(settings.homeArea ?? '');
  const [nameError, setNameError] = useState<string>();
  const [picking, setPicking] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const zoneLabel = useId();

  /** Only the fields given: someone else may be changing another one. */
  const save = (patch: Patch<HouseholdSettings>) => {
    toast.show({ message: 'Saved.' });
    repository.settings.patch(patch).catch(() => {
      toast.show({ message: 'That change couldn’t be saved.' });
    });
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (name.value.trim() === '') {
      setNameError('Give the household a name.');
      nameInput.current?.focus();
      return;
    }
    const patch: Patch<HouseholdSettings> = {
      ...(name.changed !== null && { name: name.changed }),
      ...(homeArea.changed !== null && { homeArea: homeArea.changed || null }),
    };
    name.reset();
    homeArea.reset();
    if (Object.keys(patch).length > 0) save(patch);
    else toast.show({ message: 'Nothing to save.' });
  };

  return (
    <div className="grid gap-5">
      <Field
        label="Fee-waived mode"
        hint="For a household that pays no annual fees. Annual fees and keep-or-cancel verdicts are then hidden. A card can override this for itself."
        inline
      >
        <Switch checked={settings.feeWaived} onChange={(feeWaived) => save({ feeWaived })} />
      </Field>

      <div role="group" aria-labelledby={zoneLabel} className="grid gap-1.5">
        <p id={zoneLabel} className="font-medium">
          Time zone
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0">{zoneName(settings.timezone)}</p>
          <Button onClick={() => setPicking(true)}>Change</Button>
        </div>
        <p className="text-sm text-ink-muted">
          Every reset date, period and calendar day follows this zone, for everyone.
        </p>
      </div>
      {picking ? (
        <TimeZoneSheet
          current={settings.timezone}
          onSave={(timezone) => save({ timezone })}
          onClose={() => setPicking(false)}
        />
      ) : null}

      <form onSubmit={submit} noValidate aria-label="Name and area" className="grid gap-4">
        <Field label="Household name" error={nameError}>
          <TextInput
            ref={nameInput}
            name="name"
            value={name.value}
            onChange={(event) => {
              setNameError(undefined);
              name.set(event.target.value);
            }}
            maxLength={200}
            autoComplete="off"
          />
        </Field>
        <Field
          label="General area (optional)"
          hint={
            looksLikeStreet(homeArea.value)
              ? 'This looks like a street address. A city or ZIP code is enough.'
              : 'Used for search links. A city or ZIP code is enough: leave out your street address.'
          }
        >
          <TextInput
            name="homeArea"
            value={homeArea.value}
            onChange={(event) => homeArea.set(event.target.value)}
            maxLength={200}
            autoComplete="off"
          />
        </Field>
        <Button type="submit" variant="primary" className="justify-self-start">
          Save
        </Button>
      </form>
    </div>
  );
}

export default defineSettingsSection({
  id: 'household',
  order: 10,
  page: 'household',
  title: 'Household',
  Component: HouseholdSection,
});
