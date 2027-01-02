import { useEffect, useRef, useState } from 'react';
import { useService, useSettings } from '../../../data/hooks.ts';
import { useSessionValue } from '../../../data/session-context.tsx';
import type { CheckedBackup, RestoreReview, SaveOutcome } from '../../../import/index.ts';
import { ServiceError, type SnapshotInfo } from '../../../shared/api/index.ts';
import { Button, Skeleton } from '../../../ui/index.ts';
import { defineSettingsSection } from '../../types.ts';
import { dayOfSnapshot, GONE, problemWords, sizeText } from './words.ts';

/** Loaded when the section shows, so that a tap doesn't wait for it: a browser shares only right after a tap. */
const load = () => import('../../../import/index.ts');
type Files = Awaited<ReturnType<typeof load>>;

type List =
  | { status: 'loading' }
  | { status: 'ready'; snapshots: SnapshotInfo[] }
  | { status: 'failed'; words: string; retrying?: boolean };

type Kind = 'download' | 'restore';

interface Saved {
  files: Files;
  file: File;
  outcome: SaveOutcome;
}

interface Picked {
  backup: CheckedBackup;
  Review: typeof RestoreReview;
}

const SAID: Record<SaveOutcome, (name: string) => string> = {
  downloaded: (name) => `${name} is in your downloads.`,
  shared: (name) => `Shared ${name}.`,
  cancelled: (name) => `Not shared. ${name} is ready.`,
  share_failed: (name) => `${name} is ready. Tap Share to save it.`,
};

// Not `disabled`: a disabled button drops the focus, and the review gives it back to the button that opened it.
const WAITING = 'aria-disabled:opacity-50';

function SnapshotsSection() {
  const service = useService();
  const settings = useSettings();
  const demo = useSessionValue().session.kind === 'demo';
  const [list, setList] = useState<List>({ status: 'loading' });
  /** A new number fetches the list again. */
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<{ id: string; kind: Kind } | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<{ words: string; details?: string[] } | null>(null);
  const alert = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLDivElement>(null);
  /** Set when the button that was tapped is about to go away: where the focus goes instead. */
  const focus = useRef<'list' | 'alert' | null>(null);
  const open = useRef(true);
  const working = useRef(false);

  useEffect(() => {
    open.current = true;
    // A failure shows when a button is tapped.
    load().catch(() => undefined);
    return () => {
      open.current = false;
    };
  }, []);

  useEffect(() => {
    let current = true;
    service.snapshots.list().then(
      (snapshots) => {
        if (!current) return;
        const newest = snapshots.toSorted((a, b) => Date.parse(b.takenAt) - Date.parse(a.takenAt));
        setList({ status: 'ready', snapshots: newest });
      },
      (error: unknown) => {
        if (current) setList({ status: 'failed', words: problemWords(error, 'list', demo) });
      },
    );
    return () => {
      current = false;
    };
  }, [service, demo, attempt]);

  useEffect(() => {
    if (focus.current === 'alert' && problem) {
      focus.current = null;
      alert.current?.focus();
    } else if (focus.current === 'list' && list.status === 'ready') {
      focus.current = null;
      shown.current?.focus();
    }
  }, [list, problem]);

  const act = async (snapshot: SnapshotInfo, kind: Kind) => {
    if (working.current) return;
    working.current = true;
    setBusy({ id: snapshot.id, kind });
    setSaved(null);
    setProblem(null);
    try {
      const [files, backup] = await Promise.all([load(), service.snapshots.download(snapshot.id)]);
      // Left the screen meanwhile: nothing should be saved or opened behind it.
      if (!open.current) return;
      const checked = kind === 'restore' ? files.checkBackup(backup) : null;
      if (checked === null) {
        const file = files.backupFile(backup, new Date(snapshot.takenAt));
        const outcome = await files.saveFile(file);
        setSaved({ files, file, outcome });
      } else if (checked.ok) {
        setPicked({ backup: checked.backup, Review: files.RestoreReview });
      } else {
        setProblem({
          words: 'This snapshot can’t be restored. Nothing was changed.',
          details: checked.problems,
        });
      }
    } catch (error) {
      if (!open.current) return;
      if (error instanceof ServiceError && error.code === 'not_found') {
        focus.current = 'alert';
        setProblem({ words: GONE });
        setAttempt((n) => n + 1);
      } else {
        setProblem({ words: problemWords(error, 'fetch', demo) });
      }
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  const timezone = settings.value?.timezone;

  return (
    <div className="grid gap-3">
      <p>
        Each week a copy of your household is saved, and the latest few are kept. Restoring one adds
        and replaces. It deletes nothing, and you see what it will do before anything changes.
      </p>
      {demo ? (
        <p className="text-sm text-ink-muted">
          This is the demo: nothing is saved weekly, and the snapshot here is made from the sample
          data.
        </p>
      ) : null}

      {list.status === 'failed' ? (
        <div className="grid justify-items-start gap-2">
          <p role="alert">{list.words}</p>
          {/* Stays while it tries, so that the focus stays with it when it fails again. */}
          <Button
            aria-disabled={list.retrying === true}
            className={WAITING}
            onClick={() => {
              if (list.retrying) return;
              focus.current = 'list';
              setList({ ...list, retrying: true });
              setAttempt((n) => n + 1);
            }}
          >
            {list.retrying ? 'Trying…' : 'Try again'}
          </Button>
        </div>
      ) : list.status === 'loading' || settings.status === 'loading' ? (
        <Skeleton />
      ) : (
        <div ref={shown} tabIndex={-1}>
          {list.snapshots.length === 0 ? (
            <p>
              No snapshots yet. That is normal at first: one is taken each week, on a Thursday.
              Until then, Export above makes a backup.
            </p>
          ) : (
            <ul aria-label="Weekly snapshots" className="divide-y divide-line">
              {list.snapshots.map((snapshot) => {
                const day = timezone
                  ? dayOfSnapshot(snapshot.takenAt, timezone)
                  : snapshot.takenAt.slice(0, 10);
                const button = (kind: Kind, name: string) => (
                  <Button
                    aria-label={`${name} the snapshot of ${day}`}
                    aria-disabled={busy !== null}
                    className={WAITING}
                    onClick={() => void act(snapshot, kind)}
                  >
                    {name}
                  </Button>
                );
                return (
                  <li
                    key={snapshot.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <p className="font-medium">{day}</p>
                      <p className="text-sm text-ink-muted tabular-nums">
                        {sizeText(snapshot.bytes)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {button('download', 'Download')}
                      {button('restore', 'Restore')}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <p role="status" className="wrap-break-word">
        {busy ? 'Fetching the snapshot…' : saved ? SAID[saved.outcome](saved.file.name) : ''}
      </p>
      {saved && saved.files.canShareFile(saved.file) ? (
        <div className="flex flex-wrap gap-2">
          {saved.outcome === 'shared' ? null : (
            <Button
              variant="primary"
              onClick={() => {
                // Straight from the tap, with the file already made.
                void saved.files
                  .saveFile(saved.file)
                  .then((outcome) => setSaved({ ...saved, outcome }));
              }}
            >
              Share
            </Button>
          )}
          <Button
            onClick={() => {
              saved.files.downloadFile(saved.file);
              setSaved({ ...saved, outcome: 'downloaded' });
            }}
          >
            Download instead
          </Button>
        </div>
      ) : null}
      {problem ? (
        <div
          ref={alert}
          role="alert"
          tabIndex={-1}
          className="rounded-xl bg-danger-soft p-3 wrap-break-word text-danger"
        >
          <p className="font-medium">{problem.words}</p>
          {problem.details ? (
            <ul className="list-disc pl-5">
              {problem.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {picked ? <picked.Review backup={picked.backup} onClose={() => setPicked(null)} /> : null}
    </div>
  );
}

export default defineSettingsSection({
  id: 'snapshots',
  order: 30,
  page: 'data',
  title: 'Weekly snapshots',
  Component: SnapshotsSection,
});
