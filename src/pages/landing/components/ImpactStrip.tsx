import { useEffect, useState } from 'react';
import { loadPublicImpact } from '../../../charity/api';

const MODELLED_KG_PER_ITEM = 22;

export default function ImpactStrip() {
  const [items, setItems] = useState<number | null>(null);
  const [shops, setShops] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadPublicImpact()
      .then((impact) => {
        if (!impact) {
          setFailed(true);
          return;
        }
        setItems(impact.items_priced);
        setShops(impact.shops);
      })
      .catch(() => setFailed(true));
  }, []);

  const co2 = items == null ? null : items * MODELLED_KG_PER_ITEM;

  return (
    <section id="impact" className="bg-brand-700 py-14 text-white">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-200">Clothes kept in use</p>
        <h2 className="mt-2 text-2xl font-bold">Pricing that keeps donations on the rail, and out of landfill</h2>
        <div className="mt-8 grid grid-cols-1 gap-8 sm:grid-cols-3">
          <Stat label="Items priced" value={failed ? '—' : items == null ? '…' : items.toLocaleString('en-GB')} />
          <Stat label="Shops on Marginn" value={failed ? '—' : shops == null ? '…' : shops.toLocaleString('en-GB')} />
          <Stat
            label="Modelled kg CO₂"
            value={failed ? '—' : co2 == null ? '…' : co2.toLocaleString('en-GB')}
          />
        </div>
        <p className="mt-6 max-w-3xl text-xs text-brand-100">
          {failed
            ? 'Live totals appear after the charity shop migration is applied. Nothing on this strip is a placeholder figure.'
            : `Item and shop counts are live totals. CO₂ is modelled at ${MODELLED_KG_PER_ITEM} kg per priced item, the same factor the previous landing page used. It is an estimate, not a measurement. Takings are not published.`}
        </p>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-3xl font-bold">{value}</p>
      <p className="text-sm text-brand-100">{label}</p>
    </div>
  );
}
