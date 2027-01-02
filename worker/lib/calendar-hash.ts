import { base64url } from 'jose';

/** SHA-256 in base64url: what is stored of a feed's token, and what tells two versions of a feed apart. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return base64url.encode(new Uint8Array(digest));
}
