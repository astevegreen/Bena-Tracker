// Backup files: reading and checking one, previewing and confirming a restore, and writing the exports. Import it
// with `import()`, so that none of it is in the app's first load. The file format is in README.md, here.
export {
  checkBackup,
  MAX_BACKUP_BYTES,
  readBackupFile,
  readBackupText,
  type CheckedBackup,
  type CheckResult,
} from './check.ts';
export { backupFile, claimsCsv, claimsCsvFile } from './export.ts';
export { planRestore, type RestorePlan, type RestoreRow } from './plan.ts';
export { RestoreReview, type RestoreReviewProps } from './restore-review.tsx';
export { canShareFile, downloadFile, saveFile, type SaveOutcome } from './save-file.ts';
