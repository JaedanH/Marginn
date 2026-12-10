/**
 * UK postage labels for shop fulfilment.
 *
 * Sandbox by default. A real carrier is called only when its key is a known test key,
 * or when SHIPPING_ALLOW_PRODUCTION=true is set on purpose.
 * - Shippo: only keys that start with shippo_test_ are used unless production is explicitly allowed.
 *   Live keys (shippo_live_) are ignored otherwise. https://goshippo.com/docs/
 * - EasyPost: called only when EASYPOST_MODE=test (you must use a test key) or
 *   EASYPOST_MODE=production together with SHIPPING_ALLOW_PRODUCTION=true.
 * With no usable key, the response is a Test / Sandbox label and nothing is purchased.
 *
 * verify_jwt is false so the practice floor can print a label before sign-in,
 * matching lookup-media. The function does not read shop rows.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

type ServiceId = "royal_mail_tracked_48" | "royal_mail_tracked_24" | "evri_standard";
type PresetId = "large_letter" | "small_parcel" | "medium_parcel";

interface Address {
  name: string;
  line1: string;
  city: string;
  postcode: string;
  country: "GB";
}

interface LabelRequest {
  service: ServiceId;
  preset: PresetId;
  reference: string;
  from: Address;
  to: Address;
}

interface LabelRecord {
  provider: "sandbox" | "shippo" | "easypost";
  mode: "sandbox" | "test" | "live";
  test: boolean;
  service: ServiceId;
  serviceLabel: string;
  preset: PresetId;
  presetLabel: string;
  trackingNumber: string;
  labelUrl: string;
  from: Address;
  to: Address;
  note: string;
  createdAt: string;
}

const SERVICES: Record<ServiceId, string> = {
  royal_mail_tracked_48: "Royal Mail Tracked 48",
  royal_mail_tracked_24: "Royal Mail Tracked 24",
  evri_standard: "Evri Standard",
};

const PRESETS: Record<PresetId, { label: string; weightKg: number; lengthCm: number; widthCm: number; heightCm: number }> = {
  large_letter: { label: "Large Letter", weightKg: 0.5, lengthCm: 35, widthCm: 25, heightCm: 2.5 },
  small_parcel: { label: "Small Parcel", weightKg: 2, lengthCm: 45, widthCm: 35, heightCm: 16 },
  medium_parcel: { label: "Medium Parcel", weightKg: 10, lengthCm: 61, widthCm: 46, heightCm: 46 },
};

function clean(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function isPostcode(value: string): boolean {
  return /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(value.trim());
}

function readAddress(value: unknown): Address | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const address: Address = {
    name: clean(row.name, 80),
    line1: clean(row.line1, 120),
    city: clean(row.city, 80),
    postcode: clean(row.postcode, 12).toUpperCase(),
    country: "GB",
  };
  if (!address.name || !address.line1 || !address.city || !isPostcode(address.postcode)) return null;
  return address;
}

function readRequest(body: unknown): LabelRequest | null {
  if (!body || typeof body !== "object") return null;
  const row = body as Record<string, unknown>;
  const service = row.service;
  const preset = row.preset;
  if (service !== "royal_mail_tracked_48" && service !== "royal_mail_tracked_24" && service !== "evri_standard") return null;
  if (preset !== "large_letter" && preset !== "small_parcel" && preset !== "medium_parcel") return null;
  const from = readAddress(row.from);
  const to = readAddress(row.to);
  if (!from || !to) return null;
  return { service, preset, reference: clean(row.reference, 80), from, to };
}

function sandboxLabel(input: LabelRequest, note: string): LabelRecord {
  const prefix = input.service === "royal_mail_tracked_24" ? "RM24" : input.service === "evri_standard" ? "EVRI" : "RM48";
  const digits = String(Math.floor(1000000000 + Math.random() * 9000000000));
  return {
    provider: "sandbox",
    mode: "sandbox",
    test: true,
    service: input.service,
    serviceLabel: SERVICES[input.service],
    preset: input.preset,
    presetLabel: PRESETS[input.preset].label,
    trackingNumber: `TEST${prefix}${digits}`,
    labelUrl: "",
    from: input.from,
    to: input.to,
    note,
    createdAt: new Date().toISOString(),
  };
}

function carrierMatches(service: ServiceId, blob: string): boolean {
  const text = blob.toLowerCase();
  if (service === "evri_standard") return text.includes("evri") || text.includes("hermes");
  if (service === "royal_mail_tracked_24") return text.includes("royal") && (text.includes("24") || text.includes("tracked_24"));
  return text.includes("royal") && (text.includes("48") || text.includes("tracked"));
}

async function shippoLabel(key: string, input: LabelRequest, live: boolean): Promise<LabelRecord | null> {
  const parcel = PRESETS[input.preset];
  const shipmentRes = await fetch("https://api.goshippo.com/shipments/", {
    method: "POST",
    headers: {
      Authorization: `ShippoToken ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      address_from: {
        name: input.from.name,
        street1: input.from.line1,
        city: input.from.city,
        zip: input.from.postcode,
        country: "GB",
      },
      address_to: {
        name: input.to.name,
        street1: input.to.line1,
        city: input.to.city,
        zip: input.to.postcode,
        country: "GB",
      },
      parcels: [{
        length: String(parcel.lengthCm),
        width: String(parcel.widthCm),
        height: String(parcel.heightCm),
        distance_unit: "cm",
        weight: String(parcel.weightKg),
        mass_unit: "kg",
      }],
      async: false,
      metadata: input.reference,
    }),
  });
  if (!shipmentRes.ok) return null;
  const shipment = await shipmentRes.json() as {
    rates?: Array<{ object_id?: string; provider?: string; servicelevel?: { token?: string; name?: string } }>;
  };
  const rate = (shipment.rates ?? []).find((row) =>
    carrierMatches(input.service, `${row.provider ?? ""} ${row.servicelevel?.token ?? ""} ${row.servicelevel?.name ?? ""}`)
  );
  if (!rate?.object_id) return null;
  const txRes = await fetch("https://api.goshippo.com/transactions/", {
    method: "POST",
    headers: {
      Authorization: `ShippoToken ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      rate: rate.object_id,
      label_file_type: "PDF",
      async: false,
    }),
  });
  if (!txRes.ok) return null;
  const tx = await txRes.json() as { status?: string; tracking_number?: string; label_url?: string };
  if (tx.status && tx.status !== "SUCCESS") return null;
  if (!tx.tracking_number) return null;
  return {
    provider: "shippo",
    mode: live ? "live" : "test",
    test: !live,
    service: input.service,
    serviceLabel: SERVICES[input.service],
    preset: input.preset,
    presetLabel: parcel.label,
    trackingNumber: tx.tracking_number,
    labelUrl: tx.label_url ?? "",
    from: input.from,
    to: input.to,
    note: live
      ? "Live Shippo label. Production was explicitly enabled."
      : "Shippo test label. Not a live carriage purchase.",
    createdAt: new Date().toISOString(),
  };
}

async function easypostLabel(key: string, input: LabelRequest, live: boolean): Promise<LabelRecord | null> {
  const parcel = PRESETS[input.preset];
  const toIn = (cm: number) => Math.round((cm / 2.54) * 10) / 10;
  const shipmentRes = await fetch("https://api.easypost.com/v2/shipments", {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${key}:`)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      shipment: {
        reference: input.reference,
        to_address: {
          name: input.to.name,
          street1: input.to.line1,
          city: input.to.city,
          zip: input.to.postcode,
          country: "GB",
        },
        from_address: {
          name: input.from.name,
          street1: input.from.line1,
          city: input.from.city,
          zip: input.from.postcode,
          country: "GB",
        },
        parcel: {
          length: toIn(parcel.lengthCm),
          width: toIn(parcel.widthCm),
          height: toIn(parcel.heightCm),
          weight: Math.round(parcel.weightKg * 35.274 * 10) / 10,
        },
      },
    }),
  });
  if (!shipmentRes.ok) return null;
  const shipment = await shipmentRes.json() as {
    id?: string;
    rates?: Array<{ id?: string; carrier?: string; service?: string }>;
  };
  const rate = (shipment.rates ?? []).find((row) => carrierMatches(input.service, `${row.carrier ?? ""} ${row.service ?? ""}`));
  if (!shipment.id || !rate?.id) return null;
  const buyRes = await fetch(`https://api.easypost.com/v2/shipments/${shipment.id}/buy`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${key}:`)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ rate: { id: rate.id } }),
  });
  if (!buyRes.ok) return null;
  const bought = await buyRes.json() as { tracking_code?: string; postage_label?: { label_url?: string } };
  if (!bought.tracking_code) return null;
  return {
    provider: "easypost",
    mode: live ? "live" : "test",
    test: !live,
    service: input.service,
    serviceLabel: SERVICES[input.service],
    preset: input.preset,
    presetLabel: parcel.label,
    trackingNumber: bought.tracking_code,
    labelUrl: bought.postage_label?.label_url ?? "",
    from: input.from,
    to: input.to,
    note: live
      ? "Live EasyPost label. Production was explicitly enabled."
      : "EasyPost test label. Not a live carriage purchase. Confirm the key is an EasyPost test key.",
    createdAt: new Date().toISOString(),
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  if (req.method !== "POST") return jsonResponse(req, { ok: false, error: "POST a label request." }, 405);

  let input: LabelRequest | null = null;
  try {
    input = readRequest(await req.json());
  } catch {
    input = null;
  }
  if (!input) {
    return jsonResponse(req, { ok: false, error: "Choose a UK service, a parcel preset, and complete both addresses." }, 400);
  }

  const allowLive = Deno.env.get("SHIPPING_ALLOW_PRODUCTION") === "true";
  const shippoKey = Deno.env.get("SHIPPO_API_KEY") ?? "";
  const easypostKey = Deno.env.get("EASYPOST_API_KEY") ?? "";
  const easypostMode = (Deno.env.get("EASYPOST_MODE") ?? "").toLowerCase();
  const sandboxNote = "Test / Sandbox UK postage label. Not valid for carriage. No carrier was charged.";

  try {
    if (shippoKey.startsWith("shippo_test_")) {
      const label = await shippoLabel(shippoKey, input, false);
      if (label) return jsonResponse(req, { ok: true, label }, 200);
      return jsonResponse(req, {
        ok: true,
        label: sandboxLabel(input, `${sandboxNote} Shippo test mode did not return this service, so nothing was purchased.`),
      }, 200);
    }
    if (shippoKey.startsWith("shippo_live_") && allowLive) {
      const label = await shippoLabel(shippoKey, input, true);
      if (label) return jsonResponse(req, { ok: true, label }, 200);
    }
    if (easypostKey && easypostMode === "test") {
      const label = await easypostLabel(easypostKey, input, false);
      if (label) return jsonResponse(req, { ok: true, label }, 200);
      return jsonResponse(req, {
        ok: true,
        label: sandboxLabel(input, `${sandboxNote} EasyPost test mode did not return this service, so nothing was purchased.`),
      }, 200);
    }
    if (easypostKey && easypostMode === "production" && allowLive) {
      const label = await easypostLabel(easypostKey, input, true);
      if (label) return jsonResponse(req, { ok: true, label }, 200);
    }
  } catch {
    return jsonResponse(req, {
      ok: true,
      label: sandboxLabel(input, `${sandboxNote} The carrier call failed, so nothing was purchased.`),
    }, 200);
  }

  const ignored = shippoKey.startsWith("shippo_live_") && !allowLive
    ? " A live Shippo key is set and was not used."
    : shippoKey && !shippoKey.startsWith("shippo_test_")
    ? " The Shippo key was not used because it is not a shippo_test_ key."
    : "";
  return jsonResponse(req, { ok: true, label: sandboxLabel(input, `${sandboxNote}${ignored}`) }, 200);
});
