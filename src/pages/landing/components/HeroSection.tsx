import { Link } from 'react-router-dom';

export default function HeroSection() {
  return (
    <section className="bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-24 grid lg:grid-cols-2 gap-12 items-center">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#1a3d2b]">For UK charity shops</p>
          <h1 className="mt-3 text-4xl sm:text-5xl font-bold text-black leading-tight">
            Price a donation in the time it takes to look at the label.
          </h1>
          <p className="mt-5 text-lg text-gray-600 leading-relaxed">
            Volunteers photograph an item, confirm what it is, and get a rail price aimed at selling within about two weeks.
            A separate online estimate flags pieces worth sending online. Shops that opt in also put the rail price on a public live rail, so bargain hunters can see what is in store today. That listing is the scan itself — volunteers do no extra work — and it never shows the online value.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/shop" className="bg-[#1a3d2b] text-white px-5 py-3 rounded-md font-semibold text-sm">
              Try the pricing floor
            </Link>
            <Link to="/signup" className="border border-[#1a3d2b] text-[#1a3d2b] px-5 py-3 rounded-md font-semibold text-sm">
              Start a free pilot
            </Link>
            <Link to="/browse" className="text-sm font-semibold text-[#1a3d2b] px-2 py-3">
              Browse the live rail
            </Link>
          </div>
          <p className="mt-4 text-sm text-gray-500">One shop. Unlimited pricing. No card for the pilot. No marketplace listing.</p>
        </div>
        <div className="bg-[#f6f4f0] rounded-3xl p-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-gray-500 mb-3">Example layout, not a live price</p>
          <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
            <p className="text-sm text-gray-500">Coat · Barbour · Good</p>
            <p className="text-xs uppercase tracking-widest text-[#1a3d2b] mt-4">Rail price · about 2 weeks</p>
            <p className="text-4xl font-bold">£15</p>
            <p className="text-sm text-gray-500">Range £12 – £20</p>
            <div className="mt-4 border-t border-gray-100 pt-4">
              <p className="text-xs uppercase tracking-widest text-gray-400">Estimated online price</p>
              <p className="text-xl font-semibold">Shown only when sold listings come back</p>
            </div>
            <p className="mt-4 inline-block bg-amber-100 text-amber-950 text-xs font-bold px-2 py-1 rounded">SEND ONLINE</p>
          </div>
        </div>
      </div>
    </section>
  );
}
