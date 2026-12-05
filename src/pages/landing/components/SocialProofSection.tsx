export default function SocialProofSection() {
  const points = [
    {
      title: 'Same price, whoever is on shift',
      text: 'A shared rail guide means Saturday volunteers and weekday staff are not guessing different numbers for the same coat.',
    },
    {
      title: 'Valuable pieces leave the rail',
      text: 'The send-online flag is separate from the ticket price, so a Barbour does not sit at a two-week rail price by mistake.',
    },
    {
      title: 'Gift Aid without a second system',
      text: 'Mark an eligible donation and keep a donor reference on the item. The 25p in the pound is a claim, not part of the price.',
    },
  ];

  return (
    <section className="py-16 bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <h2 className="text-2xl font-bold text-center">What changes on the shop floor</h2>
        <div className="grid md:grid-cols-3 gap-6 mt-8">
          {points.map((point) => (
            <article key={point.title} className="bg-white border border-gray-200 rounded-xl p-5">
              <h3 className="font-semibold">{point.title}</h3>
              <p className="text-sm text-gray-600 mt-2 leading-relaxed">{point.text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
