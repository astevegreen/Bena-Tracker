import { useLayoutEffect, useRef, useState, type SubmitEvent } from 'react';
import { useMembers, useRepository } from '../../../data/hooks.ts';
import { newId } from '../../../data/repository.ts';
import type { Member, MemberId } from '../../../shared/domain/index.ts';
import {
  Button,
  Field,
  IconButton,
  Sheet,
  Skeleton,
  TextInput,
  useToast,
} from '../../../ui/index.ts';
import { ChevronDownIcon } from '../../../ui/icons/chevron-down.tsx';
import { ChevronUpIcon } from '../../../ui/icons/chevron-up.tsx';
import { defineSettingsSection } from '../../types.ts';
import { useTextDraft } from '../household/draft.ts';
import { MembersHelp } from './help.tsx';
import { referencesTo } from './references.ts';

function MembersSection() {
  const members = useMembers();
  if (members.status === 'loading') return <Skeleton />;
  if (members.status === 'error') return <p>The list of people can’t be read.</p>;
  const sorted = members.value.toSorted(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name),
  );
  return <Members members={sorted} />;
}

interface Removal {
  member: Member;
  /** `null`: still looking. */
  named: string[] | null;
}

function Members({ members }: { members: readonly Member[] }) {
  const repository = useRepository();
  const toast = useToast();
  const [removal, setRemoval] = useState<Removal | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const moved = useRef<{ id: MemberId; by: -1 | 1 } | null>(null);

  const writing = (write: Promise<void>) => {
    write.catch(() => {
      toast.show({ message: 'That change couldn’t be saved.' });
    });
  };

  // Moving a row takes the focus off its button: put it back, or on the other one at the end of the list.
  useLayoutEffect(() => {
    const move = moved.current;
    if (!move) return;
    moved.current = null;
    const row = [...(list.current?.children ?? [])].find(
      (element) => element.getAttribute('data-member') === move.id,
    );
    const button = (by: number) =>
      row?.querySelector<HTMLButtonElement>(`button[data-move="${by}"]:not(:disabled)`);
    (button(move.by) ?? button(-move.by))?.focus();
  }, [members]);

  const move = (index: number, by: -1 | 1) => {
    const next = [...members];
    const [member] = next.splice(index, 1);
    if (!member) return;
    next.splice(index + by, 0, member);
    moved.current = { id: member.id, by };
    // Only the ones whose place changed.
    next.forEach(({ id, order }, place) => {
      if (order !== place) writing(repository.members.patch(id, { order: place }));
    });
  };

  const askToRemove = async (member: Member) => {
    setRemoval({ member, named: null });
    try {
      // The whole household, all years: an old claim counts too.
      const { data } = await repository.exportBackup();
      setRemoval((now) =>
        now?.member.id === member.id ? { member, named: referencesTo(data, member.id) } : now,
      );
    } catch {
      setRemoval(null);
      toast.show({ message: 'Your household couldn’t be read. Try again.' });
    }
  };

  return (
    <div className="grid gap-4">
      <p className="text-ink-muted">
        The people cards and credits can belong to. This list alone gives nobody access: the
        question mark above shows how to let someone sign in.
      </p>
      <ul ref={list} className="grid gap-4">
        {members.map((member, index) => (
          <MemberRow
            key={member.id}
            member={member}
            label={member.id === repository.memberId ? 'You' : `Person ${index + 1}`}
            onRename={(name) => writing(repository.members.patch(member.id, { name }))}
            onUp={index > 0 ? () => move(index, -1) : undefined}
            onDown={index < members.length - 1 ? () => move(index, 1) : undefined}
            onRemove={
              member.id === repository.memberId ? undefined : () => void askToRemove(member)
            }
          />
        ))}
      </ul>
      <AddPerson
        onAdd={(name) => {
          const order = Math.max(-1, ...members.map((member) => member.order)) + 1;
          writing(repository.members.put({ id: newId(), name, order }));
          toast.show({ message: `Added ${name}.` });
        }}
      />
      {removal ? (
        <RemoveSheet
          removal={removal}
          onClose={() => setRemoval(null)}
          onConfirm={() => {
            writing(repository.members.remove(removal.member.id));
            toast.show({ message: `Removed ${removal.member.name}.` });
            setRemoval(null);
          }}
        />
      ) : null}
    </div>
  );
}

interface MemberRowProps {
  member: Member;
  label: string;
  onRename: (name: string) => void;
  onUp: (() => void) | undefined;
  onDown: (() => void) | undefined;
  onRemove: (() => void) | undefined;
}

function MemberRow({ member, label, onRename, onUp, onDown, onRemove }: MemberRowProps) {
  const name = useTextDraft(member.name);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (name.value.trim() === '') {
      setError('Enter a first name.');
      input.current?.focus();
      return;
    }
    if (name.changed !== null) onRename(name.changed);
    name.reset();
    // The button that was tapped goes away.
    input.current?.focus();
  };

  return (
    <li data-member={member.id} className="grid gap-1">
      <form onSubmit={submit} noValidate className="grid gap-2">
        <div className="flex items-end gap-1">
          <div className="min-w-0 flex-1">
            <Field label={label} error={error}>
              <TextInput
                ref={input}
                value={name.value}
                onChange={(event) => {
                  setError(undefined);
                  name.set(event.target.value);
                }}
                maxLength={200}
                autoComplete="off"
              />
            </Field>
          </div>
          <IconButton
            label={`Move ${member.name} up`}
            data-move={-1}
            disabled={!onUp}
            onClick={onUp}
          >
            <ChevronUpIcon />
          </IconButton>
          <IconButton
            label={`Move ${member.name} down`}
            data-move={1}
            disabled={!onDown}
            onClick={onDown}
          >
            <ChevronDownIcon />
          </IconButton>
        </div>
        {name.changed !== null || onRemove ? (
          <div className="flex flex-wrap gap-2">
            {name.changed !== null ? (
              <Button size="sm" variant="primary" type="submit">
                Save name
              </Button>
            ) : null}
            {onRemove ? (
              <Button
                size="sm"
                variant="quiet"
                aria-label={`Remove ${member.name}`}
                onClick={onRemove}
              >
                Remove
              </Button>
            ) : null}
          </div>
        ) : null}
      </form>
    </li>
  );
}

function AddPerson({ onAdd }: { onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      noValidate
      aria-label="Add a person"
      className="grid gap-2 border-t border-line pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        const added = name.trim();
        if (added === '') {
          setError('Enter a first name.');
          input.current?.focus();
          return;
        }
        onAdd(added);
        setName('');
      }}
    >
      <Field label="New person’s first name" error={error}>
        <TextInput
          ref={input}
          value={name}
          onChange={(event) => {
            setError(undefined);
            setName(event.target.value);
          }}
          maxLength={200}
          autoComplete="off"
        />
      </Field>
      <Button type="submit" className="justify-self-start">
        Add person
      </Button>
    </form>
  );
}

function RemoveSheet({
  removal: { member, named },
  onClose,
  onConfirm,
}: {
  removal: Removal;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const free = named !== null && named.length === 0;
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Remove ${member.name}?`}
      footer={
        <div className="flex gap-2">
          <Button onClick={onClose}>{free ? 'Cancel' : 'OK'}</Button>
          {free ? (
            <Button variant="danger" className="ml-auto" onClick={onConfirm}>
              Remove
            </Button>
          ) : null}
        </div>
      }
    >
      <div role="status">
        {named === null ? (
          <p>Looking for their cards and claims…</p>
        ) : free ? (
          <p>No card, claim or other record names them.</p>
        ) : (
          <p>
            {member.name} can’t be removed, because they are named on {named.join(', ')}. You can
            rename them instead.
          </p>
        )}
      </div>
    </Sheet>
  );
}

export default defineSettingsSection({
  id: 'members',
  order: 20,
  page: 'household',
  title: 'People',
  Component: MembersSection,
  Help: MembersHelp,
});
