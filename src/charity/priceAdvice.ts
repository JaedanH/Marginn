import {
  ONLINE_SET_ASIDE_GBP,
  PRICE_GUIDE_LABEL,
  formatGbp,
  isPremiumBrand,
  shopBand,
  type ShopCategory,
  type ShopCondition,
} from './pricingGuide';

export type PriceSource = 'shop_band' | 'unavailable';
export type OnlineReason = 'live_value' | 'brand_check' | 'format_signal';
/** estimate = UK shop-floor seed for a barcode item. Not a sold listing. */
export type OnlineValueSource = 'live' | 'unavailable' | 'estimate';

export interface CharityPriceAdvice {
  suggestedPriceGbp: number | null;
  lowGbp: number | null;
  highGbp: number | null;
  priceSource: PriceSource;
  priceGuideLabel: string;
  sellOnline: boolean;
  onlineReason: OnlineReason | null;
  onlineValueGbp: number | null;
  onlineValueSource: OnlineValueSource;
  /** Shown under the online line. States when a figure is absent. */
  onlineNote: string;
}

export function adviseCharityPrice(input: {
  category: ShopCategory | '';
  condition: ShopCondition | '';
  brand: string;
  /** Pounds from scraped sold listings only. Null when the pipeline did not return live comps. */
  liveOnlineValueGbp: number | null;
}): CharityPriceAdvice {
  const live =
    input.liveOnlineValueGbp != null &&
    Number.isFinite(input.liveOnlineValueGbp) &&
    input.liveOnlineValueGbp > 0
      ? Math.round(input.liveOnlineValueGbp)
      : null;

  const premium = isPremiumBrand(input.brand);
  const sellForValue = live != null && live >= ONLINE_SET_ASIDE_GBP;
  const sellOnline = sellForValue || premium;
  const onlineReason: OnlineReason | null = sellForValue
    ? 'live_value'
    : premium
      ? 'brand_check'
      : null;

  let onlineNote: string;
  if (live != null && sellForValue) {
    onlineNote = `Estimated online price ${formatGbp(live)} from sold listings. This is not the rail price. Send it online rather than leaving it on the shop floor.`;
  } else if (live != null) {
    onlineNote = `Estimated online price ${formatGbp(live)} from sold listings, kept separate from the rail price. Under ${formatGbp(ONLINE_SET_ASIDE_GBP)}, so price it for the rail.`;
  } else if (premium) {
    onlineNote =
      'Send online: this brand is often worth more than a two-week rail price. No live sold price came back, so there is no online figure. Do not invent one.';
  } else {
    onlineNote = 'No estimated online price. Sold listings were not returned, so the online figure is left blank.';
  }

  if (!input.category || !input.condition) {
    return {
      suggestedPriceGbp: null,
      lowGbp: null,
      highGbp: null,
      priceSource: 'unavailable',
      priceGuideLabel: 'Choose a category and condition to see a shop price.',
      sellOnline,
      onlineReason,
      onlineValueGbp: live,
      onlineValueSource: live != null ? 'live' : 'unavailable',
      onlineNote,
    };
  }

  const band = shopBand(input.category, input.condition);
  return {
    suggestedPriceGbp: band.price,
    lowGbp: band.low,
    highGbp: band.high,
    priceSource: 'shop_band',
    priceGuideLabel: PRICE_GUIDE_LABEL,
    sellOnline,
    onlineReason,
    onlineValueGbp: live,
    onlineValueSource: live != null ? 'live' : 'unavailable',
    onlineNote,
  };
}
