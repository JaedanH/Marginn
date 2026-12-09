import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Header from '../../components/feature/Header';
import { Badge, PhotoFrame, PriceChip } from '../../components/ui/market';
import {
  CONDITION_LABELS,
  formatGbp,
  type ShopCondition,
} from '../../charity/pricingGuide';
import { loadPublicRailItem, railTitle, scannedAgo, type PublicRailItem } from '../../charity/publicRail';
import { reservePracticeItem, type Hold } from '../../charity/reserve';

export default function BrowseItemPage() {
  const { itemId } = useParams();
  const [item, setItem] = useState<PublicRailItem | null | undefined>(undefined);
  const [hold, setHold] = useState<Hold | null>(null);
  const [reserveError, setReserveError] = useState<string | null>(null);

  useEffect(() => {
    if (!itemId) {
      setItem(null);
      return;
    }
    let cancelled = false;
    loadPublicRailItem(itemId).then((row) => {
      if (!cancelled) setItem(row);
    });
    return () => {
      cancelled = true;
    };
  }, [itemId]);

  const canReserve = Boolean(item && item.practice && !item.reserved && !hold);

  return (
    <div className="min-h-screen bg-paper pb-28">
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Link to="/browse" className="text-sm font-semibold text-brand-700">Back to the rail</Link>
        {item === undefined && (
          <div className="mt-6 overflow-hidden rounded-card bg-white shadow-card" aria-busy="true" aria-label="Loading item">
            <div className="aspect-[3/4] animate-pulse bg-brand-100 sm:aspect-[4/3]" />
            <div className="space-y-3 p-5">
              <div className="h-6 w-2/3 animate-pulse rounded bg-brand-50" />
              <div className="h-4 w-1/3 animate-pulse rounded bg-brand-50" />
            </div>
          </div>
        )}
        {item === null && (
          <p className="mt-6 rounded-card border border-dashed border-brand-200 bg-white p-6 text-sm text-stone-700 shadow-card">
            This item is not on the public rail. It may have sold, been hidden by the shop, passed the listing window, or the shop has not opted in.
          </p>
        )}
        {item && (
          <article className="mt-4 overflow-hidden rounded-card bg-white shadow-card">
            <div className="relative aspect-[3/4] bg-brand-50 sm:aspect-[4/3]">
              <PhotoFrame src={item.imageUrl} alt={railTitle(item)} />
              {item.reserved && <div className="absolute left-4 top-4"><Badge>Reserve</Badge></div>}
              <div className="absolute bottom-4 left-4"><PriceChip kind="rail">Rail {formatGbp(item.railPriceGbp)}</PriceChip></div>
            </div>
            <div className="p-5 sm:p-6">
              {item.practice && (
                <p className="mb-4 rounded-2xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-700">
                  Practice item on this browser. Not a live shop listing.
                </p>
              )}
              <h1 className="text-2xl font-bold tracking-tight">{railTitle(item)}</h1>
              <p className="mt-1 text-sm text-stone-500">
                {CONDITION_LABELS[item.condition as ShopCondition] ?? item.condition}
                {item.sizeLabel ? ` · Size ${item.sizeLabel}` : ' · Size not recorded'}
              </p>
              <p className="mt-4 text-sm text-stone-600">Shop rail price. Not an online resale value. {scannedAgo(item.createdAt)}</p>
              <div className="mt-6 border-t border-brand-100 pt-4">
                <h2 className="font-semibold">{item.shopName}</h2>
                <p className="mt-1 text-sm text-stone-700">{item.town || 'Town not set'}</p>
                <p className="text-sm text-stone-700">{item.address || 'Address not published'}</p>
                <p className="text-sm text-stone-700">{item.postcode}</p>
                <p className="mt-2 text-sm text-stone-700">{item.openingHours || 'Opening hours not published'}</p>
              </div>
              <p className="mt-6 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-700">
                In the shop only. It may already have sold by the time you arrive. The online value is not shown.
              </p>
              {item.reserved && !hold && (
                <p className="mt-4 text-sm font-semibold text-brand-700">Reserved. Not available to hold again until the shop releases it.</p>
              )}
              {reserveError && <p className="mt-2 text-sm text-red-700">{reserveError}</p>}
              {hold && (
                <div className="mt-4 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-700">
                  <p className="font-semibold">Reserved for {hold.reservedUntil.slice(0, 16).replace('T', ' ')} UTC</p>
                  <p className="mt-1">Collection code {hold.collectionCode}. Show this at the shop.</p>
                  <p className="mt-1">Deposit £{hold.depositGbp.toFixed(2)}. No card was charged. Stripe test mode is not configured in this browser.</p>
                  <p className="mt-1">On collection the deposit is meant to count towards the rail price. On a no-show the hold ends after the window. Whether the shop keeps a deposit is a shop setting, and no money has moved.</p>
                </div>
              )}
            </div>
          </article>
        )}
      </main>
      {item && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-brand-100 bg-white/95 shadow-bar backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">Rail price</p>
              <p className="text-xl font-bold">{formatGbp(item.railPriceGbp)}</p>
            </div>
            {canReserve ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  try {
                    setHold(reservePracticeItem(item.id));
                    setItem({ ...item, reserved: true });
                  } catch (err) {
                    setReserveError(err instanceof Error ? err.message : 'Could not reserve');
                  }
                }}
              >
                Reserve and collect
              </button>
            ) : (
              <p className="text-sm font-semibold text-brand-700">{item.reserved || hold ? 'Reserved' : 'In the shop'}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
