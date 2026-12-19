import { practiceListings } from '../charity/marketplace.ts';
import { loadPublicRail, EMPTY_RAIL_FILTERS, railTitle, type PublicRailItem } from '../charity/publicRail.ts';
import { colourFromText, slotForCategory } from './slots.ts';
import { practiceOutfitStock, publishedPracticeBundles } from './store.ts';
import type { OutfitPiece } from './types.ts';
import { supabase } from '../supabaseClient.ts';

function fromRail(item: PublicRailItem): OutfitPiece {
  return {
    id: item.id,
    source: 'rail',
    slot: slotForCategory(item.category),
    title: railTitle(item),
    category: item.category,
    brand: item.brand,
    style: item.style,
    sizeLabel: item.sizeLabel,
    colour: colourFromText(item.style, item.brand, item.category),
    priceGbp: item.railPriceGbp,
    shopId: item.shopId,
    shopName: item.shopName,
    town: item.town,
    photoUrl: item.imageUrl,
    reserved: item.reserved,
    practice: item.practice,
  };
}

export async function loadOutfitStock(): Promise<{ items: OutfitPiece[]; source: 'shop' | 'practice' }> {
  const rail = await loadPublicRail(EMPTY_RAIL_FILTERS);
  const listings = practiceListings('listed').map((row) => ({
    id: row.id,
    source: 'listing' as const,
    slot: slotForCategory(row.category),
    title: row.title,
    category: row.category,
    brand: row.brand,
    style: '',
    sizeLabel: row.sizeLabel,
    colour: colourFromText(row.title, row.brand),
    priceGbp: row.priceGbp,
    shopId: 'practice-shop',
    shopName: row.shopName,
    town: row.town,
    photoUrl: null,
    reserved: row.status !== 'listed',
    practice: true,
  }));

  let bundles: OutfitPiece[] = publishedPracticeBundles().map((bundle) => ({
    id: bundle.id,
    source: 'bundle' as const,
    slot: null,
    title: bundle.title,
    category: 'bundle',
    brand: '',
    style: bundle.components.map((row) => row.title).join(' '),
    sizeLabel: '',
    colour: null,
    priceGbp: bundle.bundlePriceGbp,
    shopId: bundle.shopId,
    shopName: bundle.shopName,
    town: bundle.town,
    photoUrl: bundle.coverPhotoUrls[0] ?? null,
    reserved: false,
    practice: true,
  }));

  try {
    const { data, error } = await supabase.rpc('charity_browse_outfit_bundles');
    if (!error && Array.isArray(data) && data.length > 0) {
      bundles = (data as Array<{
        id: string;
        title: string;
        bundle_price_gbp: number;
        cover_photo_urls: string[] | null;
        shop_name: string;
        town: string | null;
      }>).map((row) => ({
        id: row.id,
        source: 'bundle' as const,
        slot: null,
        title: row.title,
        category: 'bundle',
        brand: '',
        style: '',
        sizeLabel: '',
        colour: null,
        priceGbp: Number(row.bundle_price_gbp),
        shopId: '',
        shopName: row.shop_name,
        town: row.town ?? '',
        photoUrl: row.cover_photo_urls?.[0] ?? null,
        reserved: false,
        practice: false,
      }));
    }
  } catch {
    // Practice bundles stay in place when the migration is not applied.
  }

  const live = [...rail.items.map(fromRail), ...listings, ...bundles].filter((item) => item.slot || item.source === 'bundle');
  if (rail.source === 'shop' && rail.items.length > 0) {
    return { items: live, source: 'shop' };
  }
  const practice = [...practiceOutfitStock(), ...listings, ...bundles];
  return { items: practice, source: 'practice' };
}
