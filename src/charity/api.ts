import { supabase } from '../supabaseClient';
import type { ShopCategory, ShopCondition } from './pricingGuide';
import type { OnlineReason, OnlineValueSource, PriceSource } from './priceAdvice';
import type { ReserveRules } from './reserveRules';
import type { IdentificationSource } from './identifyItem';

export interface CharityOrganisation {
  id: string;
  name: string;
  plan: string;
  paid_shop_seats: number;
}

export interface CharityShop {
  id: string;
  organisation_id: string;
  name: string;
  town: string | null;
  postcode: string | null;
  address: string | null;
  opening_hours: string | null;
  public_listing: boolean;
  listing_max_age_days: number;
  rail_ratio?: number;
  send_online_threshold_gbp?: number;
  postage_gbp?: number;
  /** Fraction, 0.06 = 6%. Not collected. */
  commission_rate?: number;
}

export interface CharityMembership {
  id: string;
  organisation_id: string;
  shop_id: string | null;
  user_id: string | null;
  email: string;
  role: 'chain_admin' | 'shop_manager' | 'volunteer' | 'hq_admin' | 'regional_manager' | 'trustee_readonly';
  status: 'invited' | 'active' | 'revoked';
}

export interface CharityPricedItemRow {
  id: string;
  shop_id: string;
  session_id: string | null;
  category: string;
  brand: string;
  style: string;
  condition: string;
  suggested_price_gbp: number | null;
  price_low_gbp: number | null;
  price_high_gbp: number | null;
  price_source: PriceSource;
  sell_online: boolean;
  online_reason: OnlineReason | null;
  online_value_gbp: number | null;
  online_value_source: OnlineValueSource;
  identification_source: IdentificationSource;
  gift_aid: boolean;
  donor_reference: string | null;
  size_label: string;
  hidden_from_public: boolean;
  sold_at: string | null;
  created_at: string;
}

export function schemaMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  return (
    msg.includes('42p01') ||
    msg.includes('pgrst205') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist') ||
    msg.includes('charity_organisations') ||
    msg.includes('charity_memberships') ||
    msg.includes('could not find the function')
  );
}

export async function acceptInvites(): Promise<void> {
  const { error } = await supabase.rpc('charity_accept_my_invites');
  if (error && !schemaMissing(error)) {
    console.warn('[charity] accept invites', error.message);
  }
}

export async function loadMyMemberships(): Promise<CharityMembership[]> {
  const { data, error } = await supabase
    .from('charity_memberships')
    .select('id, organisation_id, shop_id, user_id, email, role, status')
    .eq('status', 'active');
  if (error) throw error;
  return (data ?? []) as CharityMembership[];
}

export async function loadOrganisation(id: string): Promise<CharityOrganisation | null> {
  const { data, error } = await supabase
    .from('charity_organisations')
    .select('id, name, plan, paid_shop_seats')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data as CharityOrganisation | null;
}

export async function loadShops(organisationId: string): Promise<CharityShop[]> {
  const { data, error } = await supabase
    .from('charity_shops')
    .select('id, organisation_id, name, town, postcode, address, opening_hours, public_listing, listing_max_age_days, rail_ratio, send_online_threshold_gbp, postage_gbp, commission_rate')
    .eq('organisation_id', organisationId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as CharityShop[];
}

export async function createOrganisation(input: {
  name: string;
  shopName: string;
  town: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('charity_create_organisation', {
    p_name: input.name,
    p_shop_name: input.shopName,
    p_town: input.town,
  });
  if (error) throw error;
  return String(data);
}

export async function addShop(input: {
  organisationId: string;
  name: string;
  town: string;
}): Promise<void> {
  const { error } = await supabase.from('charity_shops').insert({
    organisation_id: input.organisationId,
    name: input.name.trim(),
    town: input.town.trim() || null,
  });
  if (error) throw error;
}

export async function inviteMember(input: {
  organisationId: string;
  shopId: string | null;
  email: string;
  role: 'chain_admin' | 'shop_manager' | 'volunteer' | 'hq_admin' | 'regional_manager' | 'trustee_readonly';
}): Promise<void> {
  const { error } = await supabase.from('charity_memberships').insert({
    organisation_id: input.organisationId,
    shop_id: input.role === 'chain_admin' ? null : input.shopId,
    email: input.email.trim().toLowerCase(),
    role: input.role,
    status: 'invited',
    user_id: null,
  });
  if (error) throw error;
}

export async function loadTeam(organisationId: string): Promise<CharityMembership[]> {
  const { data, error } = await supabase
    .from('charity_memberships')
    .select('id, organisation_id, shop_id, user_id, email, role, status')
    .eq('organisation_id', organisationId)
    .neq('status', 'revoked')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as CharityMembership[];
}

export async function revokeInvite(id: string): Promise<void> {
  const { error } = await supabase
    .from('charity_memberships')
    .update({ status: 'revoked' })
    .eq('id', id);
  if (error) throw error;
}

export async function startSession(input: {
  organisationId: string;
  shopId: string;
  userId: string;
  label: string;
}): Promise<string> {
  const { data, error } = await supabase
    .from('charity_pricing_sessions')
    .insert({
      organisation_id: input.organisationId,
      shop_id: input.shopId,
      started_by: input.userId,
      label: input.label.trim() || 'This bag',
    })
    .select('id')
    .single();
  if (error) throw error;
  return String(data.id);
}

export async function endSession(id: string): Promise<void> {
  const { error } = await supabase
    .from('charity_pricing_sessions')
    .update({ ended_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

export interface NewPricedItem {
  organisationId: string;
  shopId: string;
  sessionId: string | null;
  userId: string;
  category: ShopCategory;
  brand: string;
  style: string;
  condition: ShopCondition;
  suggestedPriceGbp: number | null;
  lowGbp: number | null;
  highGbp: number | null;
  priceSource: PriceSource;
  sellOnline: boolean;
  onlineReason: OnlineReason | null;
  onlineValueGbp: number | null;
  onlineValueSource: OnlineValueSource;
  identificationSource: IdentificationSource;
  giftAid: boolean;
  donorReference: string;
  sizeLabel: string;
  imageUrl: string | null;
  /** Present for barcode scans. Omitted on retry when the column is not migrated. */
  barcode?: string;
  mediaFormat?: string;
}

export async function savePricedItem(item: NewPricedItem): Promise<string> {
  const extended = usesBarcodeExtension(item);
  let { data, error } = await supabase
    .from('charity_priced_items')
    .insert(pricedItemRow(item, false))
    .select('id')
    .single();
  if (error && extended) {
    const retry = await supabase
      .from('charity_priced_items')
      .insert(pricedItemRow(item, true))
      .select('id')
      .single();
    data = retry.data;
    error = retry.error;
  }
  if (error || !data) throw error ?? new Error('The priced item was not saved.');
  return String(data.id);
}

function usesBarcodeExtension(item: NewPricedItem): boolean {
  return item.identificationSource === 'barcode'
    || item.onlineValueSource === 'estimate'
    || item.onlineReason === 'format_signal'
    || Boolean(item.barcode)
    || Boolean(item.mediaFormat);
}

function pricedItemRow(item: NewPricedItem, legacy: boolean): Record<string, unknown> {
  const estimate = item.onlineValueSource === 'estimate';
  const row: Record<string, unknown> = {
    organisation_id: item.organisationId,
    shop_id: item.shopId,
    session_id: item.sessionId,
    priced_by: item.userId,
    category: item.category,
    brand: item.brand,
    style: item.style,
    condition: item.condition,
    suggested_price_gbp: item.suggestedPriceGbp,
    price_low_gbp: item.lowGbp,
    price_high_gbp: item.highGbp,
    price_source: item.priceSource,
    sell_online: item.sellOnline,
    online_reason: legacy && item.onlineReason === 'format_signal' ? 'brand_check' : item.onlineReason,
    online_value_gbp: legacy && estimate ? null : item.onlineValueGbp,
    online_value_source: legacy && estimate ? 'unavailable' : item.onlineValueSource,
    identification_source: legacy && item.identificationSource === 'barcode' ? 'staff' : item.identificationSource,
    gift_aid: item.giftAid,
    donor_reference: item.donorReference.trim() || null,
    size_label: item.sizeLabel.trim(),
    image_url: item.imageUrl,
  };
  if (!legacy) {
    if (item.barcode) row.barcode = item.barcode;
    if (item.mediaFormat) row.media_format = item.mediaFormat;
  }
  return row;
}

export async function loadShopHistory(shopId: string): Promise<CharityPricedItemRow[]> {
  const { data, error } = await supabase
    .from('charity_priced_items')
    .select(
      'id, shop_id, session_id, category, brand, style, condition, suggested_price_gbp, price_low_gbp, price_high_gbp, price_source, sell_online, online_reason, online_value_gbp, online_value_source, identification_source, gift_aid, donor_reference, size_label, hidden_from_public, sold_at, created_at',
    )
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as CharityPricedItemRow[];
}

export async function loadPublicImpact(): Promise<{ items_priced: number; shops: number } | null> {
  const { data, error } = await supabase.rpc('charity_public_impact');
  if (error) return null;
  if (!data || typeof data !== 'object') return null;
  const row = data as { items_priced?: unknown; shops?: unknown };
  return {
    items_priced: Number(row.items_priced ?? 0),
    shops: Number(row.shops ?? 0),
  };
}

export async function updateShopListing(input: {
  shopId: string;
  publicListing: boolean;
  town: string;
  postcode: string;
  address: string;
  openingHours: string;
  listingMaxAgeDays: number;
  railRatio?: number;
  sendOnlineThresholdGbp?: number;
  postageGbp?: number;
  commissionRate?: number;
}): Promise<void> {
  const days = Math.min(60, Math.max(1, Math.round(input.listingMaxAgeDays) || 14));
  const { error } = await supabase
    .from('charity_shops')
    .update({
      public_listing: input.publicListing,
      town: input.town.trim() || null,
      postcode: input.postcode.trim() || null,
      address: input.address.trim() || null,
      opening_hours: input.openingHours.trim() || null,
      listing_max_age_days: days,
      rail_ratio: input.railRatio,
      send_online_threshold_gbp: input.sendOnlineThresholdGbp,
      postage_gbp: input.postageGbp,
      commission_rate: input.commissionRate,
    })
    .eq('id', input.shopId);
  if (error) throw error;
}

export async function loadReserveSettings(shopId: string): Promise<ReserveRules | null> {
  const { data, error } = await supabase
    .from('charity_shops')
    .select('hold_deposit_percent, grace_window_hours, max_concurrent_reserves')
    .eq('id', shopId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as {
    hold_deposit_percent: number | null;
    grace_window_hours: number | null;
    max_concurrent_reserves: number | null;
  };
  return {
    holdDepositPercent: row.hold_deposit_percent,
    graceWindowHours: row.grace_window_hours,
    maxConcurrentReserves: row.max_concurrent_reserves,
  };
}

export async function saveReserveSettings(shopId: string, rules: ReserveRules): Promise<void> {
  const { error } = await supabase
    .from('charity_shops')
    .update({
      hold_deposit_percent: rules.holdDepositPercent,
      grace_window_hours: rules.graceWindowHours,
      max_concurrent_reserves: rules.maxConcurrentReserves,
    })
    .eq('id', shopId);
  if (error) {
    if (/hold_deposit_percent|grace_window_hours|max_concurrent_reserves|schema cache/i.test(error.message)) {
      throw new Error('The reserve columns are not on the live database yet. Apply supabase/migrations/20261215160000_reserve_shop_controls.sql when you are ready. Nothing was changed on the live project.');
    }
    throw error;
  }
}

export async function setItemRailState(id: string, patch: { hidden?: boolean; sold?: boolean }): Promise<void> {
  const update: Record<string, unknown> = {};
  if (patch.hidden != null) update.hidden_from_public = patch.hidden;
  if (patch.sold) update.sold_at = new Date().toISOString();
  const { error } = await supabase.from('charity_priced_items').update(update).eq('id', id);
  if (error) throw error;
}

export interface ResellerSearch {
  id: string;
  label: string;
  town: string | null;
  postcode: string | null;
  category: string | null;
  brand: string | null;
  size_label: string | null;
  min_price_gbp: number | null;
  max_price_gbp: number | null;
  alerts_requested: boolean;
}

export async function saveResellerSearch(filters: {
  town: string;
  postcode: string;
  category: string;
  size: string;
  brand: string;
  minPrice: string;
  maxPrice: string;
}): Promise<void> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error('Sign in to save a search');
  const { error } = await supabase.from('reseller_saved_searches').insert({
    user_id: userData.user.id,
    label: filters.brand || filters.town || filters.category || 'Saved search',
    town: filters.town.trim() || null,
    postcode: filters.postcode.trim() || null,
    category: filters.category || null,
    brand: filters.brand.trim() || null,
    size_label: filters.size.trim() || null,
    min_price_gbp: filters.minPrice === '' ? null : Number(filters.minPrice),
    max_price_gbp: filters.maxPrice === '' ? null : Number(filters.maxPrice),
    alerts_requested: false,
  });
  if (error) throw error;
}

export async function loadResellerSearches(): Promise<ResellerSearch[]> {
  const { data, error } = await supabase
    .from('reseller_saved_searches')
    .select('id, label, town, postcode, category, brand, size_label, min_price_gbp, max_price_gbp, alerts_requested')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ResellerSearch[];
}

export async function deleteResellerSearch(id: string): Promise<void> {
  const { error } = await supabase.from('reseller_saved_searches').delete().eq('id', id);
  if (error) throw error;
}

export function errorText(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
