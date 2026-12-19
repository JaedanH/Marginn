import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import Header from '../../components/feature/Header';
import { PhotoFrame } from '../../components/ui/market';
import { formatGbp } from '../../charity/pricingGuide';
import { outfitTotal } from '../../outfits/pricing';
import { OUTFIT_SLOTS, SLOT_LABEL } from '../../outfits/slots';
import { outfitByShareToken } from '../../outfits/store';

export default function OutfitSharePage() {
  const { token } = useParams();
  const outfit = useMemo(() => (token ? outfitByShareToken(token) : null), [token]);

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper">
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Link to="/browse/outfits" className="text-sm font-semibold text-brand-700">Outfit builder</Link>
        {!outfit ? (
          <p className="mt-6 rounded-[24px] border border-dashed border-brand-200 bg-white p-6 text-sm text-stone-700">
            This shared outfit is not on this browser. Ask the sender to open the link on the device that saved it, or sign in after the outfit migration is applied.
          </p>
        ) : (
          <>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-brand-700">{outfit.title}</h1>
            <p className="mt-2 text-sm text-stone-600">Shared outfit. Reserve from the builder if the pieces are still on the rail.</p>
            <ul className="mt-6 grid grid-cols-2 gap-3">
              {OUTFIT_SLOTS.map((slot) => {
                const piece = outfit.slots[slot];
                if (!piece) return null;
                return (
                  <li key={slot} className="overflow-hidden rounded-[24px] bg-white shadow-card">
                    <div className="aspect-[3/4] bg-brand-50">
                      <PhotoFrame src={piece.photoUrl} alt="" />
                    </div>
                    <div className="p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{SLOT_LABEL[slot]}</p>
                      <p className="mt-1 text-sm font-semibold text-brand-700">{piece.title}</p>
                      <p className="text-sm text-stone-600">{formatGbp(piece.priceGbp)} · {piece.shopName}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-2xl font-bold text-brand-700">
              {formatGbp(outfitTotal(OUTFIT_SLOTS.map((slot) => outfit.slots[slot]?.priceGbp ?? 0)))}
            </p>
          </>
        )}
      </main>
    </div>
  );
}
