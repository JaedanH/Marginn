/**
 * Auth gate: only allowlisted emails may sign in / sign up / reset password.
 *
 * Default (when `VITE_AUTH_ALLOWLIST_EMAILS` is unset or blank): the addresses
 * in `DEFAULT_AUTH_ALLOWLIST_EMAILS`. A non-empty env value replaces that list
 * (comma-separated, case-insensitive):
 *   VITE_AUTH_ALLOWLIST_EMAILS=you@example.com,other@example.com
 *
 * To turn the allowlist OFF (open auth again), set:
 *   VITE_AUTH_ALLOWLIST_OFF=true
 *
 * NOTE: Vite exposes `VITE_*` to the client bundle. For a hard lock also disable
 * public sign-ups in Supabase Dashboard → Authentication, and remove extra users.
 */

/** Allowed when `VITE_AUTH_ALLOWLIST_EMAILS` is unset. Matching is case-insensitive. */
export const DEFAULT_AUTH_ALLOWLIST_EMAILS = [
  "jaedanhug@gmail.com",
  "mxn6gb9j@mail.grokbot.com",
] as const;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * `off` of "true" or "1" disables the gate (returns null).
 * A non-empty `emails` list replaces the default. Blank values keep the default.
 */
export function resolveAuthAllowlistEmails(
  off: string | undefined,
  emails: string | undefined,
): string[] | null {
  if (off === "true" || off === "1") return null;

  if (emails?.trim()) {
    const parts = emails
      .split(",")
      .map((entry) => normalizeEmail(entry))
      .filter(Boolean);
    if (parts.length > 0) return parts;
  }

  return DEFAULT_AUTH_ALLOWLIST_EMAILS.map((email) => normalizeEmail(email));
}

function readViteEnv(read: () => string | undefined): string | undefined {
  // Node's test runner has no Vite env object. Production still sees the
  // static `import.meta.env.VITE_*` member expressions below.
  if (typeof import.meta.env === "undefined") return undefined;
  return read();
}

export function getAuthAllowlistEmails(): string[] | null {
  const off = readViteEnv(() => import.meta.env.VITE_AUTH_ALLOWLIST_OFF);
  const emails = readViteEnv(() => import.meta.env.VITE_AUTH_ALLOWLIST_EMAILS);
  return resolveAuthAllowlistEmails(off, emails);
}

export function isAuthAllowlistActive(): boolean {
  return getAuthAllowlistEmails() !== null;
}

export function isEmailAllowlisted(email: string): boolean {
  const list = getAuthAllowlistEmails();
  if (!list) return true;
  return list.includes(normalizeEmail(email));
}

export const AUTH_ALLOWLIST_REJECT_MESSAGE =
  "Sign-in is limited to approved accounts. Contact the team if you need access.";
