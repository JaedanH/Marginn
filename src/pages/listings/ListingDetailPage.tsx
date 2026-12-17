import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import CharityShell from '../charity/CharityShell';
import { assistedClipboard, assistedCsv, partnerApiLabel } from '../../listings/assisted';
import { checkProhibited, publishBlocked } from '../../listings/prohibited';
import { previewDrops, resolveFloor } from '../../listings/reprice';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { useStaffRole } from '../../listings/useStaffRole';
import {
  channelAccess,
  MARKETPLACES,
  MARKETPLACE_LABEL,
  SOURCE_OPTIONS,
  emptyTracking,
  qcRow,
  specificsFromStrategy,
  strategySummary,
  type InternalTracking,
  type MarketplaceId,
  type MarketplaceSpecifics,
} from '../../listings/workflow';
import StatusBadge, { Thumb } from './StatusBadge';

export default function ListingDetailPage({ fromQueue = false }: { fromQueue?: boolean }) {
  const { listingId = '' } = useParams();
  const navigate = useNavigate();
  const workflow = useListingWorkflow();
  const staff = useStaffRole();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [floor, setFloor] = useState('');
  const listing = workflow.listings.find((row) => row.id === listingId);
  const [strategyId, setStrategyId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [specifics, setSpecifics] = useState<MarketplaceSpecifics>({
    category: '', condition: '', size: '', brand: '', format: '', duration: '',
  });
  const [tracking, setTracking] = useState<InternalTracking>(emptyTracking());
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seenId, setSeenId] = useState('');

  useEffect(() => {
    if (!listing || seenId === listing.id) return;
    const fallback = workflow.strategies.find((row) => row.kind === 'bin_gtc')?.id ?? '';
    setSeenId(listing.id);
    setStrategyId(listing.strategyId ?? fallback);
    setTitle(listing.title);
    setDescription(listing.description);
    setPrice(String(listing.priceGbp));
    setSpecifics(listing.specifics);
    setTracking(listing.tracking);
    setFloor(listing.floorPriceGbp == null ? '' : String(listing.floorPriceGbp));
    setDismissed([]);
    setError(null);
    setNote(null);
  }, [listing, seenId, workflow.strategies]);

  useEffect(() => {
    if (window.location.hash !== '#exports') return;
    document.getElementById('exports')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [listingId, workflow.ready]);

  const selected = new Set(listing?.exports.map((row) => row.marketplace) ?? []);
  const strategy = workflow.strategies.find((row) => row.id === strategyId) ?? null;

  const saveDetails = async () => {
    if (!listing) return;
    setBusy(true);
    try {
      const result = await workflow.saveDetails(listing.id, {
        title,
        description,
        priceGbp: Number(price),
        specifics,
      });
      setError(result.ok ? null : result.error);
      setNote(result.ok ? 'Listing details saved.' : null);
    } finally {
      setBusy(false);
    }
  };

  const saveTracking = async (event: FormEvent) => {
    event.preventDefault();
    if (!listing) return;
    setBusy(true);
    try {
      const result = await workflow.saveTracking(listing.id, tracking);
      setError(result.ok ? null : result.error);
      setNote(result.ok ? 'Internal fields saved.' : null);
    } finally {
      setBusy(false);
    }
  };

  const toggleMarketplace = async (marketplace: MarketplaceId) => {
    if (!listing) return;
    const next = new Set(selected);
    if (next.has(marketplace)) next.delete(marketplace);
    else next.add(marketplace);
    setBusy(true);
    try {
      const result = await workflow.setMarketplaces(listing.id, [...next] as MarketplaceId[]);
      setError(result.ok ? null : result.error);
    } finally {
      setBusy(false);
    }
  };

  const safety = checkProhibited({
    title,
    description,
    category: specifics.category,
    brand: specifics.brand,
  });
  const safetyStop = publishBlocked(safety, dismissed);

  const retry = async (marketplace: MarketplaceId) => {
    if (!listing) return;
    if (safetyStop) {
      setError(safetyStop.reason);
      return;
    }
    setBusy(true);
    try {
      const result = await workflow.retryExport(listing.id, marketplace);
      setError(result.ok ? null : result.error);
      setNote(result.ok ? 'Export updated.' : null);
    } finally {
      setBusy(false);
    }
  };

  const onStrategy = async (nextId: string) => {
    setStrategyId(nextId);
    const chosen = workflow.strategies.find((row) => row.id === nextId);
    if (chosen) setSpecifics((current) => specificsFromStrategy(current, chosen));
    if (!listing || !nextId) return;
    setBusy(true);
    try {
      const result = await workflow.assignStrategy(listing.id, nextId);
      setError(result.ok ? null : result.error);
      setNote(result.ok ? 'Strategy saved on this listing.' : null);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!listing) return;
    if (safetyStop) {
      setError(safetyStop.reason);
      setNote(null);
      return;
    }
    setBusy(true);
    try {
      const result = await workflow.approve(listing.id, strategyId);
      if (!result.ok) {
        setError(result.error);
        setNote(null);
        return;
      }
      if (fromQueue) {
        navigate(result.nextId ? `/shop/qc/${result.nextId}` : '/shop/qc');
        return;
      }
      setNote('Approved. The listing is Active.');
      setError(null);
    } finally {
      setBusy(false);
    }
  };

  const sell = async () => {
    if (!listing) return;
    setBusy(true);
    try {
      const result = await workflow.markSold(listing.id);
      setError(result.ok ? null : result.error);
      setNote(result.ok ? 'Marked sold.' : null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <CharityShell notice={workflow.notice}>
      <div className={`mx-auto max-w-lg ${listing?.status === 'qc' ? 'pb-28' : ''}`} data-testid="listing-detail">
        <Link to={fromQueue ? '/shop/qc' : '/shop'} className="text-sm font-semibold text-[#1a3d2b]">
          {fromQueue ? 'QC queue' : 'Shop'}
        </Link>
        {!workflow.ready && <p className="mt-6 text-sm text-stone-500">Loading listing…</p>}
        {workflow.ready && !listing && (
          <p className="mt-6 rounded-[24px] bg-white p-6 text-sm text-stone-600 shadow-card">This listing is not on this shop.</p>
        )}
        {listing && (
          <div className="mt-4 space-y-4">
            <Thumb src={listing.photoUrls[0] ?? null} alt={listing.title} className="aspect-square w-full rounded-[24px] bg-[#e8f2ec]" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#122b1e]">{listing.title}</h1>
                <p className="mt-1 text-sm text-stone-600">
                  {qcRow(listing, Date.now()).creator} · {qcRow(listing, Date.now()).when}
                </p>
              </div>
              <StatusBadge status={listing.status} />
            </div>

            <section className="space-y-3 rounded-[24px] bg-white p-4 shadow-card">
              <h2 className="font-semibold text-[#122b1e]">Marketplace specifics</h2>
              <label className="block text-sm font-medium text-stone-700">
                Title
                <input className="field-input" value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <label className="block text-sm font-medium text-stone-700">
                Price (£)
                <input className="field-input" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} />
              </label>
              <label className="block text-sm font-medium text-stone-700">
                Description
                <textarea className="field-input min-h-24" value={description} onChange={(event) => setDescription(event.target.value)} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                {(['category', 'condition', 'size', 'brand'] as const).map((key) => (
                  <label key={key} className="block text-sm font-medium capitalize text-stone-700">
                    {key}
                    <input
                      className="field-input"
                      value={specifics[key]}
                      onChange={(event) => setSpecifics((current) => ({ ...current, [key]: event.target.value }))}
                    />
                  </label>
                ))}
              </div>
              <p className="text-sm text-stone-600">
                Format {specifics.format || (strategy?.kind === 'bin_gtc' ? 'Buy It Now' : '—')}
                {' · '}
                Duration {specifics.duration || (strategy?.kind === 'bin_gtc' ? 'GTC' : '—')}
              </p>
              <button type="button" className="btn-secondary w-full" disabled={busy} onClick={() => void saveDetails()}>
                Save listing details
              </button>
            </section>

            <section className="rounded-[24px] bg-white p-4 shadow-card" data-testid="strategy-picker">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold text-[#122b1e]">Selling strategy</h2>
                <Link to="/shop/strategies" className="text-sm font-semibold text-[#1a3d2b]">Manage</Link>
              </div>
              <label className="mt-3 block text-sm font-medium text-stone-700">
                Preset
                <select className="field-input" data-testid="strategy-select" value={strategyId} onChange={(event) => void onStrategy(event.target.value)}>
                  <option value="">Choose a strategy</option>
                  {workflow.strategies.map((row) => (
                    <option key={row.id} value={row.id}>{row.name}</option>
                  ))}
                </select>
              </label>
              {strategy && <p className="mt-2 text-sm text-stone-600">{strategySummary(strategy)}</p>}
              <p className="mt-2 text-xs text-stone-500">
                Choosing a preset saves it on this listing. A reprice plan drops the price on its cadence and stops at the floor. Relist runs on eBay, Shopify, and Etsy only when those official APIs are connected.
              </p>
              <label className="mt-3 block text-sm font-medium text-stone-700">
                Floor price (£)
                <input className="field-input" inputMode="decimal" value={floor} onChange={(event) => setFloor(event.target.value)} />
              </label>
              <button
                type="button"
                className="btn-secondary mt-3 w-full"
                disabled={busy || !staff.allowed('edit_price')}
                onClick={() => void workflow.saveFloor(listing.id, floor.trim() === '' ? null : Number(floor)).then((result) => {
                  setError(result.ok ? null : result.error);
                  setNote(result.ok ? `Floor saved. Drops stop at £${resolveFloor({ ...listing, floorPriceGbp: floor.trim() === '' ? null : Number(floor) }).toFixed(2)}.` : null);
                })}
              >
                Save floor
              </button>
              {listing.strategyId && (
                <ol className="mt-3 space-y-1 text-sm text-stone-700" data-testid="reprice-history">
                  {previewDrops(listing, workflow.strategies.find((row) => row.id === listing.strategyId) ?? null, Date.now()).map((row) => (
                    <li key={row.at}>{row.dueNow ? 'Due now' : new Date(row.at).toLocaleDateString('en-GB')} · {row.held ? 'holds' : 'drops to'} £{row.priceGbp.toFixed(2)}</li>
                  ))}
                  {(listing.priceEvents ?? []).map((event) => (
                    <li key={event.id}>{event.detail}</li>
                  ))}
                </ol>
              )}
            </section>

            {safety.findings.length > 0 && (
              <section className="space-y-3 rounded-[24px] bg-white p-4 shadow-card" data-testid="prohibited-check">
                <h2 className="font-semibold text-[#122b1e]">Before this can be published</h2>
                {safety.blocks.map((finding) => (
                  <p key={finding.code} className="rounded-2xl bg-[#f6f4f0] p-3 text-sm text-[#122b1e]" role="alert">
                    <span className="font-semibold">Blocked · {finding.title}. </span>{finding.reason}
                  </p>
                ))}
                {safety.warnings.map((finding) => (
                  <label key={finding.code} className="flex items-start gap-3 rounded-2xl border border-[#d0e5d8] p-3 text-sm text-[#122b1e]">
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5"
                      checked={dismissed.includes(finding.code)}
                      onChange={(event) => setDismissed((current) => (
                        event.target.checked ? [...current, finding.code] : current.filter((code) => code !== finding.code)
                      ))}
                    />
                    <span><span className="font-semibold">Warning · {finding.title}. </span>{finding.reason}</span>
                  </label>
                ))}
              </section>
            )}

            <form className="space-y-3 rounded-[24px] bg-white p-4 shadow-card" data-testid="tracking-fields" onSubmit={(event) => void saveTracking(event)}>
              <h2 className="font-semibold text-[#122b1e]">Internal tracking</h2>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm font-medium text-stone-700">
                  Cost (£)
                  <input
                    className="field-input"
                    inputMode="decimal"
                    value={tracking.costGbp ?? ''}
                    onChange={(event) => setTracking((current) => ({
                      ...current,
                      costGbp: event.target.value === '' ? null : Number(event.target.value),
                    }))}
                  />
                </label>
                <label className="block text-sm font-medium text-stone-700">
                Source
                <select
                  className="field-input"
                  value={(SOURCE_OPTIONS as readonly string[]).includes(tracking.source) ? tracking.source : (tracking.source ? 'Other' : '')}
                  onChange={(event) => setTracking((current) => ({
                    ...current,
                    source: event.target.value === 'Other' ? 'Other' : event.target.value,
                  }))}
                >
                  <option value="">Not set</option>
                  {SOURCE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            </div>
            {(tracking.source === 'Other' || (tracking.source !== '' && !(SOURCE_OPTIONS as readonly string[]).includes(tracking.source))) && (
              <label className="block text-sm font-medium text-stone-700">
                Source name
                <input className="field-input" value={tracking.source === 'Other' ? '' : tracking.source} onChange={(event) => setTracking((current) => ({ ...current, source: event.target.value }))} />
              </label>
            )}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Shelf / bin" value={tracking.shelfLocation} onChange={(value) => setTracking((current) => ({ ...current, shelfLocation: value }))} />
                <Field label="Batch" value={tracking.batch} onChange={(value) => setTracking((current) => ({ ...current, batch: value }))} />
                <Field label="SKU" value={tracking.sku} onChange={(value) => setTracking((current) => ({ ...current, sku: value }))} />
                <Field label="Shop code" value={tracking.shopCode} onChange={(value) => setTracking((current) => ({ ...current, shopCode: value }))} />
              </div>
              <label className="flex items-center gap-3 text-sm font-medium text-stone-800">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={tracking.giftAidEligible}
                  onChange={(event) => setTracking((current) => ({ ...current, giftAidEligible: event.target.checked }))}
                />
                Gift Aid eligible
              </label>
              {tracking.giftAidEligible && (
                <Field
                  label="Gift Aid reference"
                  value={tracking.giftAidReference}
                  onChange={(value) => setTracking((current) => ({ ...current, giftAidReference: value }))}
                />
              )}
              <p className="text-xs text-stone-500">Gift Aid here is the shop’s own flag and reference. It is not an HMRC submission.</p>
              <button type="submit" className="btn-secondary w-full" disabled={busy}>Save internal fields</button>
            </form>

            {listing.status === 'active' && (
              <button type="button" className="btn-secondary w-full" data-testid="mark-sold" disabled={busy || !staff.allowed('delist')} onClick={() => void sell()}>
                Mark sold
              </button>
            )}

            <section id="exports" className="rounded-[24px] bg-white p-4 shadow-card" data-testid="export-retry">
              <h2 className="font-semibold text-[#122b1e]">Marketplaces</h2>
              <p className="mt-1 text-sm text-stone-600">eBay, Shopify, and Etsy use official APIs. Vinted, Depop, TikTok Shop, and Facebook Marketplace stay on Assisted Export.</p>
              <ul className="mt-3 space-y-3">
                {MARKETPLACES.map((marketplace) => {
                  const row = listing.exports.find((item) => item.marketplace === marketplace);
                  return (
                    <li key={marketplace} className="rounded-2xl border border-[#d0e5d8] p-3">
                      <label className="flex items-center gap-3 text-sm font-semibold text-[#122b1e]">
                        <input
                          type="checkbox"
                          className="h-5 w-5"
                          checked={selected.has(marketplace)}
                          disabled={busy || row?.status === 'exported'}
                          onChange={() => void toggleMarketplace(marketplace)}
                        />
                        {MARKETPLACE_LABEL[marketplace]}
                      </label>
                      {row && (
                        <div className="mt-2 pl-8">
                          <p className="text-xs font-semibold uppercase tracking-wide text-[#2d5a40]">{row.status.replace('_', ' ')}</p>
                          {row.failureReason && <p className="mt-1 text-sm text-stone-700">{row.failureReason}</p>}
                          {row.externalId && <p className="mt-1 text-sm text-stone-600">Listing {row.externalId}</p>}
                          {row.status !== 'exported' && channelAccess(marketplace) === 'official' && (
                            <button type="button" className="btn-secondary mt-2" disabled={busy || !staff.allowed('export')} onClick={() => void retry(marketplace)}>
                              {row.status === 'pending' ? 'Export' : 'Retry'}
                            </button>
                          )}
                          {channelAccess(marketplace) === 'partner' && (
                            <div className="mt-2 space-y-2">
                              <p className="text-sm text-stone-600">{partnerApiLabel(marketplace)}</p>
                              <button
                                type="button"
                                className="btn-secondary w-full"
                                disabled={!staff.allowed('export')}
                                onClick={() => void navigator.clipboard.writeText(assistedClipboard(listing)).then(() => setNote('Copied for Assisted Export.')).catch(() => setNote(assistedClipboard(listing)))}
                              >
                                Copy listing
                              </button>
                              <button
                                type="button"
                                className="btn-secondary w-full"
                                disabled={!staff.allowed('export')}
                                onClick={() => {
                                  const blob = new Blob([assistedCsv(listing)], { type: 'text/csv' });
                                  const url = URL.createObjectURL(blob);
                                  const anchor = document.createElement('a');
                                  anchor.href = url;
                                  anchor.download = `${listing.tracking.sku || 'listing'}.csv`;
                                  anchor.click();
                                  URL.revokeObjectURL(url);
                                }}
                              >
                                Download CSV
                              </button>
                              {row.status !== 'exported' && (
                                <button type="button" className="btn-secondary w-full" disabled={busy || !staff.allowed('export')} onClick={() => void workflow.markManual(listing.id, marketplace).then((result) => setNote(result.ok ? 'Marked as listed by hand. Delist it there when it sells.' : result.error))}>
                                  Mark as listed by hand
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {error && <p className="rounded-[24px] bg-[#e8f2ec] px-4 py-3 text-sm text-[#122b1e]" role="alert">{error}</p>}
            {note && <p className="text-sm font-medium text-[#1a3d2b]" role="status">{note}</p>}
          </div>
        )}
      </div>
      {listing?.status === 'qc' && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#d0e5d8] bg-white/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto max-w-lg">
            <button type="button" className="btn-primary w-full" data-testid="approve-listing" disabled={busy || !strategyId || !staff.allowed('approve') || safetyStop != null} onClick={() => void approve()}>
              Approve
            </button>
            {!staff.allowed('approve') && <p className="mt-2 text-center text-sm text-stone-600">This practice role cannot approve.</p>}
          </div>
        </div>
      )}
    </CharityShell>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-sm font-medium text-stone-700">
      {label}
      <input className="field-input" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
