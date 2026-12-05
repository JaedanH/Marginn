import { Link } from 'react-router-dom';
import Header from '../../components/feature/Header';

export default function ResellerProPage() {
  return (
    <div className="min-h-screen bg-[#f6f4f0]">
      <Header />
      <main className="max-w-2xl mx-auto px-4 py-10">
        <p className="text-xs font-semibold uppercase tracking-widest text-amber-800">Placeholder — no payment</p>
        <h1 className="text-3xl font-bold mt-2">Reseller Pro</h1>
        <p className="text-gray-700 mt-3">
          Shops do not pay for scanning or the public rail. Reseller Pro is the intended paid tier for people who want instant alerts and reserve-and-collect. The price is not set. There is no Stripe price and this page does not charge a card.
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
