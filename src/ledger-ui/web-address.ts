/** Whether a link is safe to open: a member typed it, so it could be any scheme. */
export function isWebAddress(text: string): boolean {
  return /^https?:\/\//i.test(text) && URL.canParse(text);
}
