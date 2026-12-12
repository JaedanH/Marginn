/**
 * UK postage labels for shop fulfilment.
 * Sandbox unless a test carrier key is configured on the create-shipping-label function.
 * This browser copy is used when that function cannot be reached, so the desk still prints a test label.
 */

import { supabaseFunctionUrl } from '../lib/supabaseFunctions';
import { edgeFunctionAuthHeaders } from '../supabaseClient';

export const POSTAGE_SERVICES = [
  { id: 'royal_mail_tracked_48', label: 'Royal Mail Tracked 48' },
  { id: 'royal_mail_tracked_24', label: 'Royal Mail Tracked 24' },
  { id: 'evri_standard', label: 'Evri Standard' },
] as const;

export const PARCEL_PRESETS = [
  { id: 'large_letter', label: 'Large Letter', detail: '35 × 25 × 2.5 cm · 0.5 kg', weightKg: 0.5, lengthCm: 35, widthCm: 25, heightCm: 2.5 },
  { id: 'small_parcel', label: 'Small Parcel', detail: '45 × 35 × 16 cm · 2 kg', weightKg: 2, lengthCm: 45, widthCm: 35, heightCm: 16 },
  { id: 'medium_parcel', label: 'Medium Parcel', detail: '61 × 46 × 46 cm · 10 kg', weightKg: 10, lengthCm: 61, widthCm: 46, heightCm: 46 },
] as const;

export type PostageServiceId = (typeof POSTAGE_SERVICES)[number]['id'];
export type ParcelPresetId = (typeof PARCEL_PRESETS)[number]['id'];

export interface PostalAddress {
  name: string;
  line1: string;
  city: string;
  postcode: string;
  country: 'GB';
}

export interface PostageLabelRecord {
  provider: 'sandbox' | 'shippo' | 'easypost';
  mode: 'sandbox' | 'test' | 'live';
  test: boolean;
  service: PostageServiceId;
  serviceLabel: string;
  preset: ParcelPresetId;
  presetLabel: string;
  trackingNumber: string;
  labelUrl: string;
  from: PostalAddress;
  to: PostalAddress;
  note: string;
  createdAt: string;
}

export interface PostageRequest {
  service: PostageServiceId;
  preset: ParcelPresetId;
  reference: string;
  from: PostalAddress;
  to: PostalAddress;
}

export function isUkPostcode(value: string): boolean {
  return /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(value.trim());
}

export function normalisePostcode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, ' ');
}

function serviceLabel(id: PostageServiceId): string {
  return POSTAGE_SERVICES.find((row) => row.id === id)?.label ?? 'Royal Mail Tracked 48';
}

function presetLabel(id: ParcelPresetId): string {
  return PARCEL_PRESETS.find((row) => row.id === id)?.label ?? 'Small Parcel';
}

function trackingPrefix(service: PostageServiceId): string {
  if (service === 'royal_mail_tracked_24') return 'RM24';
  if (service === 'evri_standard') return 'EVRI';
  return 'RM48';
}

/** Test tracking number. Always starts with TEST so it cannot be mistaken for a carrier barcode. */
export function sandboxTrackingNumber(service: PostageServiceId): string {
  const digits = String(Math.floor(1000000000 + Math.random() * 9000000000));
  return `TEST${trackingPrefix(service)}${digits}`;
}

export function buildSandboxLabel(input: PostageRequest): PostageLabelRecord {
  const service = POSTAGE_SERVICES.some((row) => row.id === input.service) ? input.service : 'royal_mail_tracked_48';
  const preset = PARCEL_PRESETS.some((row) => row.id === input.preset) ? input.preset : 'small_parcel';
  return {
    provider: 'sandbox',
    mode: 'sandbox',
    test: true,
    service,
    serviceLabel: serviceLabel(service),
    preset,
    presetLabel: presetLabel(preset),
    trackingNumber: sandboxTrackingNumber(service),
    labelUrl: '',
    from: { ...input.from, country: 'GB', postcode: normalisePostcode(input.from.postcode) },
    to: { ...input.to, country: 'GB', postcode: normalisePostcode(input.to.postcode) },
    note: 'Test / Sandbox UK postage label. Not valid for carriage. No carrier was charged.',
    createdAt: new Date().toISOString(),
  };
}

function isLabel(value: unknown): value is PostageLabelRecord {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<PostageLabelRecord>;
  return typeof row.trackingNumber === 'string'
    && typeof row.serviceLabel === 'string'
    && typeof row.mode === 'string'
    && Boolean(row.from)
    && Boolean(row.to);
}

/** Prefer the edge function. Fall back to a browser sandbox label so the desk still works. */
export async function requestPostageLabel(input: PostageRequest): Promise<PostageLabelRecord> {
  const sandbox = buildSandboxLabel(input);
  try {
    const headers = await Promise.race([
      edgeFunctionAuthHeaders(),
      new Promise<Record<string, string>>((_, reject) => {
        setTimeout(() => reject(new Error('auth headers timed out')), 2500);
      }),
    ]);
    const response = await fetch(supabaseFunctionUrl('create-shipping-label'), {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(8000),
    });
    const body = await response.json().catch(() => null) as { label?: unknown; note?: string } | null;
    if (!response.ok || !isLabel(body?.label)) {
      return {
        ...sandbox,
        note: `${sandbox.note} The shipping function was not ready, so this copy was made in the browser.`,
      };
    }
    return {
      ...sandbox,
      ...body.label,
      from: body.label.from,
      to: body.label.to,
      test: body.label.mode !== 'live',
      createdAt: body.label.createdAt || sandbox.createdAt,
    };
  } catch {
    return {
      ...sandbox,
      note: `${sandbox.note} The shipping function was not reached, so this copy was made in the browser.`,
    };
  }
}
