import { useEffect, useState } from 'react';
import { useCatalog, useRepository } from '../../../data/hooks.ts';
import { Button } from '../../../ui/index.ts';
import { defineSettingsSection } from '../../types.ts';
import type { SaveOutcome } from '../../../import/save-file.ts';

/** Loaded when the section shows, so that a tap doesn't wait for it: a browser shares only right after a tap. */
const load = () => import('../../../import/index.ts');
type Files = Awaited<ReturnType<typeof load>>;

type Result = { files: Files; file: File; outcome: SaveOutcome } | { outcome: 'failed' };

const SAID: Record<SaveOutcome, (name: string) => string> = {
  downloaded: (name) => `${name} is in your downloads.`,
  shared: (name) => `Shared ${name}.`,
  cancelled: (name) => `Not shared. ${name} is ready.`,
  share_failed: (name) => `${name} is ready. Tap Share to save it.`,
};

function ExportSection() {
  const repository = useRepository();
  const catalog = useCatalog();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>();

  useEffect(() => {
    // A failure shows when a button is tapped.
    load().catch(() => undefined);
  }, []);

  const make = async (kind: 'backup' | 'claims') => {
    setBusy(true);
    setResult(undefined);
    try {
      const [files, backup] = await Promise.all([load(), repository.exportBackup()]);
      const file =
        kind === 'backup' ? files.backupFile(backup) : files.claimsCsvFile(backup.data, catalog);
      setResult({ files, file, outcome: await files.saveFile(file) });
    } catch {
      setResult({ outcome: 'failed' });
    } finally {
      setBusy(false);
    }
  };

  const ready = result && result.outcome !== 'failed' ? result : null;

  return (
    <div className="grid gap-3">
      <p>
        These files hold your household’s private data: names, cards and what was claimed. Keep them
        where only you can reach them.
      </p>
      <div className="grid gap-1">
        <Button variant="primary" disabled={busy} onClick={() => void make('backup')}>
          Back up everything
        </Button>
        <p className="text-sm text-ink-muted">
          All years, as a JSON file that Restore can read back.
        </p>
      </div>
      <div className="grid gap-1">
        <Button disabled={busy} onClick={() => void make('claims')}>
          Claims for a spreadsheet
        </Button>
        <p className="text-sm text-ink-muted">A CSV file of every claim that wasn’t undone.</p>
      </div>
      <p role="status" className="wrap-break-word">
        {busy ? 'Making the file…' : ''}
        {result?.outcome === 'failed' ? 'The file couldn’t be made. Try again.' : ''}
        {ready ? SAID[ready.outcome](ready.file.name) : ''}
      </p>
      {ready && ready.files.canShareFile(ready.file) ? (
        <div className="flex flex-wrap gap-2">
          {ready.outcome === 'shared' ? null : (
            <Button
              variant="primary"
              onClick={() => {
                // Straight from the tap, with the file already made.
                void ready.files
                  .saveFile(ready.file)
                  .then((outcome) => setResult({ ...ready, outcome }));
              }}
            >
              Share
            </Button>
          )}
          <Button
            onClick={() => {
              ready.files.downloadFile(ready.file);
              setResult({ ...ready, outcome: 'downloaded' });
            }}
          >
            Download instead
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export default defineSettingsSection({
  id: 'export',
  order: 10,
  page: 'data',
  title: 'Export',
  Component: ExportSection,
});
