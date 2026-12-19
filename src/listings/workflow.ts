/**
 * Listing workflow: QC queue, selling strategies, internal tracking, and
 * marketplace export status. Pure functions. No network and no scraping.
 */

export const LISTING_WORKFLOW_MIGRATION = '20261217120000_listing_workflow.sql';

export const WORKFLOW_STATUSES = ['qc', 'active', 'sold', 'withdrawn'] as const;
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

export const STATUS_LABEL: Record<WorkflowStatus, string> = {
  qc: 'QC',
  active: 'Active',
  sold: 'Sold',
  withdrawn: 'Withdrawn',
};

export const MARKETPLACES = ['ebay', 'vinted', 'depop', 'etsy', 'facebook', 'shopify', 'tiktok'] as const;
export type MarketplaceId = (typeof MARKETPLACES)[number];

export const MARKETPLACE_LABEL: Record<MarketplaceId, string> = {
  ebay: 'eBay',
  vinted: 'Vinted',
  depop: 'Depop',
  etsy: 'Etsy',
  facebook: 'Facebook Marketplace',
  shopify: 'Shopify',
  tiktok: 'TikTok Shop',
};

/** Official self-serve listing APIs. Everything else is partner-gated. */
export function channelAccess(marketplace: MarketplaceId): 'official' | 'partner' {
  if (marketplace === 'ebay' || marketplace === 'shopify' || marketplace === 'etsy') return 'official';
  return 'partner';
}

export const EXPORT_STATUSES = ['pending', 'exported', 'failed', 'not_connected'] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

export const STRATEGY_KINDS = ['bin_gtc', 'reprice_relist', 'custom'] as const;
export type StrategyKind = (typeof STRATEGY_KINDS)[number];

export const SOURCE_OPTIONS = ['Donation', 'Vinted', 'Car Boot', 'eBay', 'Depop', 'Other'] as const;

export interface InternalTracking {
  costGbp: number | null;
  source: string;
  shelfLocation: string;
  batch: string;
  sku: string;
  giftAidEligible: boolean;
  giftAidReference: string;
  shopCode: string;
}

export interface MarketplaceSpecifics {
  category: string;
  condition: string;
  size: string;
  brand: string;
  format: string;
  duration: string;
}

export interface SellingStrategy {
  id: string;
  organisationId: string;
  name: string;
  kind: StrategyKind;
  repriceEveryDays: number | null;
  relistEveryDays: number | null;
  priceStepPct: number | null;
  notes: string;
  builtin: boolean;
}

export interface ListingExport {
  marketplace: MarketplaceId;
  status: ExportStatus;
  failureReason: string | null;
  externalId: string | null;
  updatedAt: string;
}

export interface DelistRecord {
  id: string;
  marketplace: MarketplaceId;
  externalId: string | null;
  status: 'delisted' | 'failed' | 'manual_reminder';
  detail: string;
  at: string;
}

export interface PriceEvent {
  id: string;
  at: string;
  kind: 'price_drop' | 'held_at_floor' | 'relist';
  previousGbp: number;
  nextGbp: number;
  floorGbp: number;
  detail: string;
}

export interface WorkflowListing {
  id: string;
  organisationId: string;
  shopId: string;
  title: string;
  description: string;
  priceGbp: number;
  photoUrls: string[];
  status: WorkflowStatus;
  tracking: InternalTracking;
  specifics: MarketplaceSpecifics;
  strategyId: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  /** Practice samples only. Never written to Supabase. */
  sample?: boolean;
  exports: ListingExport[];
  /** Blank uses cost, or £0.01 when cost is blank. The schedule never goes under this. */
  floorPriceGbp?: number | null;
  lastRepriceAt?: string | null;
  lastRelistAt?: string | null;
  delists?: DelistRecord[];
  priceEvents?: PriceEvent[];
}

export interface WorkflowState {
  listings: WorkflowListing[];
  strategies: SellingStrategy[];
}

export interface AdapterResult {
  status: 'exported' | 'failed' | 'not_connected';
  failureReason: string | null;
  externalId: string | null;
}

export interface EbaySellOutcome {
  mode: 'sandbox' | 'production' | 'unconfigured' | 'refused';
  published: boolean;
  listingId: string;
  note: string;
}

type Ok<T> = { ok: true } & T;
type Err = { ok: false; error: string };

export function migrationNotice(): string {
  return `The listing workflow tables are not in this database yet. Apply migration ${LISTING_WORKFLOW_MIGRATION}. Until then these listings stay on this browser and are labelled as practice data.`;
}

export function practiceNotice(): string {
  return 'Practice listings on this browser. They are not shop records. Sign in to save them to the shop.';
}

export function formatListingPrice(amount: number): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function relativeTime(iso: string, nowMs: number): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  const minutes = Math.round((nowMs - then) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  return new Date(then).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function emptyTracking(): InternalTracking {
  return {
    costGbp: null,
    source: '',
    shelfLocation: '',
    batch: '',
    sku: '',
    giftAidEligible: false,
    giftAidReference: '',
    shopCode: '',
  };
}

export function builtinStrategies(organisationId: string): SellingStrategy[] {
  return [
    {
      id: `builtin:${organisationId}:bin_gtc`,
      organisationId,
      name: 'Buy It Now GTC',
      kind: 'bin_gtc',
      repriceEveryDays: null,
      relistEveryDays: null,
      priceStepPct: null,
      notes: "Fixed price, Good 'Til Cancelled. The listing stays up until it sells or you end it.",
      builtin: true,
    },
    {
      id: `builtin:${organisationId}:reprice_relist`,
      organisationId,
      name: 'Reprice and relist',
      kind: 'reprice_relist',
      repriceEveryDays: 7,
      relistEveryDays: 30,
      priceStepPct: 10,
      notes: 'Reduce the price every 7 days, never below the floor price, and relist every 30 days on eBay, Shopify, and Etsy when those official APIs are connected. Partner marketplaces stay assisted.',
      builtin: true,
    },
    {
      id: `builtin:${organisationId}:custom`,
      organisationId,
      name: 'Custom',
      kind: 'custom',
      repriceEveryDays: null,
      relistEveryDays: null,
      priceStepPct: null,
      notes: 'Write the selling plan in the notes. Marginn stores it on the listing and does not run it automatically.',
      builtin: true,
    },
  ];
}

export function ensureBuiltins(state: WorkflowState, organisationId: string): WorkflowState {
  const builtins = builtinStrategies(organisationId);
  const present = new Set(state.strategies.filter((row) => row.builtin).map((row) => row.kind));
  const missing = builtins.filter((row) => !present.has(row.kind));
  if (missing.length === 0) return state;
  return { ...state, strategies: [...missing, ...state.strategies] };
}

export function strategySummary(strategy: SellingStrategy): string {
  if (strategy.kind === 'bin_gtc') return "Buy It Now · Good 'Til Cancelled";
  if (strategy.kind === 'reprice_relist') {
    return `Reprice every ${strategy.repriceEveryDays} days · relist every ${strategy.relistEveryDays} days · ${strategy.priceStepPct}% step`;
  }
  const notes = strategy.notes.trim();
  return notes.length > 80 ? `${notes.slice(0, 77)}…` : notes || 'Custom plan';
}

export function specificsFromStrategy(specifics: MarketplaceSpecifics, strategy: SellingStrategy | null): MarketplaceSpecifics {
  if (!strategy || strategy.kind === 'custom') {
    return { ...specifics, format: specifics.format || 'Custom', duration: specifics.duration || 'Custom' };
  }
  if (strategy.kind === 'bin_gtc') {
    return { ...specifics, format: 'Buy It Now', duration: 'GTC' };
  }
  return {
    ...specifics,
    format: 'Buy It Now',
    duration: `Relist every ${strategy.relistEveryDays} days`,
  };
}

function swatch(label: string, fill: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480"><rect width="480" height="480" fill="${fill}"/><text x="240" y="260" text-anchor="middle" font-family="sans-serif" font-size="64" fill="#f6f4f0">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function sampleWorkflow(input: { organisationId: string; shopId: string; nowMs: number }): WorkflowState {
  const { organisationId, shopId, nowMs } = input;
  const strategies = builtinStrategies(organisationId);
  const bin = strategies[0]?.id ?? null;
  const at = (msAgo: number) => new Date(nowMs - msAgo).toISOString();
  const base = {
    organisationId,
    shopId,
    sample: true as const,
    approvedAt: null as string | null,
  };

  const listings: WorkflowListing[] = [
    {
      ...base,
      id: 'sample-ralph',
      title: 'Ralph Lauren oxford shirt',
      description: 'Oxford shirt from the shop rail. Size L. Charity shop stock.',
      priceGbp: 18,
      photoUrls: [swatch('RL', '#24543a')],
      status: 'qc',
      tracking: {
        costGbp: 0,
        source: 'Donation',
        shelfLocation: 'Rail C',
        batch: 'BAG-14',
        sku: 'SH-C-022',
        giftAidEligible: true,
        giftAidReference: 'GA-2026-022',
        shopCode: 'BRI-01',
      },
      specifics: { category: 'Shirt', condition: 'Good', size: 'L', brand: 'Ralph Lauren', format: '', duration: '' },
      strategyId: null,
      createdByName: 'Tom Reid',
      createdAt: at(20 * 60000),
      updatedAt: at(20 * 60000),
      exports: [],
    },
    {
      ...base,
      id: 'sample-barbour',
      title: 'Barbour Bedale wax jacket',
      description: 'Waxed jacket, size M. From a Gift Aid donation.',
      priceGbp: 45,
      photoUrls: [swatch('Barbour', '#1a3d2b')],
      status: 'qc',
      tracking: {
        costGbp: 0,
        source: 'Donation',
        shelfLocation: 'Rail A3',
        batch: 'BAG-14',
        sku: 'SH-A3-014',
        giftAidEligible: true,
        giftAidReference: 'GA-2026-014',
        shopCode: 'BRI-01',
      },
      specifics: { category: 'Jacket', condition: 'Good', size: 'M', brand: 'Barbour', format: 'Buy It Now', duration: 'GTC' },
      strategyId: bin,
      createdByName: 'Amina Shah',
      createdAt: at(2 * 3600000),
      updatedAt: at(2 * 3600000),
      exports: [
        { marketplace: 'ebay', status: 'pending', failureReason: null, externalId: null, updatedAt: at(2 * 3600000) },
        {
          marketplace: 'vinted',
          status: 'not_connected',
          failureReason: unconnectedReason('vinted'),
          externalId: null,
          updatedAt: at(90 * 60000),
        },
      ],
    },
    {
      ...base,
      id: 'sample-nike',
      title: 'Nike Dunk Low',
      description: 'Trainers, UK 8. Bought in to resell. eBay sandbox publish was refused.',
      priceGbp: 55,
      photoUrls: [swatch('Nike', '#2d5a40')],
      status: 'qc',
      tracking: {
        costGbp: 18,
        source: 'Vinted',
        shelfLocation: 'Bin 2',
        batch: 'BAG-14',
        sku: 'SH-B2-008',
        giftAidEligible: false,
        giftAidReference: '',
        shopCode: 'BRI-01',
      },
      specifics: { category: 'Trainers', condition: 'Good', size: 'UK 8', brand: 'Nike', format: 'Buy It Now', duration: 'GTC' },
      strategyId: bin,
      createdByName: 'Tom Reid',
      createdAt: at(26 * 3600000),
      updatedAt: at(30 * 60000),
      exports: [
        {
          marketplace: 'ebay',
          status: 'failed',
          failureReason: 'eBay Sell API refused the offer in the sandbox. Check the business policies on the connected account, then retry. Nothing was scraped.',
          externalId: null,
          updatedAt: at(30 * 60000),
        },
      ],
    },
    {
      ...base,
      id: 'sample-levis',
      title: "Levi's 501 jeans",
      description: 'Straight jeans, W32 L32. Live on eBay sandbox.',
      priceGbp: 22,
      floorPriceGbp: 15,
      photoUrls: [swatch("501", '#122b1e')],
      status: 'active',
      tracking: {
        costGbp: 0,
        source: 'Donation',
        shelfLocation: 'Rail B1',
        batch: 'BAG-12',
        sku: 'SH-B1-003',
        giftAidEligible: false,
        giftAidReference: '',
        shopCode: 'BRI-01',
      },
      specifics: { category: 'Jeans', condition: 'Good', size: 'W32 L32', brand: "Levi's", format: 'Buy It Now', duration: 'GTC' },
      strategyId: strategies[1]?.id ?? bin,
      createdByName: 'Amina Shah',
      createdAt: at(3 * 86400000),
      updatedAt: at(10 * 86400000),
      approvedAt: at(10 * 86400000),
      exports: [
        { marketplace: 'ebay', status: 'exported', failureReason: null, externalId: 'sandbox-1001', updatedAt: at(2 * 86400000) },
        { marketplace: 'shopify', status: 'exported', failureReason: null, externalId: 'shopify-9001', updatedAt: at(2 * 86400000) },
        { marketplace: 'vinted', status: 'exported', failureReason: null, externalId: 'manual', updatedAt: at(2 * 86400000) },
      ],
    },
    {
      ...base,
      id: 'sample-carhartt',
      title: 'Carhartt beanie',
      description: 'Beanie from a car boot buy. Sold.',
      priceGbp: 12,
      photoUrls: [swatch('Carhartt', '#3d6b52')],
      status: 'sold',
      tracking: {
        costGbp: 4,
        source: 'Car Boot',
        shelfLocation: 'Bin 1',
        batch: 'BOOT-3',
        sku: 'SH-B1-001',
        giftAidEligible: false,
        giftAidReference: '',
        shopCode: 'BRI-01',
      },
      specifics: { category: 'Knitwear', condition: 'Good', size: 'One size', brand: 'Carhartt', format: 'Buy It Now', duration: 'GTC' },
      strategyId: bin,
      createdByName: 'Priya Nair',
      createdAt: at(6 * 86400000),
      updatedAt: at(86400000),
      approvedAt: at(5 * 86400000),
      exports: [
        { marketplace: 'ebay', status: 'exported', failureReason: null, externalId: 'sandbox-1000', updatedAt: at(5 * 86400000) },
      ],
    },
  ];

  return { listings, strategies };
}

export function recentListings(listings: WorkflowListing[], limit = 12): WorkflowListing[] {
  return [...listings]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, limit);
}

export function qcQueue(listings: WorkflowListing[]): WorkflowListing[] {
  return listings
    .filter((row) => row.status === 'qc')
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export interface QcPreview {
  id: string;
  title: string;
  photoUrl: string | null;
}

export interface FailureSummary {
  listingId: string;
  title: string;
  marketplace: MarketplaceId;
  marketplaceLabel: string;
  reason: string;
  status: 'failed' | 'not_connected' | 'manual_reminder';
  kind: 'export' | 'delist';
}

export interface AttentionSummary {
  qcCount: number;
  qcPreviews: QcPreview[];
  failureCount: number;
  failures: FailureSummary[];
}

export function needsAttention(listings: WorkflowListing[]): AttentionSummary {
  const queue = qcQueue(listings);
  const failures: FailureSummary[] = [];
  for (const listing of recentListings(listings, 200)) {
    for (const row of listing.exports) {
      if (row.status !== 'failed' && row.status !== 'not_connected') continue;
      if (!row.failureReason) continue;
      failures.push({
        listingId: listing.id,
        title: listing.title,
        marketplace: row.marketplace,
        marketplaceLabel: MARKETPLACE_LABEL[row.marketplace],
        reason: row.failureReason,
        status: row.status,
        kind: 'export',
      });
    }
    const latest = new Map<MarketplaceId, NonNullable<WorkflowListing['delists']>[number]>();
    for (const row of listing.delists ?? []) latest.set(row.marketplace, row);
    for (const row of latest.values()) {
      if (row.status !== 'failed' && row.status !== 'manual_reminder') continue;
      failures.push({
        listingId: listing.id,
        title: listing.title,
        marketplace: row.marketplace,
        marketplaceLabel: MARKETPLACE_LABEL[row.marketplace],
        reason: row.detail,
        status: row.status === 'failed' ? 'failed' : 'manual_reminder',
        kind: 'delist',
      });
    }
  }
  return {
    qcCount: queue.length,
    qcPreviews: queue.slice(0, 4).map((row) => ({
      id: row.id,
      title: row.title,
      photoUrl: row.photoUrls[0] ?? null,
    })),
    failureCount: failures.length,
    failures: failures.slice(0, 8),
  };
}

export interface FeedCard {
  id: string;
  title: string;
  priceLabel: string;
  status: WorkflowStatus;
  statusLabel: string;
  photoUrl: string | null;
}

export function feedCard(listing: WorkflowListing): FeedCard {
  return {
    id: listing.id,
    title: listing.title,
    priceLabel: formatListingPrice(listing.priceGbp),
    status: listing.status,
    statusLabel: STATUS_LABEL[listing.status],
    photoUrl: listing.photoUrls[0] ?? null,
  };
}

export interface QcRowModel {
  id: string;
  title: string;
  priceLabel: string;
  creator: string;
  when: string;
  photoUrl: string | null;
}

export function qcRow(listing: WorkflowListing, nowMs: number): QcRowModel {
  return {
    id: listing.id,
    title: listing.title,
    priceLabel: formatListingPrice(listing.priceGbp),
    creator: listing.createdByName,
    when: relativeTime(listing.createdAt, nowMs),
    photoUrl: listing.photoUrls[0] ?? null,
  };
}

export function unconnectedReason(marketplace: MarketplaceId): string {
  const label = MARKETPLACE_LABEL[marketplace];
  if (channelAccess(marketplace) === 'official') {
    return `${label} official API is not connected for this shop. The export stays queued. Nothing was posted and nothing was scraped.`;
  }
  return `${label} has no open self-serve listing API. It needs a partner API. Use Assisted Export to copy the listing. Nothing was posted and nothing was scraped.`;
}

export function classifyEbaySell(outcome: EbaySellOutcome): AdapterResult {
  if (outcome.published && outcome.listingId.trim()) {
    return { status: 'exported', externalId: outcome.listingId.trim(), failureReason: null };
  }
  const note = outcome.note.trim() || 'eBay did not publish this listing.';
  if (
    outcome.mode === 'unconfigured'
    || /not connected|not reached|nothing was published|nothing was scraped/i.test(note)
  ) {
    return { status: 'not_connected', externalId: null, failureReason: note };
  }
  return { status: 'failed', externalId: null, failureReason: note };
}

function isMarketplace(value: string): value is MarketplaceId {
  return (MARKETPLACES as readonly string[]).includes(value);
}

export function setTargetMarketplaces(
  listing: WorkflowListing,
  selected: readonly string[],
  at: string,
): Ok<{ listing: WorkflowListing }> | Err {
  const unique: MarketplaceId[] = [];
  for (const value of selected) {
    if (!isMarketplace(value)) return { ok: false, error: 'Unknown marketplace.' };
    if (!unique.includes(value)) unique.push(value);
  }
  const removedExported = listing.exports.find(
    (row) => row.status === 'exported' && !unique.includes(row.marketplace),
  );
  if (removedExported) {
    return { ok: false, error: `${MARKETPLACE_LABEL[removedExported.marketplace]} already exported. Leave it selected.` };
  }
  const exports: ListingExport[] = MARKETPLACES.filter((id) => unique.includes(id)).map((marketplace) => {
    const existing = listing.exports.find((row) => row.marketplace === marketplace);
    if (existing) return existing;
    if (marketplace === 'ebay') {
      return { marketplace, status: 'pending', failureReason: null, externalId: null, updatedAt: at };
    }
    return {
      marketplace,
      status: 'not_connected',
      failureReason: unconnectedReason(marketplace),
      externalId: null,
      updatedAt: at,
    };
  });
  return { ok: true, listing: { ...listing, exports, updatedAt: at } };
}

export function canRetry(listing: WorkflowListing, marketplace: MarketplaceId): { ok: true } | Err {
  const row = listing.exports.find((item) => item.marketplace === marketplace);
  if (!row) return { ok: false, error: 'Select that marketplace before retrying.' };
  if (row.status === 'exported') return { ok: false, error: `${MARKETPLACE_LABEL[marketplace]} already exported.` };
  return { ok: true };
}

export function applyExportResult(
  listing: WorkflowListing,
  marketplace: MarketplaceId,
  result: AdapterResult,
  at: string,
): Ok<{ listing: WorkflowListing }> | Err {
  const gate = canRetry(listing, marketplace);
  if (!gate.ok) return gate;
  if (result.status === 'exported' && marketplace === 'ebay' && !result.externalId?.trim()) {
    return { ok: false, error: 'eBay did not return a listing id, so this was not marked exported.' };
  }
  if ((result.status === 'failed' || result.status === 'not_connected') && !result.failureReason?.trim()) {
    return { ok: false, error: 'A failure needs a reason.' };
  }
  const next: ListingExport = {
    marketplace,
    status: result.status,
    failureReason: result.status === 'exported' ? null : result.failureReason,
    externalId: result.status === 'exported' ? (result.externalId?.trim() || null) : null,
    updatedAt: at,
  };
  return {
    ok: true,
    listing: {
      ...listing,
      updatedAt: at,
      exports: listing.exports.map((row) => (row.marketplace === marketplace ? next : row)),
    },
  };
}

function trimTo(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function validateTracking(input: InternalTracking): Ok<{ tracking: InternalTracking }> | Err {
  const cost = input.costGbp;
  if (cost != null && (!Number.isFinite(cost) || cost < 0 || cost > 5000)) {
    return { ok: false, error: 'Cost must be between £0 and £5,000, or left blank.' };
  }
  const source = trimTo(input.source, 80);
  const shelfLocation = trimTo(input.shelfLocation, 80);
  const batch = trimTo(input.batch, 64);
  const sku = trimTo(input.sku, 64);
  const giftAidReference = trimTo(input.giftAidReference, 80);
  const shopCode = trimTo(input.shopCode, 32);
  if (sku && !/^[A-Za-z0-9._-]+$/.test(sku)) {
    return { ok: false, error: 'SKU can use letters, numbers, dots, hyphens, and underscores.' };
  }
  if (shopCode && !/^[A-Za-z0-9-]+$/.test(shopCode)) {
    return { ok: false, error: 'Shop code can use letters, numbers, and hyphens.' };
  }
  if (input.giftAidEligible && !giftAidReference) {
    return { ok: false, error: 'Add a Gift Aid reference when the item is Gift Aid eligible.' };
  }
  return {
    ok: true,
    tracking: {
      costGbp: cost == null ? null : Math.round(cost * 100) / 100,
      source,
      shelfLocation,
      batch,
      sku,
      giftAidEligible: input.giftAidEligible,
      giftAidReference: input.giftAidEligible ? giftAidReference : '',
      shopCode,
    },
  };
}

export function validateStrategy(input: {
  id: string;
  organisationId: string;
  name: string;
  kind: StrategyKind;
  repriceEveryDays: number | null;
  relistEveryDays: number | null;
  priceStepPct: number | null;
  notes: string;
  builtin?: boolean;
}): Ok<{ strategy: SellingStrategy }> | Err {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) return { ok: false, error: 'Name the strategy in 2 to 80 characters.' };
  const notes = input.notes.trim();
  if (input.kind === 'bin_gtc') {
    return {
      ok: true,
      strategy: {
        id: input.id,
        organisationId: input.organisationId,
        name,
        kind: 'bin_gtc',
        repriceEveryDays: null,
        relistEveryDays: null,
        priceStepPct: null,
        notes,
        builtin: input.builtin === true,
      },
    };
  }
  if (input.kind === 'reprice_relist') {
    const reprice = input.repriceEveryDays;
    const relist = input.relistEveryDays;
    const step = input.priceStepPct;
    if (reprice == null || relist == null || step == null) {
      return { ok: false, error: 'Set how often to reprice, how often to relist, and the price step.' };
    }
    if (!Number.isInteger(reprice) || reprice < 1 || reprice > 90) {
      return { ok: false, error: 'Reprice cadence must be a whole number of days from 1 to 90.' };
    }
    if (!Number.isInteger(relist) || relist < 1 || relist > 90) {
      return { ok: false, error: 'Relist cadence must be a whole number of days from 1 to 90.' };
    }
    if (!Number.isFinite(step) || step < 1 || step > 50) {
      return { ok: false, error: 'Price step must be between 1% and 50%.' };
    }
    return {
      ok: true,
      strategy: {
        id: input.id,
        organisationId: input.organisationId,
        name,
        kind: 'reprice_relist',
        repriceEveryDays: reprice,
        relistEveryDays: relist,
        priceStepPct: Math.round(step * 10) / 10,
        notes,
        builtin: input.builtin === true,
      },
    };
  }
  if (notes.length < 2) return { ok: false, error: 'Custom strategies need a short note describing the plan.' };
  return {
    ok: true,
    strategy: {
      id: input.id,
      organisationId: input.organisationId,
      name,
      kind: 'custom',
      repriceEveryDays: null,
      relistEveryDays: null,
      priceStepPct: null,
      notes,
      builtin: input.builtin === true,
    },
  };
}

export interface DraftInput {
  id: string;
  organisationId: string;
  shopId: string;
  title: string;
  priceGbp: number;
  brand: string;
  createdByName: string;
  now: string;
  photoUrls?: string[];
  category?: string;
  condition?: string;
}

export function createDraft(state: WorkflowState, input: DraftInput): Ok<{ state: WorkflowState; listing: WorkflowListing }> | Err {
  const title = input.title.trim();
  if (title.length < 2) return { ok: false, error: 'Add a title of at least 2 characters.' };
  if (!Number.isFinite(input.priceGbp) || input.priceGbp <= 0 || input.priceGbp > 5000) {
    return { ok: false, error: 'Price must be greater than £0 and at most £5,000.' };
  }
  const creator = input.createdByName.trim();
  if (!creator) return { ok: false, error: 'Add the name of the person who created the draft.' };
  const brand = trimTo(input.brand, 80);
  const listing: WorkflowListing = {
    id: input.id,
    organisationId: input.organisationId,
    shopId: input.shopId,
    title,
    description: '',
    priceGbp: Math.round(input.priceGbp * 100) / 100,
    photoUrls: (input.photoUrls ?? []).filter((url) => url.trim().length > 0),
    status: 'qc',
    tracking: emptyTracking(),
    specifics: {
      category: trimTo(input.category ?? '', 40),
      condition: trimTo(input.condition ?? '', 40),
      size: '',
      brand,
      format: '',
      duration: '',
    },
    strategyId: null,
    createdByName: creator.slice(0, 80),
    createdAt: input.now,
    updatedAt: input.now,
    approvedAt: null,
    exports: [],
  };
  return {
    ok: true,
    listing,
    state: {
      ...state,
      listings: [listing, ...state.listings.filter((row) => !row.sample)],
    },
  };
}

export interface ListingDetails {
  title: string;
  description: string;
  priceGbp: number;
  specifics: MarketplaceSpecifics;
}

export function applyDetails(listing: WorkflowListing, details: ListingDetails, at: string): Ok<{ listing: WorkflowListing }> | Err {
  const title = details.title.trim();
  if (title.length < 2) return { ok: false, error: 'Title must be at least 2 characters.' };
  if (!Number.isFinite(details.priceGbp) || details.priceGbp <= 0 || details.priceGbp > 5000) {
    return { ok: false, error: 'Price must be greater than £0 and at most £5,000.' };
  }
  const specifics: MarketplaceSpecifics = {
    category: trimTo(details.specifics.category, 40),
    condition: trimTo(details.specifics.condition, 40),
    size: trimTo(details.specifics.size, 40),
    brand: trimTo(details.specifics.brand, 80),
    format: trimTo(details.specifics.format, 40),
    duration: trimTo(details.specifics.duration, 40),
  };
  return {
    ok: true,
    listing: {
      ...listing,
      title,
      description: details.description.trim().slice(0, 4000),
      priceGbp: Math.round(details.priceGbp * 100) / 100,
      specifics,
      updatedAt: at,
    },
  };
}

export function assignStrategy(
  listing: WorkflowListing,
  strategyId: string,
  strategies: readonly SellingStrategy[],
  at: string,
): Ok<{ listing: WorkflowListing }> | Err {
  if (listing.status !== 'qc' && listing.status !== 'active') {
    return { ok: false, error: 'Choose the strategy before the listing is sold or withdrawn.' };
  }
  const strategy = strategies.find((row) => row.id === strategyId);
  if (!strategy) return { ok: false, error: 'Choose a selling strategy.' };
  return {
    ok: true,
    listing: {
      ...listing,
      strategyId: strategy.id,
      specifics: specificsFromStrategy(listing.specifics, strategy),
      updatedAt: at,
    },
  };
}

export function markSold(listing: WorkflowListing, at: string): Ok<{ listing: WorkflowListing }> | Err {
  if (listing.status !== 'active') return { ok: false, error: 'Only an active listing can be marked sold.' };
  return { ok: true, listing: { ...listing, status: 'sold', updatedAt: at } };
}

export function applyTracking(listing: WorkflowListing, tracking: InternalTracking, at: string): Ok<{ listing: WorkflowListing }> | Err {
  const checked = validateTracking(tracking);
  if (!checked.ok) return checked;
  return { ok: true, listing: { ...listing, tracking: checked.tracking, updatedAt: at } };
}

function replaceListing(listings: WorkflowListing[], listing: WorkflowListing): WorkflowListing[] {
  return listings.map((row) => (row.id === listing.id ? listing : row));
}

export function approveAndAdvance(
  state: WorkflowState,
  listingId: string,
  strategyId: string,
  at: string,
): Ok<{ state: WorkflowState; nextId: string | null }> | Err {
  const listing = state.listings.find((row) => row.id === listingId);
  if (!listing) return { ok: false, error: 'That listing is not in the queue.' };
  if (listing.status !== 'qc') return { ok: false, error: 'Only a QC draft can be approved.' };
  const strategy = state.strategies.find((row) => row.id === strategyId);
  if (!strategy) return { ok: false, error: 'Choose a selling strategy before approving.' };
  const queue = qcQueue(state.listings);
  const index = queue.findIndex((row) => row.id === listingId);
  const approved: WorkflowListing = {
    ...listing,
    status: 'active',
    strategyId: strategy.id,
    specifics: specificsFromStrategy(listing.specifics, strategy),
    approvedAt: at,
    updatedAt: at,
  };
  const listings = replaceListing(state.listings, approved);
  const remaining = queue.filter((row) => row.id !== listingId);
  const next = remaining.find((row) => queue.indexOf(row) > index) ?? remaining[0] ?? null;
  return { ok: true, state: { ...state, listings }, nextId: next?.id ?? null };
}

export function saveStrategy(state: WorkflowState, strategy: SellingStrategy): Ok<{ state: WorkflowState }> | Err {
  const existing = state.strategies.find((row) => row.id === strategy.id);
  if (existing?.builtin) return { ok: false, error: 'Built-in presets stay as they are. Create a new strategy to change the plan.' };
  const checked = validateStrategy(strategy);
  if (!checked.ok) return checked;
  const strategies = existing
    ? state.strategies.map((row) => (row.id === strategy.id ? checked.strategy : row))
    : [...state.strategies, checked.strategy];
  return { ok: true, state: { ...state, strategies } };
}

export function removeStrategy(state: WorkflowState, strategyId: string): Ok<{ state: WorkflowState }> | Err {
  const strategy = state.strategies.find((row) => row.id === strategyId);
  if (!strategy) return { ok: false, error: 'Strategy not found.' };
  if (strategy.builtin) return { ok: false, error: 'Built-in presets stay in the list.' };
  return {
    ok: true,
    state: {
      strategies: state.strategies.filter((row) => row.id !== strategyId),
      listings: state.listings.map((row) => (
        row.strategyId === strategyId ? { ...row, strategyId: null } : row
      )),
    },
  };
}

export function withListing(
  state: WorkflowState,
  listingId: string,
  update: (listing: WorkflowListing) => Ok<{ listing: WorkflowListing }> | Err,
): Ok<{ state: WorkflowState; listing: WorkflowListing }> | Err {
  const current = state.listings.find((row) => row.id === listingId);
  if (!current) return { ok: false, error: 'Listing not found.' };
  const next = update(current);
  if (!next.ok) return next;
  return { ok: true, listing: next.listing, state: { ...state, listings: replaceListing(state.listings, next.listing) } };
}
