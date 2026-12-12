/**
 * Shop desk preferences kept in this browser.
 * The auto-list toggle and return address work before any database column exists.
 */

const STORAGE = 'marginn.shop.desk.v1';

export interface ShopDeskSettings {
  autoListHighValue: boolean;
  returnName: string;
  returnLine1: string;
  returnCity: string;
  returnPostcode: string;
}

const EMPTY: ShopDeskSettings = {
  autoListHighValue: false,
  returnName: '',
  returnLine1: '',
  returnCity: '',
  returnPostcode: '',
};

export function readShopDesk(shopId: string): ShopDeskSettings {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE) ?? '{}') as Record<string, Partial<ShopDeskSettings>>;
    return { ...EMPTY, ...all[shopId] };
  } catch {
    return { ...EMPTY };
  }
}

export function writeShopDesk(shopId: string, patch: Partial<ShopDeskSettings>): ShopDeskSettings {
  const next = { ...readShopDesk(shopId), ...patch };
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE) ?? '{}') as Record<string, ShopDeskSettings>;
    all[shopId] = next;
    localStorage.setItem(STORAGE, JSON.stringify(all));
  } catch {
    /* Private mode keeps the in-memory toggle for this visit. */
  }
  return next;
}
