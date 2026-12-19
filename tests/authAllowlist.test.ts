import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { deepEqual, equal, match } from "node:assert/strict";
import {
  AUTH_ALLOWLIST_REJECT_MESSAGE,
  DEFAULT_AUTH_ALLOWLIST_EMAILS,
  getAuthAllowlistEmails,
  isAuthAllowlistActive,
  isEmailAllowlisted,
  resolveAuthAllowlistEmails,
} from "../src/lib/authAllowlist.ts";

const OWNER = "jaedanhug@gmail.com";
const QA = "mxn6gb9j@mail.grokbot.com";

describe("auth allowlist", () => {
  test("the default list is the owner and the QA account", () => {
    deepEqual([...DEFAULT_AUTH_ALLOWLIST_EMAILS], [OWNER, QA]);
    deepEqual(getAuthAllowlistEmails(), [OWNER, QA]);
    equal(isAuthAllowlistActive(), true);
  });

  test("owner and QA emails match regardless of case or surrounding space", () => {
    for (const email of [OWNER, QA, "JaedanHug@Gmail.com", "  MXN6GB9J@MAIL.GROKBOT.COM  "]) {
      equal(isEmailAllowlisted(email), true, email);
    }
  });

  test("other addresses are rejected", () => {
    for (const email of ["", "   ", "someone@example.com", "mxn6gb9j@mail.grokbot.com.evil", "not-an-email"]) {
      equal(isEmailAllowlisted(email), false, JSON.stringify(email));
    }
  });

  test("a non-empty env list replaces the default", () => {
    deepEqual(resolveAuthAllowlistEmails(undefined, " QA@Example.com , other@example.com "), [
      "qa@example.com",
      "other@example.com",
    ]);
    deepEqual(resolveAuthAllowlistEmails("", "only@example.com"), ["only@example.com"]);
    equal(resolveAuthAllowlistEmails(undefined, "only@example.com")?.includes(QA), false);
    equal(resolveAuthAllowlistEmails(undefined, "only@example.com")?.includes(OWNER), false);
  });

  test("a blank env list keeps the default", () => {
    deepEqual(resolveAuthAllowlistEmails(undefined, undefined), [OWNER, QA]);
    deepEqual(resolveAuthAllowlistEmails(undefined, "   "), [OWNER, QA]);
    deepEqual(resolveAuthAllowlistEmails(undefined, ", ,"), [OWNER, QA]);
    deepEqual(resolveAuthAllowlistEmails("false", ""), [OWNER, QA]);
  });

  test("the off switch opens auth", () => {
    equal(resolveAuthAllowlistEmails("true", `${OWNER},${QA}`), null);
    equal(resolveAuthAllowlistEmails("1", undefined), null);
    equal(resolveAuthAllowlistEmails("TRUE", undefined)?.includes(QA), true);
  });

  test("sign-in, sign-up, and password reset use this allowlist before Supabase", () => {
    const source = readFileSync(new URL("../src/context/AuthContext.tsx", import.meta.url), "utf8");
    match(source, /from '\.\.\/lib\/authAllowlist'/);
    match(source, /AUTH_ALLOWLIST_REJECT_MESSAGE/);

    for (const name of ["signIn", "signUp", "resetPassword"] as const) {
      const start = source.indexOf(`const ${name} = async`);
      equal(start >= 0, true, name);
      const nextHandler = source.indexOf("\n  const ", start + 1);
      const body = source.slice(start, nextHandler === -1 ? undefined : nextHandler);
      match(body, /isAuthAllowlistActive\(\) && !isEmailAllowlisted\(email\)/);
      match(body, /return \{ error: AUTH_ALLOWLIST_REJECT_MESSAGE \}/);
      equal(/signInWithPassword|auth\.signUp|resetPasswordForEmail/.test(body), true, name);
      const gate = body.indexOf("isEmailAllowlisted(email)");
      const supabaseCall = body.search(/supabase\.auth\.(signInWithPassword|signUp|resetPasswordForEmail)/);
      equal(gate >= 0 && supabaseCall > gate, true, `${name} checks the allowlist before Supabase`);
    }
  });

  test("the rejection copy stays the approved-accounts message", () => {
    equal(
      AUTH_ALLOWLIST_REJECT_MESSAGE,
      "Sign-in is limited to approved accounts. Contact the team if you need access.",
    );
  });
});
