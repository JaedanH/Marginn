import { Link } from 'react-router-dom';
import Header from '../../components/feature/Header';
import Footer from '../../components/feature/Footer';
import { RESELLER_PRO_NOT_BILLABLE, RESELLER_PRO_PERIOD, RESELLER_PRO_PRICE_LABEL } from '../../charity/resellerPlan';

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <Header />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-16">
        <h1 className="text-4xl font-bold">Free for the shop</h1>
        <p className="text-gray-600 mt-3">
          Scan, rail price, tickets, and the public rail do not cost the charity. Reseller Pro is {RESELLER_PRO_PRICE_LABEL} a month. {RESELLER_PRO_NOT_BILLABLE} This page does not open Stripe. Shop Plus has no price.
        </p>
        <div className="mt-8 space-y-4">
          <Card title="Shop" price="£0" text="Unlimited pricing for staff and volunteers. Publishing a rail price to /browse is included." />
          <Card title="Reseller Pro" price={`${RESELLER_PRO_PRICE_LABEL}${RESELLER_PRO_PERIOD}`} text={`Instant alerts, reserve and collect, and more saved searches. ${RESELLER_PRO_NOT_BILLABLE}`} />
          <Card title="Shop Plus" price="Price not set" text="Intended for chains that want a multi-shop dashboard, till CSV, and Insights. Not billed." />
        </div>
        <p className="text-sm text-gray-500 mt-6">
          A deposit on a reservation, when it exists, is a separate Stripe test-mode PaymentIntent. Live keys are refused. Charities taking the money themselves would need Stripe Connect, which is not built.
        </p>
        <Link to="/browse" className="inline-block mt-6 text-sm font-semibold text-[#1a3d2b]">Browse the rail</Link>
      </main>
      <Footer />
    </div>
  );
}

function Card({ title, price, text }: { title: string; price: string; text: string }) {
  return (
    <article className="rounded-card border border-brand-100 bg-white p-5 shadow-card">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-2xl font-bold mt-1">{price}</p>
      <p className="text-sm text-gray-600 mt-2">{text}</p>
    </article>
  );
}
