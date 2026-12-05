import { Link } from 'react-router-dom';
import Header from '../../components/feature/Header';
import Footer from '../../components/feature/Footer';

export default function PricingPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Header />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-16">
        <h1 className="text-4xl font-bold">Free for the shop</h1>
        <p className="text-gray-600 mt-3">
          Scan, rail price, tickets, and the public rail do not cost the charity. The earlier £29 per shop price is not the offer. Reseller Pro and Shop Plus are placeholders. This page does not open Stripe.
        </p>
        <div className="mt-8 space-y-4">
          <Card title="Shop" price="£0" text="Unlimited pricing for staff and volunteers. Publishing a rail price to /browse is included." />
          <Card title="Reseller Pro" price="Price not set" text="Intended for instant alerts, reserve and collect, and more saved searches. No checkout and no charge." />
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
    <article className="border border-gray-200 rounded-xl p-5">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-2xl font-bold mt-1">{price}</p>
      <p className="text-sm text-gray-600 mt-2">{text}</p>
    </article>
  );
}
