import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Header from '../../components/feature/Header';
import { Badge, PhotoFrame, PriceChip } from '../../components/ui/market';
import { buyPracticeListing, practiceListing, reservePracticeListing } from '../../charity/marketplace';
import { withdrawEbayOffer } from '../../charity/ebaySell';
import { startMarketplaceTestCheckout } from '../../charity/stripeMarketplace';
import { formatGbp } from '../../charity/pricingGuide';
import { loadPractice } from '../../charity/practiceStore';

export default function MarketplaceListingPage() {
  const { listingId } = useParams();
  const [listing, setListing] = useState(listingId ? practiceListing(listingId) : null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shop = loadPractice().shops[0];
  const rate = shop?.commissionRate ?? 0.06;
  const postage = listing?.postageGbp ?? shop?.postageGbp ?? 3.95;

  if (!listing) {
    return (
      <div className="min-h-screen bg-paper">
        <Header />
        <main className="mx-auto max-w-3xl px-4 py-8">
          <p className="rounded-card border border-dashed border-brand-200 bg-white p-6 text-sm text-stone-700">This listing is not on the practice marketplace.</p>
          <Link to="/browse?channel=online" className="mt-4 inline-block text-sm font-semibold text-brand-700">Back</Link>
        </main>
      </div>
    );
  }

  const fee = Math.round(listing.priceGbp * rate * 100) / 100;

  return (
    <div className="min-h-screen bg-paper pb-28">
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Link to="/browse?channel=online" className="text-sm font-semibold text-brand-700">Online listings</Link>
        <article className="mt-4 rounded-card bg-white pb-6 shadow-card">
          <div className="relative mx-auto w-[85vw] max-w-full pt-6">
            <div className="aspect-square overflow-hidden rounded-full bg-brand-50">
              <PhotoFrame alt={listing.title} />
            </div>
            <div className="absolute left-[8%] top-[14%] flex flex-col items-start gap-2">
              <Badge>High value</Badge>
              {listing.status === 'reserved' && <Badge>Reserve</Badge>}
            </div>
            <div className="absolute bottom-[14%] left-[8%]">
              <PriceChip kind="online">Online {formatGbp(listing.priceGbp)}</PriceChip>
            </div>
          </div>
          <div className="p-5 sm:p-6">
            <h1 className="text-2xl font-bold tracking-tight">{listing.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">{listing.description}</p>
            <p className="mt-3 text-sm text-stone-500">{listing.shopName}{listing.town ? ` · ${listing.town}` : ''} · {listing.condition} · {listing.sizeLabel || 'size not set'}</p>
            <p className="mt-3 text-sm text-stone-700">Status: {listing.status}. eBay: {listing.ebayStatus === 'not_connected' ? 'sandbox, shop not connected' : listing.ebayListingId}</p>
            {listing.collectionCode && <p className="mt-3 text-sm font-semibold text-brand-700">Collection code {listing.collectionCode}</p>}
            {note && <p className="mt-3 rounded-2xl bg-brand-50 p-3 text-sm text-brand-700">{note}</p>}
            <p className="mt-4 text-xs leading-relaxed text-stone-600">
              Commission is a placeholder ({Math.round(rate * 100)}%, allowed 5–8%, about £{fee.toFixed(2)}). Stripe Checkout for this purchase accepts sk_test_ keys only and is not opened here. Connect onboarding is not live. Postage £{postage.toFixed(2)}.
            </p>
          </div>
        </article>
      </main>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-brand-100 bg-white/95 shadow-bar backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">Online</p>
            <p className="text-xl font-bold">{formatGbp(listing.priceGbp)}</p>
          </div>
          {listing.status === 'listed' ? (
            <>
              <button
                type="button"
                disabled={busy}
                className="btn-secondary min-h-11 px-4"
                onClick={() => {
                  setBusy(true);
                  void (async () => {
                    const next = reservePracticeListing(listing.id);
                    const ebay = await withdrawEbayOffer(next.ebayListingId);
                    setListing({ ...next });
                    setNote(`Reserved. Collection code ${next.collectionCode}. No deposit card was charged. ${ebay}`);
                    setBusy(false);
                  })();
                }}
              >
                Reserve
              </button>
              <button
                type="button"
                disabled={busy}
                className="btn-primary min-h-11"
                onClick={() => {
                  setBusy(true);
                  void (async () => {
                    const checkout = await startMarketplaceTestCheckout({
                      priceGbp: listing.priceGbp,
                      postageGbp: postage,
                      commissionRate: rate,
                    });
                    const next = buyPracticeListing(listing.id);
                    const ebay = await withdrawEbayOffer(next.ebayListingId);
                    setListing({ ...next });
                    const feeText = checkout.applicationFeePence != null
                      ? `Application fee ${checkout.applicationFeePence} pence is not live.`
                      : `A ${Math.round(rate * 100)}% application fee (£${fee.toFixed(2)}) is not collected.`;
                    setNote(`Buy and post recorded. Postage £${postage.toFixed(2)}. ${feeText} ${checkout.note} ${ebay}`);
                    setBusy(false);
                    if (checkout.url) window.open(checkout.url, '_blank', 'noopener,noreferrer');
                  })();
                }}
              >
                Buy and post
              </button>
            </>
          ) : (
            <p className="text-sm font-semibold text-brand-700">{listing.status === 'reserved' ? 'Reserved' : 'Sold'}</p>
          )}
        </div>
      </div>
    </div>
  );
}
