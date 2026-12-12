import { Camera, Store, Tag } from 'lucide-react';

const steps = [
  {
    icon: Camera,
    title: 'Price the rail',
    description: 'Photograph the donation, confirm the label, and print a ticket aimed at selling in about two weeks.',
  },
  {
    icon: Tag,
    title: 'Send the best online',
    description: 'Items at the shop’s threshold, or with a confirmed premium brand, get a Send online suggestion. The shop edits the draft and lists it.',
  },
  {
    icon: Store,
    title: 'Resellers reserve the rest',
    description: 'Local people reserve a rail piece and collect it, or buy a listed piece and have it posted.',
  },
];

export default function HowItWorksSection() {
  return (
    <section id="how" className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 className="text-center text-3xl font-bold tracking-tight">How it works</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-stone-600">
          Three steps. The volunteer stays on the shop floor. Buyers already looking on eBay, and people who live nearby, meet the stock there.
        </p>
        <ol className="mt-10 grid gap-4 md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="rounded-card border border-brand-100 bg-paper p-6 shadow-card">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white">
                <step.icon className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Step {index + 1}</p>
              <h3 className="mt-1 text-lg font-semibold">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
