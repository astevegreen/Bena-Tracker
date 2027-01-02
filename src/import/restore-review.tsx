// The preview of a restore and its confirmation. Nothing is written before the confirm button. For a file and for a
// weekly snapshot alike: both arrive here as a checked backup.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRepository } from '../data/hooks.ts';
import type { RestoreResult } from '../data/repository.ts';
import { Button, Sheet, Skeleton, useToast } from '../ui/index.ts';
import type { CheckedBackup } from './check.ts';
import { planRestore, plural, type RestorePlan } from './plan.ts';

type Step =
  | { name: 'reading' }
  | { name: 'unreadable' }
  | { name: 'preview'; plan: RestorePlan; madeAt: string; changed?: boolean }
  | { name: 'restoring' }
  | { name: 'done'; result: RestoreResult }
  | { name: 'failed' };

const AGAIN =
  'The restore didn’t finish, so only part of the file may be in. Try again: restoring the same file twice ends the same as restoring it once.';

const CHANGED =
  'Your household changed while this was open, so nothing was restored yet. Look again, then confirm.';

/** What the preview says, to tell whether it still holds. */
const shown = ({ problems, warnings, rows, ledger, settingsChanges }: RestorePlan) =>
  JSON.stringify([problems, warnings, rows, ledger, settingsChanges]);

const restored = ({ eventsAdded, itemsWritten }: RestoreResult) =>
  `Restored: ${plural(eventsAdded, 'log entry', 'log entries')} added, ${plural(itemsWritten, 'other record')} written.`;

export interface RestoreReviewProps {
  backup: CheckedBackup;
  onClose: () => void;
}

export function RestoreReview({ backup, onClose }: RestoreReviewProps) {
  const repository = useRepository();
  const toast = useToast();
  const [step, setStep] = useState<Step>({ name: 'reading' });
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  /** The plan against the household as it is at this moment. */
  const plan = useCallback(async () => {
    const current = await repository.exportBackup();
    const madeAt = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: current.data.settings.timezone,
    }).format(new Date(backup.exportedAt));
    return { plan: planRestore(current.data, backup, repository.memberId), madeAt };
  }, [repository, backup]);

  /** A new number reads the household again. */
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    plan().then(
      (next) => {
        if (current) setStep({ name: 'preview', ...next });
      },
      () => {
        if (current) setStep({ name: 'unreadable' });
      },
    );
    return () => {
      current = false;
    };
  }, [plan, attempt]);

  /** `agreed`: the preview that was confirmed. `null` to try again, when a part of it may be in already. */
  const restore = async (agreed: RestorePlan | null) => {
    setStep({ name: 'restoring' });
    // It goes on when the sheet is closed, so then a toast says how it ended.
    try {
      // Planned again: someone may have changed something while the preview was open.
      const fresh = await plan();
      const changed = agreed !== null && shown(fresh.plan) !== shown(agreed);
      if (changed || fresh.plan.problems.length > 0) {
        if (open.current) setStep({ name: 'preview', ...fresh, changed });
        else toast.show({ message: CHANGED });
        return;
      }
      const result = await repository.restoreBackup(fresh.plan.backup);
      if (open.current) setStep({ name: 'done', result });
      else toast.show({ message: restored(result) });
    } catch {
      if (open.current) setStep({ name: 'failed' });
      else toast.show({ message: AGAIN });
    }
  };

  const ready =
    step.name === 'preview' && step.plan.problems.length === 0 && !step.plan.changesNothing;
  const status = {
    reading: 'Comparing the file with your household…',
    unreadable: 'Your household couldn’t be read, so nothing was changed. Try again.',
    preview: step.name === 'preview' && step.changed ? CHANGED : '',
    restoring:
      'Restoring… Keep the app open. Without a connection it finishes once you are back online.',
    done: step.name === 'done' ? restored(step.result) : '',
    failed: AGAIN,
  }[step.name];

  return (
    <Sheet
      open
      onClose={onClose}
      title="Restore from a backup"
      footer={
        <div className="flex gap-2">
          <Button onClick={onClose}>{ready ? 'Cancel' : 'Close'}</Button>
          {ready ? (
            <Button variant="primary" className="ml-auto" onClick={() => void restore(step.plan)}>
              Restore
            </Button>
          ) : null}
          {step.name === 'failed' ? (
            <Button variant="primary" className="ml-auto" onClick={() => void restore(null)}>
              Try again
            </Button>
          ) : null}
          {step.name === 'unreadable' ? (
            <Button
              variant="primary"
              className="ml-auto"
              onClick={() => {
                setStep({ name: 'reading' });
                setAttempt(attempt + 1);
              }}
            >
              Try again
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="grid gap-3">
        <p role="status">{status}</p>
        {step.name === 'reading' || step.name === 'restoring' ? <Skeleton /> : null}
        {step.name === 'preview' ? (
          <Preview plan={step.plan} madeAt={step.madeAt} partial={backup.partial} />
        ) : null}
      </div>
    </Sheet>
  );
}

function Preview({
  plan,
  madeAt,
  partial,
}: {
  plan: RestorePlan;
  madeAt: string;
  partial: boolean;
}) {
  const { rows, ledger, settingsChanges, warnings, problems, changesNothing } = plan;
  const entries = [
    ledger.newClaims > 0 ? plural(ledger.newClaims, 'new claim') : null,
    ledger.newUndos > 0 ? plural(ledger.newUndos, 'new undo', 'new undos') : null,
    ledger.alreadyHere > 0 ? `${ledger.alreadyHere} already here` : null,
  ].filter(Boolean);
  return (
    <>
      <p>
        File made {madeAt}.
        {partial ? ' It holds only some parts of a household; the rest stays as it is.' : ''}
      </p>
      {problems.length > 0 ? (
        <div role="alert" className="rounded-xl bg-danger-soft p-3 text-danger">
          <p className="font-medium">This file can’t be restored.</p>
          <ul className="list-disc pl-5">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : changesNothing ? (
        <p className="font-medium">Everything in this file is already here.</p>
      ) : (
        <p className="font-medium">Restoring adds and replaces. It deletes nothing.</p>
      )}
      {rows.length > 0 ? (
        <table className="w-full text-left text-sm tabular-nums">
          <caption className="sr-only">What the file holds, compared with your household</caption>
          <thead className="text-ink-muted">
            <tr>
              <th scope="col" className="py-1 font-normal">
                <span className="sr-only">Kind</span>
              </th>
              {['New', 'Replaced', 'Same'].map((name) => (
                <th key={name} scope="col" className="py-1 pl-2 text-right font-normal">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ label, added, replaced, unchanged }) => (
              <tr key={label}>
                <th scope="row" className="py-1.5 font-medium">
                  {label}
                </th>
                {[added, replaced, unchanged].map((count, index) => (
                  <td key={index} className="py-1.5 pl-2 text-right">
                    {count}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {entries.length > 0 ? <p>Log: {entries.join(', ')}.</p> : null}
      <p>
        {settingsChanges.length > 0
          ? `Household settings that change: ${settingsChanges.join(', ')}.`
          : 'Household settings stay the same.'}
      </p>
      {warnings.length > 0 ? (
        <ul className="grid gap-2 rounded-xl bg-notice-soft p-3 text-notice">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
