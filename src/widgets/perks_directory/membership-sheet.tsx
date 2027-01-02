// Edits one person's standing in a programme, or adds one they joined without a card.
import { useId, useRef, useState, type SubmitEvent } from 'react';
import type { Catalog, Enrollment, Member } from '../../shared/domain/index.ts';
import { Button, Field, Select, Sheet, TextInput } from '../../ui/index.ts';
import { detailsOf, type Details, type EnrollmentActions } from './actions.ts';
import type { EnrollmentKey, Membership } from './enrollment.ts';
import { STATES } from './sign-up.tsx';

export interface SheetTarget {
  member: Member;
  /** The ones listed now, which adding leaves out. */
  memberships: readonly Membership[];
  /** Absent: adding one. */
  editing?: Membership | undefined;
}

export interface MembershipSheetProps {
  catalog: Catalog;
  target: SheetTarget;
  actions: EnrollmentActions;
  onClose: () => void;
}

const NO_NUMBERS = 'Leave out membership numbers.';

export function MembershipSheet({ catalog, target, actions, onClose }: MembershipSheetProps) {
  const { member, memberships, editing } = target;
  const formId = useId();
  const programField = useRef<HTMLSelectElement>(null);
  // Kept from the first render: a change made elsewhere must not look like one of this form's.
  const [opened] = useState(() => detailsOf(editing?.record));
  const adding = !editing;
  const [draft, setDraft] = useState<Details>(() =>
    adding ? { ...opened, state: 'enrolled' } : opened,
  );
  const stateField = useRef<HTMLSelectElement>(null);
  const [unsaid, setUnsaid] = useState(false);
  const [programId, setProgramId] = useState('');
  const [missing, setMissing] = useState(false);

  const offered = Object.values(catalog.loyalty)
    .filter((program) => !memberships.some((listed) => listed.program.id === program.id))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  // One joined without a card can be taken away again; one a card gives stays listed anyway.
  const removable = editing && editing.from.length === 0 && editing.records.length > 0;
  const subject = editing ? `${editing.program.name} · ${member.name}` : '';

  const bind = (field: keyof Details) => ({
    value: draft[field],
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      setDraft((current) => ({ ...current, [field]: value }));
    },
  });

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!editing && !programId) {
      setMissing(true);
      programField.current?.focus();
      return;
    }
    const typed = Boolean(draft.tier.trim() || draft.expiresOn || draft.notes.trim());
    if (!draft.state && typed) {
      setUnsaid(true);
      stateField.current?.focus();
      return;
    }
    // One picked here may have been recorded since the list was made.
    const found = editing ?? memberships.find((listed) => listed.program.id === programId);
    const key: EnrollmentKey = found?.key ?? {
      memberId: member.id,
      kind: 'loyalty',
      targetId: programId,
      cardIds: [],
    };
    actions.save(key, found?.records ?? [], opened, draft);
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={editing ? `${editing.program.name}, ${member.name}` : `Add a program, ${member.name}`}
      footer={
        <div className="flex gap-2">
          {removable ? (
            <Button
              variant="danger"
              onClick={() => {
                actions.remove(editing.records, subject);
                onClose();
              }}
            >
              Remove
            </Button>
          ) : null}
          <Button variant="primary" type="submit" form={formId} className="ml-auto">
            Save
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="grid gap-4">
        {editing ? null : (
          <Field label="Program" error={missing && !programId ? 'Pick a program.' : undefined}>
            <Select
              ref={programField}
              value={programId}
              onChange={(event) => setProgramId(event.target.value)}
            >
              <option value="">Pick one</option>
              {offered.map((program) => (
                <option key={program.id} value={program.id}>
                  {program.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label="Enrollment"
          error={unsaid && !draft.state ? 'Pick whether they are enrolled.' : undefined}
        >
          <Select ref={stateField} {...bind('state')}>
            {editing && !editing.record ? <option value="">Not recorded</option> : null}
            {(Object.keys(STATES) as Enrollment['state'][]).map((state) => (
              <option key={state} value={state}>
                {STATES[state]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Current tier (optional)">
          <TextInput {...bind('tier')} maxLength={200} autoComplete="off" />
        </Field>
        <Field label="Status expires (optional)">
          <TextInput {...bind('expiresOn')} type="date" />
        </Field>
        <Field label="Notes (optional)" hint={NO_NUMBERS}>
          <TextInput {...bind('notes')} maxLength={4000} autoComplete="off" />
        </Field>
      </form>
    </Sheet>
  );
}
