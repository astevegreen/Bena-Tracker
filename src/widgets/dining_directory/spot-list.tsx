// The restaurants the household has confirmed itself. Shared, and searched on the device.
import { useId, useRef, useState } from 'react';
import { useMembers, useRepository, useToday } from '../../data/hooks.ts';
import { useLive } from '../../data/live.ts';
import { newId } from '../../data/repository.ts';
import type { DiningSpot } from '../../shared/domain/index.ts';
import {
  Button,
  Card,
  EmptyState,
  Field,
  Sheet,
  Skeleton,
  TextInput,
  useToast,
} from '../../ui/index.ts';
import { SpotForm } from './spot-form.tsx';
import { SpotRow } from './spot-row.tsx';
import { detailsOf, findSpots, isInCity, patchOf, type Draft } from './spots.ts';

const TITLE = 'Your spots';

/** The sheet that is open: the form for a new or an existing spot, or the question before a delete. */
type Open = { form: DiningSpot | 'new' } | { confirm: DiningSpot } | null;

export function SpotList({ city }: { city: string }) {
  const repository = useRepository();
  const spots = useLive(repository.diningSpots);
  const members = useMembers();
  const today = useToday();
  const toast = useToast();
  const [open, setOpen] = useState<Open>(null);
  const [query, setQuery] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const othersId = useId();

  if ([spots, members, today].some((part) => part.status === 'error')) {
    return (
      <Card title={TITLE}>
        <EmptyState title="The spots can’t be read" />
      </Card>
    );
  }
  if (spots.status !== 'ready' || members.status !== 'ready' || today.status !== 'ready') {
    return (
      <Card title={TITLE}>
        <Skeleton />
      </Card>
    );
  }

  const found = findSpots(spots.value, query, city);
  const wanted = city.trim();
  const noneThere = wanted !== '' && !spots.value.some((spot) => isInCity(spot, wanted));
  const report = (saved: Promise<void>, failure: string) => {
    saved.catch(() => toast.show({ message: failure }));
  };
  const close = () => setOpen(null);

  const save = (draft: Draft, opened: Draft) => {
    const editing = open && 'form' in open && open.form !== 'new' ? open.form : null;
    const saved = editing
      ? repository.diningSpots.patch(editing.id, patchOf(opened, draft))
      : repository.diningSpots.put({
          id: newId(),
          ...detailsOf(draft),
          addedBy: repository.memberId,
          verifiedOn: today.value,
        });
    report(saved, 'That could not be saved.');
    close();
  };

  const remove = (spot: DiningSpot) => {
    report(repository.diningSpots.remove(spot.id), 'That could not be deleted.');
    close();
    // What held the focus is about to leave its place.
    setTimeout(() => addButton.current?.focus({ preventScroll: true }));
  };

  const confirm = (spot: DiningSpot) => {
    report(
      repository.diningSpots.patch(spot.id, { verifiedOn: today.value }),
      'That could not be saved.',
    );
    toast.show({
      message: `Confirmed today · ${spot.name}`,
      action: {
        label: 'Undo',
        onAction: () =>
          repository.diningSpots.patch(spot.id, { verifiedOn: spot.verifiedOn ?? null }),
      },
    });
  };

  return (
    <Card
      title={TITLE}
      action={
        <Button ref={addButton} size="sm" onClick={() => setOpen({ form: 'new' })}>
          Add spot
        </Button>
      }
    >
      {spots.value.length === 0 ? (
        <EmptyState title="No spots yet">
          Restaurants that someone here has confirmed can be kept here for everyone.
        </EmptyState>
      ) : (
        <>
          <Field label="Search your spots">
            <TextInput
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
            />
          </Field>
          <p role="status" className="sr-only">
            {query.trim() ? `${found.length} of ${spots.value.length} spots shown` : ''}
          </p>
          {noneThere ? <p className="mt-3 wrap-break-word">No saved spots in {wanted}</p> : null}
          {noneThere && found.length > 0 ? (
            <p id={othersId} className="mt-3 text-sm font-medium text-ink-muted">
              Other cities
            </p>
          ) : null}
          {found.length === 0 ? (
            <EmptyState title="No spots match that search" />
          ) : (
            <ul
              aria-label={noneThere ? undefined : TITLE}
              aria-labelledby={noneThere ? othersId : undefined}
              className="divide-y divide-line"
            >
              {found.map((spot) => (
                <SpotRow
                  key={spot.id}
                  spot={spot}
                  today={today.value}
                  addedBy={members.value.find((member) => member.id === spot.addedBy)?.name}
                  onConfirm={() => confirm(spot)}
                  onEdit={() => setOpen({ form: spot })}
                />
              ))}
            </ul>
          )}
        </>
      )}
      {open && 'form' in open ? (
        <SpotForm
          spot={open.form === 'new' ? undefined : open.form}
          city={city}
          onSave={save}
          onDelete={
            open.form === 'new' ? undefined : () => setOpen({ confirm: open.form as DiningSpot })
          }
          onClose={close}
        />
      ) : null}
      {open && 'confirm' in open ? (
        <Sheet
          open
          onClose={close}
          title="Delete spot?"
          footer={
            <div className="flex justify-end gap-2">
              <Button onClick={close} data-autofocus="">
                Keep it
              </Button>
              <Button variant="danger" onClick={() => remove(open.confirm)}>
                Delete spot
              </Button>
            </div>
          }
        >
          <p>
            {open.confirm.name}, {open.confirm.city}, is removed for everyone in the household. This
            can’t be undone.
          </p>
        </Sheet>
      ) : null}
    </Card>
  );
}
