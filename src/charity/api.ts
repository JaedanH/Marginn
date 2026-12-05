import { supabase } from '../supabaseClient';
import type { ShopCategory, ShopCondition } from './pricingGuide';
import type { OnlineReason, OnlineValueSource, PriceSource } from './priceAdvice';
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
}

export interface CharityMembership {
  id: string;
  organisation_id: string;
  shop_id: string | null;
  user_id: string | null;
  email: string;
  role: 'chain_admin' | 'shop_manager' | 'volunteer';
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
    .select('id, organisation_id, name, town')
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
  role: 'chain_admin' | 'shop_manager' | 'volunteer';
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
  imageUrl: string | null;
}

export async function savePricedItem(item: NewPricedItem): Promise<string> {
  const { data, error } = await supabase
    .from('charity_priced_items')
    .insert({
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
      online_reason: item.onlineReason,
      online_value_gbp: item.onlineValueGbp,
      online_value_source: item.onlineValueSource,
      identification_source: item.identificationSource,
      gift_aid: item.giftAid,
      donor_reference: item.donorReference.trim() || null,
      image_url: item.imageUrl,
    })
    .select('id')
    .single();
  if (error) throw error;
  return String(data.id);
}

export async function loadShopHistory(shopId: string): Promise<CharityPricedItemRow[]> {
  const { data, error } = await supabase
    .from('charity_priced_items')
    .select(
      'id, shop_id, session_id, category, brand, style, condition, suggested_price_gbp, price_low_gbp, price_high_gbp, price_source, sell_online, online_reason, online_value_gbp, online_value_source, identification_source, gift_aid, donor_reference, created_at',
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

export function errorText(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
