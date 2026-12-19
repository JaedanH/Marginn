import { supabase } from '../supabaseClient';
import { builtinStrategies, type ListingExport, type MarketplaceSpecifics, type SellingStrategy, type WorkflowListing, type WorkflowState, type WorkflowStatus } from './workflow';

const STATUSES = new Set<WorkflowStatus>(['qc', 'active', 'sold', 'withdrawn']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function isUuid(value: string | null | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function specifics(value: unknown): MarketplaceSpecifics {
  const row = isRecord(value) ? value : {};
  return {
    category: text(row.category),
    condition: text(row.condition),
    size: text(row.size),
    brand: text(row.brand),
    format: text(row.format),
    duration: text(row.duration),
  };
}

function exportsOf(value: unknown): ListingExport[] {
  if (!Array.isArray(value)) return [];
  const rows: ListingExport[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const marketplace = text(item.marketplace);
    const status = text(item.status);
    if (
      marketplace !== 'ebay' && marketplace !== 'vinted' && marketplace !== 'depop'
      && marketplace !== 'etsy' && marketplace !== 'facebook'
      && marketplace !== 'shopify' && marketplace !== 'tiktok'
    ) continue;
    if (status !== 'pending' && status !== 'exported' && status !== 'failed' && status !== 'not_connected') continue;
    rows.push({
      marketplace,
      status,
      failureReason: item.failure_reason == null ? null : text(item.failure_reason),
      externalId: item.external_id == null ? null : text(item.external_id),
      updatedAt: text(item.updated_at, new Date().toISOString()),
    });
  }
  return rows;
}

function listingFromRow(row: Record<string, unknown>): WorkflowListing | null {
  const status = text(row.workflow_status);
  if (!STATUSES.has(status as WorkflowStatus)) return null;
  const id = text(row.id);
  if (!id) return null;
  const price = Number(row.price_gbp);
  if (!Number.isFinite(price)) return null;
  return {
    id,
    organisationId: text(row.organisation_id),
    shopId: text(row.shop_id),
    title: text(row.title),
    description: text(row.description),
    priceGbp: price,
    photoUrls: Array.isArray(row.photo_urls) ? row.photo_urls.filter((item): item is string => typeof item === 'string') : [],
    status: status as WorkflowStatus,
    tracking: {
      costGbp: row.cost_gbp == null || row.cost_gbp === '' ? null : Number(row.cost_gbp),
      source: text(row.source),
      shelfLocation: text(row.shelf_location),
      batch: text(row.batch),
      sku: text(row.sku),
      giftAidEligible: row.gift_aid_eligible === true,
      giftAidReference: text(row.gift_aid_reference),
      shopCode: text(row.shop_code),
    },
    specifics: specifics(row.marketplace_specifics),
    strategyId: row.strategy_id == null ? null : text(row.strategy_id) || null,
    createdByName: text(row.created_by_name, 'Shop'),
    createdAt: text(row.created_at, new Date().toISOString()),
    updatedAt: text(row.updated_at, new Date().toISOString()),
    approvedAt: row.approved_at == null ? null : text(row.approved_at) || null,
    exports: exportsOf(row.charity_listing_exports),
  };
}

function strategyFromRow(row: Record<string, unknown>): SellingStrategy | null {
  const kind = text(row.kind);
  if (kind !== 'bin_gtc' && kind !== 'reprice_relist' && kind !== 'custom') return null;
  const id = text(row.id);
  if (!id) return null;
  return {
    id,
    organisationId: text(row.organisation_id),
    name: text(row.name),
    kind,
    repriceEveryDays: row.reprice_every_days == null ? null : Number(row.reprice_every_days),
    relistEveryDays: row.relist_every_days == null ? null : Number(row.relist_every_days),
    priceStepPct: row.price_step_pct == null ? null : Number(row.price_step_pct),
    notes: text(row.notes),
    builtin: row.builtin === true,
  };
}

const builtinSaves = new Map<string, Promise<SellingStrategy[]>>();

async function ensureRemoteBuiltins(organisationId: string, strategies: SellingStrategy[]): Promise<SellingStrategy[]> {
  const present = new Set(strategies.filter((row) => row.builtin).map((row) => row.kind));
  const missing = builtinStrategies(organisationId).filter((row) => !present.has(row.kind));
  if (missing.length === 0) return strategies;
  const pending = builtinSaves.get(organisationId);
  if (pending) return pending;
  const save = (async () => {
    const { error } = await supabase.from('charity_selling_strategies').insert(missing.map((row) => ({
      organisation_id: organisationId,
      name: row.name,
      kind: row.kind,
      reprice_every_days: row.repriceEveryDays,
      relist_every_days: row.relistEveryDays,
      price_step_pct: row.priceStepPct,
      notes: row.notes,
      builtin: true,
    })));
    if (error) {
      const existing = await loadStrategies(organisationId);
      const have = new Set(existing.filter((row) => row.builtin).map((row) => row.kind));
      if (missing.every((row) => have.has(row.kind))) return existing;
      throw error;
    }
    return loadStrategies(organisationId);
  })();
  builtinSaves.set(organisationId, save);
  try {
    return await save;
  } finally {
    builtinSaves.delete(organisationId);
  }
}

async function loadStrategies(organisationId: string): Promise<SellingStrategy[]> {
  const { data, error } = await supabase
    .from('charity_selling_strategies')
    .select('id, organisation_id, name, kind, reprice_every_days, relist_every_days, price_step_pct, notes, builtin')
    .eq('organisation_id', organisationId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => strategyFromRow(row as Record<string, unknown>)).filter((row): row is SellingStrategy => row != null);
}

export async function loadRemote(organisationId: string, shopId: string): Promise<WorkflowState> {
  const [listingResult, strategies] = await Promise.all([
    supabase
      .from('charity_workflow_listings')
      .select(`
        id, organisation_id, shop_id, title, description, price_gbp, photo_urls, workflow_status,
        cost_gbp, source, shelf_location, batch, sku, gift_aid_eligible, gift_aid_reference, shop_code,
        strategy_id, marketplace_specifics, created_by_name, created_at, updated_at, approved_at,
        charity_listing_exports (marketplace, status, failure_reason, external_id, updated_at)
      `)
      .eq('shop_id', shopId)
      .order('created_at', { ascending: false })
      .limit(200),
    loadStrategies(organisationId),
  ]);
  if (listingResult.error) throw listingResult.error;
  const listings = (listingResult.data ?? [])
    .map((row) => listingFromRow(row as Record<string, unknown>))
    .filter((row): row is WorkflowListing => row != null);
  const withBuiltins = await ensureRemoteBuiltins(organisationId, strategies);
  return { listings, strategies: withBuiltins };
}

function listingPayload(listing: WorkflowListing) {
  return {
    id: listing.id,
    organisation_id: listing.organisationId,
    shop_id: listing.shopId,
    title: listing.title,
    description: listing.description,
    price_gbp: listing.priceGbp,
    photo_urls: listing.photoUrls,
    workflow_status: listing.status,
    cost_gbp: listing.tracking.costGbp,
    source: listing.tracking.source,
    shelf_location: listing.tracking.shelfLocation,
    batch: listing.tracking.batch,
    sku: listing.tracking.sku,
    gift_aid_eligible: listing.tracking.giftAidEligible,
    gift_aid_reference: listing.tracking.giftAidReference,
    shop_code: listing.tracking.shopCode,
    strategy_id: isUuid(listing.strategyId) ? listing.strategyId : null,
    marketplace_specifics: listing.specifics,
    created_by_name: listing.createdByName,
    approved_at: listing.approvedAt,
    created_at: listing.createdAt,
    updated_at: listing.updatedAt,
  };
}

export async function saveRemoteListing(listing: WorkflowListing): Promise<void> {
  if (!isUuid(listing.id)) throw new Error('This listing is practice data and was not written to the shop.');
  const { error } = await supabase
    .from('charity_workflow_listings')
    .upsert(listingPayload(listing), { onConflict: 'id' });
  if (error) throw error;
  const { error: deleteError } = await supabase
    .from('charity_listing_exports')
    .delete()
    .eq('listing_id', listing.id);
  if (deleteError) throw deleteError;
  if (listing.exports.length === 0) return;
  const { error: insertError } = await supabase.from('charity_listing_exports').insert(
    listing.exports.map((row) => ({
      listing_id: listing.id,
      marketplace: row.marketplace,
      status: row.status,
      failure_reason: row.failureReason,
      external_id: row.externalId,
      updated_at: row.updatedAt,
    })),
  );
  if (insertError) throw insertError;
}

export async function saveRemoteStrategy(strategy: SellingStrategy): Promise<void> {
  const { error } = await supabase.from('charity_selling_strategies').upsert({
    id: strategy.id,
    organisation_id: strategy.organisationId,
    name: strategy.name,
    kind: strategy.kind,
    reprice_every_days: strategy.repriceEveryDays,
    relist_every_days: strategy.relistEveryDays,
    price_step_pct: strategy.priceStepPct,
    notes: strategy.notes,
    builtin: strategy.builtin,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });
  if (error) throw error;
}

export async function deleteRemoteStrategy(id: string): Promise<void> {
  const { error } = await supabase.from('charity_selling_strategies').delete().eq('id', id);
  if (error) throw error;
}
