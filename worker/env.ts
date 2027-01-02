/** What Cloudflare gives the Worker. A secret that isn't set up is absent, and its feature is then off. */
export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  /** The Firebase project that holds the household, and whose sign-in pages are served under `/__/`. */
  FIREBASE_PROJECT_ID?: string;
  /** JSON key of a service account that can only read Firestore. */
  GOOGLE_SERVICE_ACCOUNT?: string;
  GEMINI_API_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** A `mailto:` or `https:` contact that push services require. */
  VAPID_SUBJECT?: string;
}
