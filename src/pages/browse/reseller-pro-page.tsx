import { Link } from 'react-router-dom';
import Header from '../../components/feature/Header';
import { RESELLER_PRO_NOT_BILLABLE, RESELLER_PRO_PRICE_LABEL } from '../../charity/resellerPlan';

export default function ResellerProPage() {
  return (
    <div className="min-h-screen bg-[#f6f4f0]">
      <Header />
      <main className="max-w-2xl mx-auto px-4 py-10">
        <p className="text-xs font-semibold uppercase tracking-widest text-amber-800">Not billed yet — Stripe test mode only</p>
        <h1 className="text-3xl font-bold mt-2">Reseller Pro</h1>
        <p className="text-4xl font-bold mt-3">{RESELLER_PRO_PRICE_LABEL}<span className="text-base font-medium text-gray-500">/month</span></p>
        <p className="text-gray-700 mt-3">
          Shops do not pay for scanning or the public rail. Reseller Pro is {RESELLER_PRO_PRICE_LABEL} a month for instant alerts and reserve-and-collect. {RESELLER_PRO_NOT_BILLABLE} This page does not open checkout.
        </p>
        <ul className="mt-6 bg-white border border-gray-200 rounded-xl p-5 text-sm text-gray-700 space-y-2">
          <li>Browse and a saved search — free.</li>
          <li>Instant alert when a match is published — intended for Pro. Not sent.</li>
          <li>Daily digest — intended for free accounts. Not sent.</li>
          <li>Reserve and collect — the hold flow works in practice mode with no deposit taken.</li>
        </ul>
        <Link to="/browse/saved" className="inline-block mt-6 text-sm font-semibold text-[#1a3d2b]">Saved searches</Link>
      </main>
    </div>
  );
}
