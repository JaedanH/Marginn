import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ClipboardCheck, Plus } from 'lucide-react';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { feedCard, type MarketplaceId } from '../../listings/workflow';
import StatusBadge, { Thumb } from './StatusBadge';
import { bundleAttention } from '../../outfits/bundles';
import { loadBundles } from '../../outfits/store';

export default function ListingHomePanel() {
  const workflow = useListingWorkflow();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [brand, setBrand] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const firstFailure = workflow.attention.failures[0];
  const bundleFlags = bundleAttention(loadBundles());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await workflow.createDraft({ title, priceGbp: Number(price), brand });
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      setFormError(null);
      setTitle('');
      setPrice('');
      setBrand('');
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const retryFailure = async (listingId: string, marketplace: MarketplaceId, kind: 'export' | 'delist') => {
    const key = `${listingId}:${marketplace}`;
    setRetrying(key);
    try {
      const result = kind === 'delist'
        ? await workflow.retryDelist(listingId, marketplace)
        : await workflow.retryExport(listingId, marketplace);
      setRetryNote(result.ok ? (kind === 'delist' ? 'Delist updated.' : 'Export updated.') : result.error);
      setFormError(null);
    } finally {
      setRetrying(null);
    }
  };

  if (!workflow.ready) {
    return (
      <section id="listings" className="rounded-[24px] bg-white p-5 text-sm text-stone-500 shadow-card" aria-busy="true">
        Loading listings…
      </section>
    );
  }

  return (
    <section id="listings" className="scroll-mt-28 space-y-4" data-testid="listing-home">
      {workflow.notice && (
        <p className="rounded-[24px] border border-[#d0e5d8] bg-[#e8f2ec] px-4 py-3 text-sm text-[#122b1e]" role="status">
          {workflow.notice}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2" data-testid="needs-attention">
        <article className="flex flex-col rounded-[24px] bg-white p-4 shadow-card sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#2d5a40]">Needs your attention</p>
              <h2 className="mt-1 text-lg font-bold text-[#122b1e]">Drafts awaiting QC</h2>
            </div>
            <span className="rounded-full bg-[#1a3d2b] px-3 py-1 text-sm font-bold text-white">{workflow.attention.qcCount}</span>
          </div>
          {workflow.attention.qcPreviews.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">No drafts are waiting for approval.</p>
          ) : (
            <ul className="mt-4 flex gap-2">
              {workflow.attention.qcPreviews.map((preview) => (
                <li key={preview.id}>
                  <Link to={`/shop/qc/${preview.id}`} className="block h-14 w-14 overflow-hidden rounded-2xl" title={preview.title}>
                    <Thumb src={preview.photoUrl} alt="" className="h-full w-full" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link to="/shop/qc" className="btn-primary mt-4 w-full">
            <ClipboardCheck className="mr-2 h-4 w-4" aria-hidden="true" />
            Review
          </Link>
        </article>

        <article className="flex flex-col rounded-[24px] bg-white p-4 shadow-card sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#2d5a40]">Needs your attention</p>
              <h2 className="mt-1 text-lg font-bold text-[#122b1e]">Failed marketplace exports</h2>
            </div>
            <span className="rounded-full bg-[#122b1e] px-3 py-1 text-sm font-bold text-white">{workflow.attention.failureCount}</span>
          </div>
          {workflow.attention.failures.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">No exports need a retry.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {workflow.attention.failures.slice(0, 3).map((failure) => {
                const key = `${failure.listingId}-${failure.marketplace}`;
                return (
                  <li key={key} className="flex items-start justify-between gap-2 text-sm text-stone-700">
                    <span className="flex gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#1a3d2b]" aria-hidden="true" />
                      <span>
                        <span className="font-semibold text-[#122b1e]">{failure.title}</span>
                        {' · '}
                        {failure.marketplaceLabel}
                        {failure.kind === 'delist'
                          ? (failure.status === 'manual_reminder' ? ' · delist yourself' : ' · delist failed')
                          : failure.status === 'not_connected' ? ' · connection required' : ' · failed'}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="shrink-0 rounded-full bg-[#1a3d2b] px-3 py-1 text-xs font-semibold text-white disabled:opacity-40"
                      data-testid={`retry-${failure.listingId}-${failure.marketplace}`}
                      disabled={retrying !== null}
                      onClick={() => void retryFailure(failure.listingId, failure.marketplace, failure.kind)}
                    >
                      {retrying === `${failure.listingId}:${failure.marketplace}` ? 'Retrying…' : 'Retry'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {bundleFlags.length > 0 && (
            <ul className="mt-3 space-y-2" data-testid="bundle-attention">
              {bundleFlags.map((bundle) => (
                <li key={bundle.id} className="text-sm text-stone-700">
                  <Link to="/shop/outfits" className="font-semibold text-[#122b1e]">{bundle.title}</Link>
                  {' · '}
                  {bundle.attentionReason}
                </li>
              ))}
            </ul>
          )}
          {retryNote && <p className="mt-3 text-sm text-[#122b1e]" role="status">{retryNote}</p>}
          <Link
            to={firstFailure ? `/shop/listings/${firstFailure.listingId}#exports` : '/shop/qc'}
            className="btn-secondary mt-4 w-full"
          >
            Review
          </Link>
        </article>
      </div>

      <div data-testid="recent-listings">
        <h2 className="text-lg font-bold text-[#122b1e]">Recent listings</h2>
        {workflow.recent.length === 0 ? (
          <p className="mt-3 rounded-[24px] border border-dashed border-[#a3cbb3] bg-white px-4 py-8 text-center text-sm text-stone-600">
            No listings yet. Add a draft and it will show up here with its status.
          </p>
        ) : (
          <ul className="mt-3 flex gap-3 overflow-x-auto pb-2">
            {workflow.recent.map((listing) => {
              const card = feedCard(listing);
              return (
                <li key={card.id} className="w-40 shrink-0 snap-start">
                  <Link
                    to={listing.status === 'qc' ? `/shop/qc/${listing.id}` : `/shop/listings/${listing.id}`}
                    className="block overflow-hidden rounded-[24px] bg-white shadow-card"
                  >
                    <Thumb src={card.photoUrl} alt="" className="aspect-square w-full" />
                    <div className="space-y-1 p-3">
                      <p className="truncate text-sm font-semibold text-[#122b1e]">{card.title}</p>
                      <p className="text-sm font-semibold text-[#2d5a40]">{card.priceLabel}</p>
                      <StatusBadge status={card.status} />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="rounded-[24px] bg-white p-4 shadow-card">
        <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen((value) => !value)}>
          <span className="font-semibold text-[#122b1e]">New draft</span>
          <Plus className="h-5 w-5 text-[#1a3d2b]" aria-hidden="true" />
        </button>
        {open && (
          <form className="mt-4 space-y-3" onSubmit={(event) => void submit(event)}>
            <label className="block text-sm font-medium text-stone-700">
              Title
              <input className="field-input" value={title} onChange={(event) => setTitle(event.target.value)} required />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-stone-700">
                Price (£)
                <input className="field-input" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} required />
              </label>
              <label className="block text-sm font-medium text-stone-700">
                Brand
                <input className="field-input" value={brand} onChange={(event) => setBrand(event.target.value)} />
              </label>
            </div>
            {formError && <p className="text-sm text-[#122b1e]" role="alert">{formError}</p>}
            <button type="submit" className="btn-primary w-full" disabled={saving}>Add to QC</button>
          </form>
        )}
      </div>
    </section>
  );
}
