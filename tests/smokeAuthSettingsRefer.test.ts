import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { formatReferralDate, referralWhen } from '../src/lib/referralOrder.ts';
import {
  nextMonthlyResetIso,
  parseProfileResetDate,
  utcDateOnly,
} from '../src/lib/profileResetDate.ts';

const denoGlobal = globalThis as typeof globalThis & {
  Deno?: { env: { get(name: string): string | undefined } };
};
denoGlobal.Deno = { env: { get: () => undefined } };

const { corsHeadersForRequest, jsonResponse } = await import('../supabase/functions/_shared/cors.ts');
const { validateScanImageInput } = await import('../supabase/functions/_shared/imageValidation.ts');

function readRepo(rel: string): string {
  return readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
}

describe('authenticate-item CORS and image validation', () => {
  it('calls validateScanImageInput with the Request first, matching the shared helper', () => {
    const src = readRepo('supabase/functions/authenticate-item/index.ts');
    assert.match(src, /validateScanImageInput\(req, imageRaw, mimeRaw\)/);
    assert.doesNotMatch(src, /validateScanImageInput\(imageRaw, mimeRaw\)/);
    assert.match(src, /validated instanceof Response/);
    assert.match(src, /withCorsHeaders/);
    assert.match(readRepo('supabase/config.toml'), /\[functions\.authenticate-item\]\nverify_jwt = true/);
  });

  it('returns a CORS JSON error instead of throwing when the image payload is invalid', async () => {
    const req = new Request('https://example.test/functions/v1/authenticate-item', {
      method: 'POST',
      headers: { Origin: 'https://marginn-dev.vercel.app', 'Content-Type': 'application/json' },
    });
    const result = validateScanImageInput(req, 'not-valid-base64!!!', 'image/jpeg');
    assert.equal(result instanceof Response, true);
    if (!(result instanceof Response)) return;
    assert.equal(result.status, 400);
    assert.equal(result.headers.get('Access-Control-Allow-Origin'), 'https://marginn-dev.vercel.app');
    const body = await result.json() as { error?: string };
    assert.equal(body.error, 'Invalid image data');
  });

  it('reproduces the live 500 when the helper is called without the Request', () => {
    const imageRaw = 'aaaa';
    assert.throws(
      () => {
        // Old authenticate-item call: image string is treated as Request, then jsonResponse reads headers.get.
        validateScanImageInput(imageRaw as unknown as Request, 'image/jpeg', undefined);
      },
      (err: unknown) => err instanceof TypeError && /reading 'get'/.test(err.message),
    );
  });

  it('jsonResponse error bodies include allowlisted CORS headers', () => {
    const req = new Request('https://example.test/functions/v1/authenticate-item', {
      method: 'POST',
      headers: { Origin: 'https://marginn-dev.vercel.app' },
    });
    const res = jsonResponse(req, { error: 'Internal server error' }, 500);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://marginn-dev.vercel.app');
    assert.equal(corsHeadersForRequest(req)['Access-Control-Allow-Origin'], 'https://marginn-dev.vercel.app');
  });
});

describe('settings profile reset date', () => {
  it('parses live timestamp scans_reset_date values that used to throw Invalid time value', () => {
    const parsed = parseProfileResetDate('2027-01-01 00:00:00');
    assert.ok(parsed);
    assert.equal(parsed?.toISOString(), '2027-01-01T00:00:00.000Z');
    assert.equal(parseProfileResetDate('2027-01-01')?.toISOString(), '2027-01-01T00:00:00.000Z');
    assert.equal(parseProfileResetDate('not-a-date'), null);
  });

  it('does not throw when walking the next monthly reset from a timestamp value', () => {
    const reset = parseProfileResetDate('2026-12-01 00:00:00');
    assert.ok(reset);
    const next = nextMonthlyResetIso(utcDateOnly(reset!), utcDateOnly(new Date('2026-12-19T12:00:00Z')));
    assert.equal(next, '2027-01-01');
  });

  it('keeps the settings page mapped to profiles.full_name', () => {
    const settings = readRepo('src/pages/dashboard/settings/page.tsx');
    const auth = readRepo('src/context/AuthContext.tsx');
    assert.match(settings, /profile\?\.full_name/);
    assert.match(auth, /parseProfileResetDate/);
    assert.match(auth, /setProfile\(row\)/);
  });
});

describe('refer page date fallback', () => {
  it('formats a valid referral date and falls back when the timestamp is missing or invalid', () => {
    assert.equal(referralWhen({ date_referred: '2026-12-01T00:00:00.000Z' }), '2026-12-01T00:00:00.000Z');
    assert.equal(referralWhen({ created_at: null, date_referred: null }), null);
    assert.equal(formatReferralDate({ date_referred: '2026-12-01T00:00:00.000Z' }), '1 Dec 2026');
    assert.equal(formatReferralDate({ created_at: null, date_referred: null }), '—');
    assert.equal(formatReferralDate({ created_at: 'not-a-date' }), '—');
    assert.doesNotThrow(() => formatReferralDate({ created_at: undefined, date_referred: undefined }));
  });

  it('uses the guarded formatter on the refer page', () => {
    const refer = readRepo('src/pages/dashboard/refer/page.tsx');
    assert.match(refer, /formatReferralDate\(ref\)/);
    assert.doesNotMatch(refer, /toISOString/);
    assert.doesNotMatch(refer, /new Date\(referralWhen/);
  });
});
