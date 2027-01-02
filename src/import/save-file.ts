// Hands a file to the person: the share sheet where the browser can share it, which is how an installed app on a
// phone saves a file, and a download otherwise.

export type SaveOutcome = 'shared' | 'downloaded' | 'cancelled' | 'share_failed';

export function canShareFile(file: File): boolean {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  // Chromium says yes to a JSON file and then refuses to share it. It downloads it fine.
  if (file.type === 'application/json' && 'userAgentData' in navigator) return false;
  return navigator.canShare({ files: [file] });
}

/**
 * Call it straight from a tap: a browser shares only then. `share_failed` also means that making the file took too
 * long for that, so offer a new tap.
 */
export async function saveFile(file: File): Promise<SaveOutcome> {
  if (!canShareFile(file)) {
    downloadFile(file);
    return 'downloaded';
  }
  try {
    await navigator.share({ files: [file] });
    return 'shared';
  } catch (error) {
    const closed = error instanceof DOMException && error.name === 'AbortError';
    return closed ? 'cancelled' : 'share_failed';
  }
}

export function downloadFile(file: File): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = address;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: some browsers read it after the click has returned.
  setTimeout(() => {
    URL.revokeObjectURL(address);
  }, 60_000);
}
