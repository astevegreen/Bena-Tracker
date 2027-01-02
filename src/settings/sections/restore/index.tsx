import { useState } from 'react';
import type { CheckedBackup, RestoreReview } from '../../../import/index.ts';
import { Field, TextInput } from '../../../ui/index.ts';
import { defineSettingsSection } from '../../types.ts';

interface Picked {
  backup: CheckedBackup;
  /** Came with the checker, which is loaded only when a file is picked. */
  Review: typeof RestoreReview;
}

function RestoreSection() {
  const [reading, setReading] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [picked, setPicked] = useState<Picked | null>(null);

  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    // So that picking the same file again is a change.
    input.value = '';
    if (!file) return;
    setProblems([]);
    setReading(true);
    try {
      const importer = await import('../../../import/index.ts');
      const result = await importer.readBackupFile(file);
      if (result.ok) setPicked({ backup: result.backup, Review: importer.RestoreReview });
      else setProblems(result.problems);
    } catch {
      setProblems(['The file couldn’t be checked. Reload the app and try again.']);
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="grid gap-3">
      <p>
        Restoring a backup adds and replaces. It deletes nothing, and you see what it will do before
        anything changes.
      </p>
      <Field label="Backup file" hint="The .json file that Export made">
        <TextInput
          type="file"
          accept=".json,application/json"
          disabled={reading}
          onChange={(event) => void pick(event.target)}
          className="py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-accent-soft file:px-3 file:py-1 file:font-medium file:text-accent-text"
        />
      </Field>
      <p role="status">{reading ? 'Checking the file…' : ''}</p>
      {problems.length > 0 ? (
        <div role="alert" className="rounded-xl bg-danger-soft p-3 wrap-break-word text-danger">
          <p className="font-medium">This file can’t be restored. Nothing was changed.</p>
          <ul className="list-disc pl-5">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {picked ? <picked.Review backup={picked.backup} onClose={() => setPicked(null)} /> : null}
    </div>
  );
}

export default defineSettingsSection({
  id: 'restore',
  order: 20,
  page: 'data',
  title: 'Restore',
  Component: RestoreSection,
});
