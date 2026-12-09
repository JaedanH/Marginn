import { Link } from 'react-router-dom';
import { RESELLER_PRO_NOT_BILLABLE, RESELLER_PRO_PERIOD, RESELLER_PRO_PRICE_LABEL } from '../../../charity/resellerPlan';

export default function PricingSection() {
  return (
    <section id="pricing" className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 className="text-center text-3xl font-bold tracking-tight">Free for shops. Resellers pay.</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-stone-600">
          Scanning, rail prices, tickets, and the public rail are free for the charity. Reseller Pro is {RESELLER_PRO_PRICE_LABEL} a month and is not billed yet.
        </p>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <article className="rounded-card border-2 border-brand-600 bg-white p-6 shadow-card">
            <h3 className="text-xl font-bold">Shop</h3>
            <p className="mt-3 text-4xl font-bold">£0</p>
            <ul className="mt-4 space-y-2 text-sm text-stone-700">
              <li>Unlimited scans and rail prices</li>
              <li>Tickets, Gift Aid flag, public rail</li>
              <li>Staff and volunteer logins</li>
            </ul>
            <Link to="/signup" className="btn-primary mt-6">Open a shop</Link>
          </article>
          <article className="rounded-card border border-brand-100 bg-paper p-6 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Not billed yet — test mode only</p>
            <h3 className="mt-1 text-xl font-bold">Reseller Pro</h3>
            <p className="mt-3 text-4xl font-bold">{RESELLER_PRO_PRICE_LABEL}<span className="text-base font-medium text-stone-500">{RESELLER_PRO_PERIOD}</span></p>
            <p className="mt-1 text-xs text-stone-600">{RESELLER_PRO_NOT_BILLABLE}</p>
            <ul className="mt-4 space-y-2 text-sm text-stone-700">
              <li>Instant saved-search alerts</li>
              <li>Reserve and collect</li>
              <li>More saved searches</li>
            </ul>
            <Link to="/reseller-pro" className="btn-secondary mt-6">See Reseller Pro</Link>
          </article>
          <article className="rounded-card border border-brand-100 bg-white p-6 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Placeholder — no charge</p>
            <h3 className="mt-1 text-xl font-bold">Shop Plus</h3>
            <p className="mt-3 text-4xl font-bold">£—</p>
            <ul className="mt-4 space-y-2 text-sm text-stone-700">
              <li>Several shops on one dashboard</li>
              <li>Till CSV</li>
              <li>Marginn Insights</li>
            </ul>
            <Link to="/pricing" className="mt-6 inline-flex min-h-12 items-center text-sm font-semibold text-brand-700">Details</Link>
          </article>
        </div>
      </div>
    </section>
  );
}
