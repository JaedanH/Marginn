import { Link } from 'react-router-dom';
import Header from '../../components/feature/Header';
import Footer from '../landing/components/Footer';

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-paper">
      <Header />

      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="rounded-3xl border-2 border-brand-600 bg-brand-50 p-5 text-brand-700">
          <p className="text-sm font-bold uppercase tracking-wide">Draft for legal review</p>
          <h1 className="mt-1 text-3xl font-bold text-brand-700">Marginn privacy note</h1>
          <p className="mt-2 text-sm">
            Draft dated 15 December 2026. This is not in force and it is not legal advice. A lawyer needs to review it before a real shop pilot. It describes the current charity-shop product, not the older reseller scan packs.
          </p>
        </div>

        <div className="mt-8 space-y-8 text-stone-800">
          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Who to contact</h2>
            <p className="mt-2 leading-relaxed">
              Marginn is operated by Jaedan Hughes. Privacy questions about this draft can go to <a href="mailto:marginnoffical@gmail.com" className="text-brand-600 underline">marginnoffical@gmail.com</a>. A formal controller statement, a retention schedule, and any registration details still need a lawyer.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Shop data</h2>
            <p className="mt-2 leading-relaxed">The shop tools are free. For a charity shop, the product is built to store:</p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>The organisation and shop name, town, address, postcode, and opening hours the shop enters</li>
              <li>Staff and volunteer emails, roles, and login identifiers</li>
              <li>Photos taken for pricing, the category, condition, size, brand text, and the price the shop saves</li>
              <li>Barcodes or ISBNs for books and other media</li>
              <li>Reserve settings the shop chooses: hold deposit percentage, grace window, and the cap on reserved items</li>
              <li>Reservation status, collection codes, and whether a volunteer marked an item pulled</li>
              <li>Sandbox postage details the shop types in. These are not live carrier labels</li>
            </ul>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Reseller data</h2>
            <p className="mt-2 leading-relaxed">
              Someone using the public rail or Reseller Pro has an account email and login. Reseller Pro is listed at £3.99 per month. In this draft build, Stripe is in test mode, so a card is not charged. If a live subscription is added later, the payment provider will process the card details. Marginn should not store the full card number.
            </p>
            <p className="mt-3 leading-relaxed">
              A reserve stores which account asked for the item, the collection code, the hold deposit figure, and the status. The deposit figure is a record only until a real payment flow exists. Deposit status stays “not charged”.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Donor data</h2>
            <p className="mt-2 leading-relaxed">
              A shop may type a donor reference and record whether that person asked for a message when the item sells. That message is optional and is turned on by the shop. It is not an HMRC Gift Aid submission, and this draft does not claim to calculate or file Gift Aid. If the shop does not record a donor, Marginn does not invent one.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">What the data is used for</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>To sign people in and show the right shop</li>
              <li>To price an item from a photo or barcode and keep a history for that shop</li>
              <li>To show a public rail listing the shop has switched on</li>
              <li>To run reserve-and-collect, including the till block after a grace window</li>
              <li>To send a donor message only where the shop recorded an opt-in</li>
            </ul>
            <p className="mt-3 leading-relaxed">
              Photos are sent to the identification service when a signed-in scan uses it. Marketplace prices for the shop floor come from the eBay Browse API, which is sent a text query, not the shop’s customer list.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">Other services</h2>
            <p className="mt-2 leading-relaxed">
              Accounts and the database are on Supabase. Image identification can use Anthropic. Price samples can use the eBay API. Reseller Pro checkout, when it is exercised, uses Stripe in test mode. This draft does not list a completed set of contracts with those providers. A lawyer should check the international transfers and the contracts before a pilot.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">People’s choices</h2>
            <p className="mt-2 leading-relaxed">
              People can ask what is held about them, ask for a correction, or ask for deletion, by emailing the address above. Shop staff should be able to hide or mark an item sold. This draft does not promise a response time or describe a finished rights process. UK data protection law gives people rights, and the wording of those rights should be checked before this page is published as policy.
            </p>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-card">
            <h2 className="text-xl font-bold text-brand-700">What this draft does not claim</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>It does not say the service is certified or that a deposit structure is lawful</li>
              <li>It does not say donor messages are Gift Aid records</li>
              <li>It does not say test-mode payments or sandbox labels move real money or goods</li>
              <li>It does not describe the retired Drop In, token, Scout, or Trader products</li>
            </ul>
          </section>

          <Link to="/" className="inline-block text-sm font-semibold text-brand-700">Back to home</Link>
        </div>
      </main>

      <Footer />
    </div>
  );
}
