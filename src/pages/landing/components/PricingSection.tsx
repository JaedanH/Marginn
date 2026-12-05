import { Link } from 'react-router-dom';

export default function PricingSection() {
  return (
    <section id="pricing" className="py-20 bg-white">
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        <h2 className="text-3xl font-bold text-center">A flat fee per shop, not per item</h2>
        <p className="text-center text-gray-600 mt-3">Unlimited pricing. The free pilot covers one shop. No charge per scan or listing.</p>
        <div className="grid md:grid-cols-2 gap-6 mt-10">
          <article className="border border-gray-200 rounded-2xl p-8">
            <h3 className="text-xl font-bold">Free pilot</h3>
            <p className="text-4xl font-bold mt-3">£0</p>
            <p className="text-sm text-gray-500">One shop</p>
            <ul className="mt-6 space-y-2 text-sm text-gray-700">
              <li>Unlimited pricing on the floor</li>
              <li>Rail price, online estimate, send-online flag</li>
              <li>Printable tickets, Gift Aid flag, CSV for the till</li>
              <li>Staff and volunteer logins</li>
            </ul>
            <Link to="/signup" className="inline-block mt-6 bg-[#1a3d2b] text-white px-4 py-2 rounded-md text-sm font-semibold">
              Start the pilot
            </Link>
          </article>
          <article className="border-2 border-[#1a3d2b] rounded-2xl p-8">
            <h3 className="text-xl font-bold">Each shop</h3>
            <p className="text-4xl font-bold mt-3">£29</p>
            <p className="text-sm text-gray-500">per shop / month</p>
            <ul className="mt-6 space-y-2 text-sm text-gray-700">
              <li>Same unlimited pricing</li>
              <li>Add a shop for each £29 seat</li>
              <li>History stays with the shop, not one volunteer’s phone</li>
              <li>Cancel from billing when you are ready</li>
            </ul>
            <Link to="/pricing" className="inline-block mt-6 border border-[#1a3d2b] text-[#1a3d2b] px-4 py-2 rounded-md text-sm font-semibold">
              See checkout
            </Link>
          </article>
        </div>
      </div>
    </section>
  );
}
