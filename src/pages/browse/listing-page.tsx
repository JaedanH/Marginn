import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Header from '../../components/feature/Header';
import { buyPracticeListing, practiceListing, reservePracticeListing } from '../../charity/marketplace';
import { withdrawEbayOffer } from '../../charity/ebaySell';
import { startMarketplaceTestCheckout } from '../../charity/stripeMarketplace';
import { formatGbp } from '../../charity/pricingGuide';
import { loadPractice } from '../../charity/practiceStore';

export default function MarketplaceListingPage() {
  const { listingId } = useParams();
  const [listing, setListing] = useState(listingId ? practiceListing(listingId) : null);
  const [note, setNote] = useState<string | null>(null);
  const shop = loadPractice().shops[0];
  const rate = shop?.commissionRate ?? 0.06;
  const postage = listing?.postageGbp ?? shop?.postageGbp ?? 3.95;

  if (!listing) {
    return (
      <div className="min-h-screen bg-[#f6f4f0]">
        <Header />
        <main className="max-w-3xl mx-auto px-4 py-8">
          <p className="text-sm">This listing is not on the practice marketplace.</p>
          <Link to="/browse?channel=online" className="text-sm font-semibold text-[#1a3d2b]">Back</Link>
        </main>
      </div>
    );
  }

  const fee = Math.round(listing.priceGbp * rate * 100) / 100;

  return (
    <div className="min-h-screen bg-[#f6f4f0]">
      <Header />
      <main className="max-w-3xl mx-auto px-4 py-8">
        <Link to="/browse?channel=online" className="text-sm font-semibold text-[#1a3d2b]">Online listings</Link>
        <article className="mt-4 bg-white border border-gray-200 rounded-2xl p-6">
          <p className="text-xs uppercase tracking-widest text-[#1a3d2b]">High value · online</p>
          <h1 className="text-2xl font-bold mt-1">{listing.title}</h1>
          <p className="text-sm text-gray-600 mt-2">{listing.description}</p>
          <p className="text-4xl font-bold mt-4">{formatGbp(listing.priceGbp)}</p>
          <p className="text-sm text-gray-500">{listing.shopName}{listing.town ? ` · ${listing.town}` : ''} · {listing.condition} · {listing.sizeLabel || 'size not set'}</p>
          <p className="text-sm mt-3">Status: {listing.status}. eBay: {listing.ebayStatus === 'not_connected' ? 'sandbox, shop not connected' : listing.ebayListingId}</p>
          {listing.status === 'listed' && (
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className="border border-[#1a3d2b] text-[#1a3d2b] font-semibold px-4 py-2 rounded-md"
                onClick={() => {
                  void (async () => {
                    const next = reservePracticeListing(listing.id);
                    const ebay = await withdrawEbayOffer(next.ebayListingId);
                    setListing({ ...next });
                    setNote(`Reserved. Collection code ${next.collectionCode}. No deposit card was charged. ${ebay}`);
                  })();
                }}
              >
                Reserve and collect
              </button>
              <button
                type="button"
                className="bg-[#1a3d2b] text-white font-semibold px-4 py-2 rounded-md"
                onClick={() => {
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
                    if (checkout.url) {
                      window.open(checkout.url, '_blank', 'noopener,noreferrer');
                    }
                  })();
                }}
              >
                Buy and post
              </button>
            </div>
          )}
          {listing.collectionCode && <p className="mt-3 text-sm font-semibold">Collection code {listing.collectionCode}</p>}
          {note && <p className="mt-3 text-sm text-gray-700">{note}</p>}
          <p className="mt-4 text-xs text-gray-500">
            Commission is a placeholder ({Math.round(rate * 100)}%, allowed 5–8%). Stripe Checkout for this purchase accepts sk_test_ keys only and is not opened here. Connect onboarding is not live.
          </p>
        </article>
      </main>
    </div>
  );
}
