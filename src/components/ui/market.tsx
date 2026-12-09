import type { ReactNode } from 'react';
import { Shirt } from 'lucide-react';

export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full bg-brand-600 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
      {children}
    </span>
  );
}

export function PriceChip({
  kind,
  children,
}: {
  kind: 'rail' | 'online';
  children: ReactNode;
}) {
  const tone = kind === 'rail'
    ? 'bg-white text-brand-700'
    : 'bg-brand-600 text-white';
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold shadow-sm ${tone}`}>
      {children}
    </span>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="col-span-full rounded-card border border-dashed border-brand-200 bg-white px-6 py-14 text-center shadow-card">
      <p className="text-lg font-semibold text-brand-700">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-stone-600">{body}</p>
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="overflow-hidden rounded-card bg-white shadow-card" aria-hidden="true">
      <div className="aspect-[3/4] animate-pulse bg-brand-100" />
      <div className="space-y-2 p-4">
        <div className="h-4 w-3/4 animate-pulse rounded bg-brand-50" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-brand-50" />
      </div>
    </div>
  );
}

export function PhotoFrame({ src, alt }: { src?: string | null; alt: string }) {
  if (src) {
    return <img src={src} alt={alt} className="h-full w-full object-cover" />;
  }
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-brand-50 text-brand-600">
      <Shirt className="h-10 w-10" aria-hidden="true" />
      <span className="text-xs font-medium">No photo yet</span>
    </div>
  );
}
