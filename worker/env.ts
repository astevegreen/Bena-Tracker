/** What Cloudflare gives the Worker. A secret that isn't set up is absent, and its feature is then off: docs/deploy.md. */
export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  /** The Firebase project that holds the household, and whose sign-in pages are served under `/__/`. */
  FIREBASE_PROJECT_ID?: string;
  /** JSON key of a service account whose one role, Cloud Datastore Viewer, lets it read Firestore and nothing else. */
  GOOGLE_SERVICE_ACCOUNT?: string;
  GEMINI_API_KEY?: string;
  /** One P-256 key pair in base64url: the raw public point, and the private number. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** A `mailto:` or `https:` contact that push services require. */
  VAPID_SUBJECT?: string;
}
