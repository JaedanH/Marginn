import { Link } from 'react-router-dom';
import Header from '../../components/feature/Header';
import Footer from '../landing/components/Footer';

export default function TermsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-paper">
      <Header />

      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="rounded-3xl border-2 border-brand-600 bg-brand-50 p-5 text-brand-700">
          <p className="text-sm font-bold uppercase tracking-wide">Draft for legal review</p>
          <h1 className="mt-1 text-3xl font-bold text-brand-700">Marginn terms of use</h1>
          <p className="mt-2 text-sm">
            Draft dated 15 December 2026. This is not in force and it is not legal advice. A lawyer needs to review it before a real shop pilot. It replaces the older reseller terms, including Drop In packs and non-refundable tokens, which do not describe the current product.
          </p>
        </div>

        <div className="mt-8 space-y-8 text-stone-800">
          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Who this draft is about</h2>
            <p className="mt-2 leading-relaxed">
              Marginn is a tool for UK charity shops and for people who buy from those shops to resell. It is operated by Jaedan Hughes. The public site is marginn.co.uk. Questions about this draft can go to marginnoffical@gmail.com.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Shop tools</h2>
            <p className="mt-2 leading-relaxed">
              Charity shop tools are free in this product. Staff can photograph clothing, scan media barcodes, see a rail price aimed at a sale in about two weeks, and see a separate online figure. The online figure for pre-owned clothing is an asking-to-sold estimate from eBay UK asking prices, labelled as such. It is not a promise of what an item will sell for. Staff choose the price they print.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Reseller Pro</h2>
            <p className="mt-2 leading-relaxed">
              Reseller Pro is listed at £3.99 per month. In this draft build, Stripe stays in test mode and starting checkout is not a live charge. There is no Drop In pack, scan token, Scout plan, or Trader plan in the current product. If a live subscription is switched on later, the price, the renewal date, and how to cancel need to be shown before anyone pays, and this draft will need to be replaced.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Reserve and collect</h2>
            <p className="mt-2 leading-relaxed">
              A shop can let someone reserve an item and collect it in the shop. Each shop sets three things itself. There is no preset.
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>Hold deposit percentage, including 0 for no deposit. The deposit is a hold for the grace window. It is not a part payment toward the price. The full rail price is due at collection.</li>
              <li>Grace window length, in hours, including 0 for no window.</li>
              <li>How many items may be reserved at once. Further online reserves are queued until a held item is collected, sold in the shop, or the window ends.</li>
            </ul>
            <p className="mt-3 leading-relaxed">
              If the buyer does not collect before the window ends, the status changes from “reserved — grace window” to “sold online — deposit retained”, and scanning that item at the till is meant to block an in-store sale. If a walk-in buys the item during the window, the hold deposit is meant to be refunded. A volunteer can mark that the item was pulled off the floor during the window.
            </p>
            <p className="mt-3 leading-relaxed">
              This draft does not take a card. Deposit status stays “not charged”, and any refund or retention label is a test-mode record only. A non-refundable deposit around 40–50% of the price may be hard to justify under UK consumer law, which is why a shop can set no deposit. What a shop is allowed to keep has to be checked by the shop and by a lawyer before any real money moves.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Marketplace listings</h2>
            <p className="mt-2 leading-relaxed">
              A shop can put priced items on a public rail. Visitors see the shop, the town, and the rail price. They do not see the online estimate. Postage labels in this build are sandbox labels, not live carrier labels. An eBay connection, where it is offered, is sandbox until the shop completes its own connection.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Prices are estimates</h2>
            <p className="mt-2 leading-relaxed">
              Brand reads can be wrong, especially when a label is unclear. A low-confidence brand is left out of the price search until a person confirms it. Items with no readable brand are priced from the item type and other visible attributes, not from placeholder text. Staff remain responsible for the price on the ticket and for any sale.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Accounts and acceptable use</h2>
            <p className="mt-2 leading-relaxed">
              Shop staff, volunteers, and resellers need their own login. Keep the login private. Do not use Marginn to break the law, to scrape the service, or to pretend a test-mode payment or a sandbox label is a real one.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Data</h2>
            <p className="mt-2 leading-relaxed">
              The draft privacy page describes shop, reseller, and donor information this product handles. Donor sale messages, where a shop turns them on, are not an HMRC Gift Aid submission.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Liability</h2>
            <p className="mt-2 leading-relaxed">
              This draft does not set a liability cap. A lawyer should write that clause before a pilot. Marginn should not be described as guaranteeing a sale price, a deposit outcome, or a legal result.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Law and contact</h2>
            <p className="mt-2 leading-relaxed">
              The operator intends these terms, once reviewed, to be read under the law of England and Wales. That choice is part of the draft, not a completed legal opinion.
            </p>
            <p className="mt-3 leading-relaxed">
              Jaedan Hughes<br />
              <a href="mailto:marginnoffical@gmail.com" className="text-brand-600 underline">marginnoffical@gmail.com</a><br />
              <a href="https://marginn.co.uk" className="text-brand-600 underline">marginn.co.uk</a>
            </p>
          </section>

          <Link to="/" className="inline-block text-sm font-semibold text-brand-700">Back to home</Link>
        </div>
      </main>

      <Footer />
    </div>
  );
}
