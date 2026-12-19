import { supabase } from '../supabaseClient.ts';
import { schemaMissing } from '../charity/api.ts';
import type { OutfitSlot } from './slots.ts';
import type { OutfitBundle, SavedOutfit } from './types.ts';

export async function saveRemoteOutfit(outfit: SavedOutfit, userId: string): Promise<string | null> {
  const { error } = await supabase.from('shopper_outfits').upsert({
    id: outfit.id,
    owner_user_id: userId,
    title: outfit.title,
    share_token: outfit.shareToken,
    updated_at: outfit.updatedAt,
  });
  if (error) return schemaMissing(error) ? null : error.message;

  await supabase.from('shopper_outfit_items').delete().eq('outfit_id', outfit.id);
  const rows = (Object.entries(outfit.slots) as Array<[OutfitSlot, SavedOutfit['slots'][OutfitSlot]]>)
    .filter((entry) => entry[1])
    .map(([slot, piece], index) => ({
      outfit_id: outfit.id,
      slot,
      source: piece!.source,
      item_id: piece!.id,
      sort_order: index,
    }));
  if (rows.length === 0) return null;
  const inserted = await supabase.from('shopper_outfit_items').insert(rows);
  if (inserted.error) return schemaMissing(inserted.error) ? null : inserted.error.message;
  return null;
}

export async function reserveRemoteOutfit(outfitId: string): Promise<{ ok: true } | { ok: false; error: string; missing: boolean }> {
  const { error } = await supabase.rpc('shopper_reserve_outfit', { p_outfit: outfitId });
  if (!error) return { ok: true };
  return { ok: false, error: error.message, missing: schemaMissing(error) };
}

export async function publishRemoteBundle(bundle: OutfitBundle): Promise<string | null> {
  const { error } = await supabase.from('charity_outfit_bundles').upsert({
    id: bundle.id,
    organisation_id: bundle.organisationId,
    shop_id: bundle.shopId,
    title: bundle.title,
    description: bundle.description,
    sum_of_parts_gbp: bundle.sumOfPartsGbp,
    bundle_price_gbp: bundle.bundlePriceGbp,
    cover_photo_urls: bundle.coverPhotoUrls,
    status: bundle.status,
    attention_reason: bundle.attentionReason,
    published_at: bundle.publishedAt,
    updated_at: bundle.updatedAt,
  });
  if (error) return schemaMissing(error) ? null : error.message;
  await supabase.from('charity_outfit_bundle_items').delete().eq('bundle_id', bundle.id);
  const items = bundle.components.map((row, index) => ({
    bundle_id: bundle.id,
    listing_id: row.listingId,
    slot: row.slot,
    sort_order: index,
  }));
  const inserted = await supabase.from('charity_outfit_bundle_items').insert(items);
  if (inserted.error) return schemaMissing(inserted.error) ? null : inserted.error.message;
  if (bundle.status === 'published') {
    const published = await supabase.rpc('charity_publish_outfit_bundle', { p_id: bundle.id });
    if (published.error && !schemaMissing(published.error)) return published.error.message;
  }
  return null;
}
