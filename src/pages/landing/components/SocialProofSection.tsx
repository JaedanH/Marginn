const shopPoints = [
  {
    title: 'One price for the whole rail',
    text: 'Saturday volunteers and weekday staff use the same ticket, aimed at a sale in about two weeks.',
  },
  {
    title: 'The best pieces can go online',
    text: 'A high-value flag is a suggestion. The shop edits the listing and stays in control.',
  },
  {
    title: 'Free for the charity',
    text: 'Scanning, tickets, and the public rail do not cost the shop. Gift Aid stays a claim, not part of the price.',
  },
];

const resellerPoints = [
  {
    title: 'See the rail today',
    text: 'Browse ticket prices from shops that opted in. The online estimate is not on that page.',
  },
  {
    title: 'Reserve and collect',
    text: 'Hold a piece and pick it up with a collection code. No card is charged in this build.',
  },
  {
    title: 'Buy the high-value ones',
    text: 'Listed pieces can be posted. eBay cross-listing stays in the sandbox until the shop connects.',
  },
];

export default function SocialProofSection() {
  return (
    <section className="bg-paper py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 className="text-center text-3xl font-bold tracking-tight">Shops and resellers</h2>
        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          <BenefitGroup kicker="For charity shops" points={shopPoints} />
          <BenefitGroup kicker="For local resellers" points={resellerPoints} />
        </div>
      </div>
    </section>
  );
}

function BenefitGroup({ kicker, points }: { kicker: string; points: Array<{ title: string; text: string }> }) {
  return (
    <div className="rounded-card bg-white p-6 shadow-card">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">{kicker}</p>
      <ul className="mt-4 space-y-4">
        {points.map((point) => (
          <li key={point.title}>
            <h3 className="font-semibold">{point.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">{point.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
