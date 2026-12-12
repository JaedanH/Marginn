import { Link } from 'react-router-dom';
import { RESELLER_PRO_PRICE_LABEL } from '../../../charity/resellerPlan';

export default function HeroSection() {
  return (
    <section className="bg-paper">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:py-20">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">For UK charity shops</p>
          <h1 className="mt-3 text-4xl font-bold leading-[1.1] tracking-tight text-stone-900 sm:text-5xl">
            Price the whole rail, send the best items online, let local resellers reserve the rest.
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-stone-600">
            Free for charity shops. Volunteers price a donation in one pass. High-value pieces can go on the Marginn marketplace, and everything else stays on the rail for someone nearby.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link to="/shop" className="btn-primary">Open the shop floor</Link>
            <Link to="/browse" className="btn-secondary">Browse what’s in</Link>
          </div>
          <p className="mt-4 text-sm text-stone-600">
            Shops are free. Reseller Pro is {RESELLER_PRO_PRICE_LABEL}/month and is not billed yet.
          </p>
        </div>
        <div className="rounded-card bg-brand-50 p-4 shadow-card sm:p-6">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">Example layout, not a live price</p>
          <div className="overflow-hidden rounded-card bg-white shadow-card">
            <div className="flex aspect-[4/3] items-end bg-gradient-to-br from-brand-100 to-brand-50 p-4">
              <span className="rounded-full bg-brand-600 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">High value</span>
            </div>
            <div className="p-5">
              <p className="text-sm text-stone-500">Coat · Good · Practice shop</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">Rail £10</span>
                <span className="rounded-full bg-brand-600 px-3 py-1 text-sm font-semibold text-white">Online £25</span>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-stone-600">
                The rail price is for the shop floor. The online figure is only a suggestion until the shop lists it.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
