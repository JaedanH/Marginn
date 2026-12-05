import { Link } from 'react-router-dom';

export default function PricingSection() {
  return (
    <section id="pricing" className="py-20 bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <h2 className="text-3xl font-bold text-center">Free for shops. Resellers pay.</h2>
        <p className="text-center text-gray-600 mt-3 max-w-2xl mx-auto">
          Scanning, rail prices, tickets, and publishing to the live rail are free for the charity. A reseller subscription is a placeholder and is not charged.
        </p>
        <div className="grid md:grid-cols-3 gap-6 mt-10">
          <article className="border-2 border-[#1a3d2b] rounded-2xl p-6">
            <h3 className="text-xl font-bold">Shop</h3>
            <p className="text-4xl font-bold mt-3">£0</p>
            <ul className="mt-4 space-y-2 text-sm text-gray-700">
              <li>Unlimited scans and rail prices</li>
              <li>Tickets, Gift Aid flag, public rail</li>
              <li>Staff and volunteer logins</li>
            </ul>
            <Link to="/signup" className="inline-block mt-6 bg-[#1a3d2b] text-white px-4 py-2 rounded-md text-sm font-semibold">Open a shop</Link>
          </article>
          <article className="border border-gray-200 rounded-2xl p-6">
            <p className="text-xs font-semibold uppercase text-amber-800">Placeholder — no charge</p>
            <h3 className="text-xl font-bold mt-1">Reseller Pro</h3>
            <p className="text-4xl font-bold mt-3">£—</p>
            <ul className="mt-4 space-y-2 text-sm text-gray-700">
              <li>Instant saved-search alerts</li>
              <li>Reserve and collect</li>
              <li>More saved searches</li>
            </ul>
            <Link to="/reseller-pro" className="inline-block mt-6 border border-[#1a3d2b] text-[#1a3d2b] px-4 py-2 rounded-md text-sm font-semibold">Read the placeholder</Link>
          </article>
          <article className="border border-gray-200 rounded-2xl p-6">
            <p className="text-xs font-semibold uppercase text-amber-800">Placeholder — no charge</p>
            <h3 className="text-xl font-bold mt-1">Shop Plus</h3>
            <p className="text-4xl font-bold mt-3">£—</p>
            <ul className="mt-4 space-y-2 text-sm text-gray-700">
              <li>Several shops on one dashboard</li>
              <li>Till CSV</li>
              <li>Marginn Insights</li>
            </ul>
            <Link to="/pricing" className="inline-block mt-6 text-sm font-semibold text-[#1a3d2b]">Details</Link>
          </article>
        </div>
      </div>
    </section>
  );
}
