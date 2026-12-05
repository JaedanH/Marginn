import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Header from '../../components/feature/Header';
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

  return (
    <div className="min-h-screen bg-[#f6f4f0]">
      <Header />
      <main className="max-w-3xl mx-auto px-4 py-8">
        <Link to="/browse" className="text-sm font-semibold text-[#1a3d2b]">Back to the rail</Link>
        {item === undefined && <p className="mt-6 text-sm text-gray-500">Loading…</p>}
        {item === null && (
          <p className="mt-6 bg-white border border-gray-200 rounded-xl p-6 text-sm text-gray-700">
            This item is not on the public rail. It may have sold, been hidden by the shop, passed the listing window, or the shop has not opted in.
          </p>
        )}
        {item && (
          <article className="mt-4 bg-white border border-gray-200 rounded-2xl overflow-hidden">
            <div className="h-56 bg-gray-100 flex items-center justify-center text-gray-400">
              {item.imageUrl ? (
                <img src={item.imageUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                'No photo from the scan'
              )}
            </div>
            <div className="p-6">
              {item.practice && (
                <p className="mb-4 text-sm bg-amber-50 border border-amber-200 text-amber-950 rounded-lg px-3 py-2">
                  Practice item on this browser. Not a live shop listing.
                </p>
              )}
              <h1 className="text-2xl font-bold">{railTitle(item)}</h1>
              <p className="text-sm text-gray-500 mt-1">
                {CONDITION_LABELS[item.condition as ShopCondition] ?? item.condition}
                {item.sizeLabel ? ` · Size ${item.sizeLabel}` : ' · Size not recorded'}
              </p>
              <p className="text-4xl font-bold mt-4">{formatGbp(item.railPriceGbp)}</p>
              <p className="text-sm text-gray-500">Shop rail price. Not an online resale value.</p>
              <p className="text-sm text-gray-500 mt-1">{scannedAgo(item.createdAt)}</p>

              <div className="mt-6 border-t border-gray-100 pt-4">
                <h2 className="font-semibold">{item.shopName}</h2>
                <p className="text-sm text-gray-700 mt-1">{item.town || 'Town not set'}</p>
                <p className="text-sm text-gray-700">{item.address || 'Address not published'}</p>
                <p className="text-sm text-gray-700">{item.postcode}</p>
                <p className="text-sm text-gray-700 mt-2">{item.openingHours || 'Opening hours not published'}</p>
              </div>

              <p className="mt-6 text-sm bg-gray-50 border border-gray-200 rounded-lg px-4 py-3">
                In the shop only. It may already have sold by the time you arrive. The online value is not shown.
              </p>
              {item.reserved && !hold && (
                <p className="mt-4 text-sm font-semibold text-amber-800">Reserved. Not available to hold again until the shop releases it.</p>
              )}
              {item.practice && !item.reserved && !hold && (
                <button
                  type="button"
                  className="mt-4 bg-[#1a3d2b] text-white font-semibold px-4 py-3 rounded-md"
                  onClick={() => {
                    try {
                      setHold(reservePracticeItem(item.id));
                      setItem({ ...item, reserved: true });
                    } catch (err) {
                      setReserveError(err instanceof Error ? err.message : 'Could not reserve');
                    }
                  }}
                >
                  Reserve for collection
                </button>
              )}
              {reserveError && <p className="mt-2 text-sm text-red-700">{reserveError}</p>}
              {hold && (
                <div className="mt-4 border border-amber-300 bg-amber-50 rounded-xl p-4 text-sm">
                  <p className="font-semibold">Reserved for {hold.reservedUntil.slice(0, 16).replace('T', ' ')} UTC</p>
                  <p className="mt-1">Collection code {hold.collectionCode}. Show this at the shop.</p>
                  <p className="mt-1">Deposit £{hold.depositGbp.toFixed(2)}. No card was charged. Stripe test mode is not configured in this browser.</p>
                  <p className="mt-1 text-amber-900">On collection the deposit is meant to count towards the rail price. On a no-show the hold ends after the window. Whether the shop keeps a deposit is a shop setting, and no money has moved.</p>
                </div>
              )}
            </div>
          </article>
        )}
      </main>
    </div>
  );
}
