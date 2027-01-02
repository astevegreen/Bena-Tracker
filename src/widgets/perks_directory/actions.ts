// Every change to an enrollment record: one tap to mark, the sheet's save, and removal, each reported when refused.
import { useRepository } from '../../data/hooks.ts';
import type { Enrollment, Patch } from '../../shared/domain/index.ts';
import { useToast } from '../../ui/index.ts';
import { newEnrollment, type EnrollmentKey } from './enrollment.ts';

export interface Details {
  /** `''`: nothing is recorded, and the form hasn't said. */
  state: Enrollment['state'] | '';
  tier: string;
  expiresOn: string;
  notes: string;
}

export function detailsOf(record: Enrollment | undefined): Details {
  return {
    state: record?.state ?? '',
    tier: record?.tier ?? '',
    expiresOn: record?.expiresOn ?? '',
    notes: record?.notes ?? '',
  };
}

/** A filled-in field as it is stored; an empty one is left out. */
function fieldsOf({ state, tier, expiresOn, notes }: Details) {
  return {
    ...(state ? { state } : {}),
    ...(tier.trim() ? { tier: tier.trim() } : {}),
    ...(expiresOn ? { expiresOn } : {}),
    ...(notes.trim() ? { notes: notes.trim() } : {}),
  };
}

/** Only what the form changed, `null` to clear, so that someone else's edit of another field survives. */
export function patchOf(opened: Details, draft: Details): Patch<Enrollment> {
  const before: Partial<Enrollment> = fieldsOf(opened);
  const after: Partial<Enrollment> = fieldsOf(draft);
  return Object.fromEntries(
    (['state', 'tier', 'expiresOn', 'notes'] as const)
      .filter((key) => before[key] !== after[key])
      .map((key) => [key, after[key] ?? null]),
  );
}

export function useEnrollmentActions() {
  const { enrollments } = useRepository();
  const toast = useToast();
  const report = (saved: Promise<unknown>, failure = 'That could not be saved.') => {
    saved.catch(() => toast.show({ message: failure }));
  };
  const setStates = (records: readonly Enrollment[], state: Enrollment['state']) =>
    Promise.all(
      records
        .filter((record) => record.state !== state)
        .map((record) => enrollments.patch(record.id, { state })),
    );

  return {
    /** Marks it enrolled, or not, with Undo. `subject` names it in the toast. */
    mark(
      key: EnrollmentKey,
      records: readonly Enrollment[],
      state: Enrollment['state'],
      subject: string,
    ) {
      const created = records.length === 0 ? newEnrollment(key, { state }) : undefined;
      report(created ? enrollments.put(created) : setStates(records, state));
      const undo = () =>
        created
          ? enrollments.remove(created.id)
          : Promise.all(
              records
                .filter((record) => record.state !== state)
                .map((record) => enrollments.patch(record.id, { state: record.state })),
            );
      const done = state === 'enrolled' ? 'Enrolled' : 'Marked not enrolled';
      toast.show({
        message: `${done} · ${subject}`,
        action: { label: 'Undo', onAction: undo },
      });
    },

    save(key: EnrollmentKey, records: readonly Enrollment[], opened: Details, draft: Details) {
      const [record] = records;
      if (!record) {
        // Without a word on whether they are enrolled, there is nothing to record.
        const { state } = draft;
        if (state) report(enrollments.put(newEnrollment(key, { ...fieldsOf(draft), state })));
        return;
      }
      const changes = patchOf(opened, draft);
      if (Object.keys(changes).length === 0) return;
      report(enrollments.patch(record.id, changes));
      // A change of state goes to the other records too, so that none contradicts it.
      if (draft.state && changes.state) report(setStates(records.slice(1), draft.state));
    },

    remove(records: readonly Enrollment[], subject: string) {
      report(
        Promise.all(records.map((record) => enrollments.remove(record.id))),
        'That could not be removed.',
      );
      toast.show({
        message: `Removed · ${subject}`,
        action: {
          label: 'Undo',
          onAction: () => Promise.all(records.map((record) => enrollments.put(record))),
        },
      });
    },
  };
}

export type EnrollmentActions = ReturnType<typeof useEnrollmentActions>;
