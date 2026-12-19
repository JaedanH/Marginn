import { supabase } from '../supabaseClient';
import type { GiftAidDonor, GiftAidSale } from './giftAid.ts';

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export async function loadRemoteGiftAid(organisationId: string): Promise<{ donors: GiftAidDonor[]; sales: GiftAidSale[] }> {
  const [donorResult, saleResult, itemResult, shopResult] = await Promise.all([
    supabase
      .from('charity_gift_aid_donors')
      .select('id, shop_id, title, first_name, last_name, house, postcode, declaration_ref')
      .eq('organisation_id', organisationId),
    supabase
      .from('charity_gift_aid_sales')
      .select('id, donor_id, shop_id, listing_id, sold_at, net_proceeds_gbp, notified')
      .eq('organisation_id', organisationId),
    supabase
      .from('charity_priced_items')
      .select('id, shop_id, category, brand, style, gift_aid, donor_reference, suggested_price_gbp, sold_at, created_at')
      .eq('organisation_id', organisationId)
      .eq('gift_aid', true),
    supabase
      .from('charity_shops')
      .select('id, name, town')
      .eq('organisation_id', organisationId),
  ]);

  if (donorResult.error) throw donorResult.error;
  if (saleResult.error) throw saleResult.error;
  if (itemResult.error) throw itemResult.error;
  if (shopResult.error) throw shopResult.error;

  const shops = new Map((shopResult.data ?? []).map((row) => [String(row.id), row]));
  const donors: GiftAidDonor[] = (donorResult.data ?? []).map((row) => {
    const shop = shops.get(String(row.shop_id ?? ''));
    return {
      id: String(row.id),
      title: text(row.title),
      firstName: text(row.first_name),
      lastName: text(row.last_name),
      house: text(row.house),
      postcode: text(row.postcode),
      shopId: String(row.shop_id ?? ''),
      shopName: text(shop?.name, 'Shop'),
      region: text(shop?.town),
    };
  });

  const donorByRef = new Map<string, GiftAidDonor>();
  for (const row of donorResult.data ?? []) {
    const ref = text(row.declaration_ref).trim().toLowerCase();
    const donor = donors.find((item) => item.id === String(row.id));
    if (ref && donor) donorByRef.set(ref, donor);
  }

  const sales: GiftAidSale[] = [];
  const seen = new Set<string>();

  for (const row of saleResult.data ?? []) {
    const shop = shops.get(String(row.shop_id));
    const sale: GiftAidSale = {
      id: String(row.id),
      donorId: String(row.donor_id),
      listingTitle: 'Gift Aid sale',
      shopId: String(row.shop_id),
      shopName: text(shop?.name, 'Shop'),
      region: text(shop?.town),
      soldAt: text(row.sold_at),
      netProceedsGbp: Number(row.net_proceeds_gbp) || 0,
      notified: row.notified === true,
    };
    sales.push(sale);
    seen.add(sale.id);
  }

  for (const row of itemResult.data ?? []) {
    const id = `priced:${row.id}`;
    if (seen.has(id)) continue;
    const ref = text(row.donor_reference).trim().toLowerCase();
    const donor = ref ? donorByRef.get(ref) : undefined;
    const shop = shops.get(String(row.shop_id));
    const title = [text(row.brand), text(row.category), text(row.style)].filter(Boolean).join(' · ') || 'Gift Aid item';
    sales.push({
      id,
      donorId: donor?.id ?? '',
      listingTitle: title,
      shopId: String(row.shop_id),
      shopName: text(shop?.name, 'Shop'),
      region: text(shop?.town),
      soldAt: text(row.sold_at) || text(row.created_at),
      netProceedsGbp: Number(row.suggested_price_gbp) || 0,
      notified: false,
    });
  }

  return { donors, sales };
}
