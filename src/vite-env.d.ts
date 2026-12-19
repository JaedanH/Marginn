/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PUBLIC_SUPABASE_URL?: string;
  readonly VITE_PUBLIC_SUPABASE_ANON_KEY?: string;
  /** When "true" or "1", anonymous users are sent to `/waitlist` (see router gate). */
  readonly VITE_PUBLIC_COMING_SOON?: string;
  /** Comma-separated emails. When non-empty, replaces `DEFAULT_AUTH_ALLOWLIST_EMAILS`. */
  readonly VITE_AUTH_ALLOWLIST_EMAILS?: string;
  /** When "true" or "1", sign-in, sign-up, and password reset skip the allowlist. */
  readonly VITE_AUTH_ALLOWLIST_OFF?: string;
  /** `test1` uses Test Scanner 1 (`test-scanner-1`). Unset or `classic` keeps analyse-item. */
  readonly VITE_SCANNER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
