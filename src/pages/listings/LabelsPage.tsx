import { useState } from 'react';
import { Link } from 'react-router-dom';
import CharityShell from '../charity/CharityShell';
import { labelModel } from '../../listings/labels';
import { listingShellNotice } from '../../listings/parityStore';
import { useListingWorkflow } from '../../listings/useListingWorkflow';

type Layout = 'thermal' | 'a4';

export default function LabelsPage() {
  const workflow = useListingWorkflow();
  const [selected, setSelected] = useState<string[]>([]);
  const [layout, setLayout] = useState<Layout>('thermal');
  const banner = listingShellNotice(workflow);
  const chosen = workflow.listings.filter((row) => selected.includes(row.id));
  const labels = (chosen.length > 0 ? chosen : workflow.listings.slice(0, 1)).map((row) => ({ id: row.id, model: labelModel(row) }));

  const toggle = (id: string) => {
    setSelected((current) => (current.includes(id) ? current.filter((row) => row !== id) : [...current, id]));
  };

  return (
    <CharityShell notice={banner}>
      <div className="mx-auto max-w-3xl space-y-4" data-testid="sku-labels">
        <Link to="/shop" className="text-sm font-semibold text-[#1a3d2b]">Shop</Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#2d5a40]">Stock</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#122b1e]">SKU labels</h1>
          </div>
          <button type="button" className="btn-primary print:hidden" onClick={() => window.print()}>Print</button>
        </div>
        <div className="flex gap-2 print:hidden">
          <button type="button" className={layout === 'thermal' ? 'btn-primary' : 'btn-secondary'} onClick={() => setLayout('thermal')}>57×32mm</button>
          <button type="button" className={layout === 'a4' ? 'btn-primary' : 'btn-secondary'} onClick={() => setLayout('a4')}>A4 sheet</button>
        </div>
        {workflow.ready && workflow.listings.length === 0 ? (
          <div className="rounded-[24px] border border-dashed border-[#a3cbb3] bg-white px-4 py-10 text-center text-sm text-stone-600">
            No listings to label yet. Price an item or add a draft, then come back to print SKU labels.
            <Link to="/shop" className="mt-3 block font-semibold text-[#1a3d2b]">Back to the shop</Link>
          </div>
        ) : (
        <>
        <ul className="grid grid-cols-1 gap-2 print:hidden sm:grid-cols-2">
          {workflow.listings.map((listing) => (
            <li key={listing.id}>
              <label className="flex items-center gap-3 rounded-2xl bg-white px-3 py-3 text-sm shadow-card">
                <input type="checkbox" className="h-5 w-5" checked={selected.includes(listing.id)} onChange={() => toggle(listing.id)} />
                <span className="min-w-0 truncate font-semibold text-[#122b1e]">{listing.title}</span>
              </label>
            </li>
          ))}
        </ul>
        <div id="sku-labels" className={layout === 'a4' ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-3' : 'space-y-3'}>
          {labels.map(({ id, model }) => (
            <article key={id} className={`sku-label bg-white text-[#122b1e] ${layout === 'thermal' ? 'sku-thermal' : 'sku-a4'}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="truncate text-sm font-bold">{model.title}</p>
                {model.giftAid && <span className="shrink-0 rounded-full bg-[#1a3d2b] px-2 py-0.5 text-[10px] font-semibold text-white">Gift Aid</span>}
              </div>
              <p className="text-sm font-semibold text-[#2d5a40]">{model.priceLabel} · {model.shopCode}</p>
              <p className="text-xs">{model.sku}</p>
              <div className="mt-1 flex items-end justify-between gap-2">
                <div className="min-w-0 flex-1" dangerouslySetInnerHTML={{ __html: model.barcodeSvg }} />
                <div className="w-14 shrink-0" dangerouslySetInnerHTML={{ __html: model.qrSvg }} />
              </div>
            </article>
          ))}
        </div>
        </>
        )}
      </div>
    </CharityShell>
  );
}
