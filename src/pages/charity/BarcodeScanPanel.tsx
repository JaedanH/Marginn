import { useMemo, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import BarcodeCamera from './BarcodeCamera';
import ListOnlinePanel from './ListOnlinePanel';
import StudioPhoto from './StudioPhoto';
import { useStudioPhoto } from './useStudioPhoto';
import type { PriceTicket } from './PriceTickets';
import { SAMPLE_BARCODES, barcodeKindLabel, normaliseBarcode } from '../../charity/scan/barcode';
import { lookupMedia, type MediaRecord } from '../../charity/scan/mediaLookup';
import {
  quoteMedia,
  resaleSearchLinks,
  searchQueryFor,
  toMediaRailDraft,
  type MediaRailDraft,
} from '../../charity/scan/mediaPricing';
import { fetchEbayActiveMedian, type EbayActiveQuote } from '../../charity/scan/ebayBrowse';
import {
  CONDITION_LABELS,
  SHOP_CONDITIONS,
  formatGbp,
  formatGbpPence,
  giftAidClaimGbp,
  type ShopCondition,
} from '../../charity/pricingGuide';

interface LookupHit {
  record: MediaRecord;
  ebay: EbayActiveQuote;
}

export default function BarcodeScanPanel(props: {
  shopName: string;
  town: string;
  railRatio: number;
  thresholdGbp: number;
  saving: boolean;
  autoList: boolean;
  onSave: (draft: MediaRailDraft) => Promise<boolean>;
  onPrint: (ticket: PriceTicket) => void;
}) {
  const [manual, setManual] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hit, setHit] = useState<LookupHit | null>(null);
  const [condition, setCondition] = useState<ShopCondition>('good');
  const [giftAid, setGiftAid] = useState(false);
  const [donorOptIn, setDonorOptIn] = useState(false);
  const [donorReference, setDonorReference] = useState('');
  const lock = useRef(false);
  const lastCamera = useRef('');
  const photo = useStudioPhoto(hit?.record.coverUrl ?? null);

  const quote = useMemo(() => {
    if (!hit) return null;
    return quoteMedia({
      record: hit.record,
      condition,
      ebayActiveMedianGbp: hit.ebay.medianGbp,
      ebayLowGbp: hit.ebay.lowGbp,
      ebayHighGbp: hit.ebay.highGbp,
      ebayEstimatedSold: hit.ebay.estimatedSold,
      ebayCount: hit.ebay.count,
      railRatio: props.railRatio,
      sendOnlineThresholdGbp: props.thresholdGbp,
    });
  }, [hit, condition, props.railRatio, props.thresholdGbp]);

  const run = async (raw: string, source: 'camera' | 'manual') => {
    const key = normaliseBarcode(raw);
    if (!key) {
      setError('Enter an ISBN or barcode.');
      return;
    }
    if (source === 'camera' && (lock.current || key === lastCamera.current)) return;
    lock.current = true;
    setLoading(true);
    setError(null);
    try {
      const record = await lookupMedia(raw);
      const ebay = await fetchEbayActiveMedian(searchQueryFor(record));
      setHit({ record, ebay });
      setCondition('good');
      setManual(record.code);
      lastCamera.current = '';
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The catalogue lookup failed.';
      setError(message);
      if (source === 'camera') lastCamera.current = key;
    } finally {
      lock.current = false;
      setLoading(false);
    }
  };

  const links = hit ? resaleSearchLinks(searchQueryFor(hit.record)) : null;
  const claim = giftAid && quote ? giftAidClaimGbp(quote.railGbp) : null;

  const save = async () => {
    if (!hit || !quote) return;
    const ok = await props.onSave(toMediaRailDraft({
      record: hit.record,
      quote,
      condition,
      giftAid,
      donorReference,
      donorOptIn,
    }));
    if (ok) {
      setHit(null);
      setManual('');
      setGiftAid(false);
      setDonorOptIn(false);
      setDonorReference('');
      setError(null);
    }
  };

  return (
    <div className="mt-4">
      <p className="text-sm text-stone-600">
        Books, vinyl, CDs, DVDs and games. Point the camera at the barcode, or type it if the code is damaged.
      </p>

      {!hit && !loading && (
        <div className="mt-3">
          <BarcodeCamera onCode={(code) => void run(code, 'camera')} />
        </div>
      )}
      {loading && (
        <p className="mt-3 rounded-3xl bg-brand-50 px-4 py-6 text-sm text-brand-700" role="status">
          Checking the public catalogues…
        </p>
      )}

      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(manual, 'manual');
        }}
      >
        <label className="block text-sm font-medium" htmlFor="shop-barcode-entry">
          ISBN or barcode
          <input
            id="shop-barcode-entry"
            className="field-input"
            value={manual}
            autoComplete="off"
            spellCheck={false}
            placeholder="9780141036144 or 0141036141"
            onChange={(event) => setManual(event.target.value)}
          />
        </label>
        <button type="submit" className="btn-secondary mt-2 min-h-11 w-full rounded-full" disabled={loading}>
          Look up
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-amber-800">{error}</p>}

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Sample tests</p>
        <p className="mt-1 text-xs text-stone-500">
          One tap, no physical item. These are public catalogue examples, not live shop stock.
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2">
          {SAMPLE_BARCODES.map((sample) => (
            <button
              key={sample.code}
              type="button"
              disabled={loading}
              className="min-h-11 rounded-3xl border border-brand-100 bg-paper px-3 py-2 text-left disabled:opacity-50"
              onClick={() => void run(sample.code, 'manual')}
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-brand-600">Sample test</span>
              <span className="block text-sm font-semibold text-stone-900">{sample.title}</span>
              <span className="block text-xs text-stone-500">{sample.detail}</span>
              <span className="block font-mono text-xs text-stone-400">{sample.code}</span>
            </button>
          ))}
        </div>
      </div>

      {hit && quote && links && (
        <article className="mt-5 rounded-card border border-brand-100 bg-white p-4 shadow-card">
          <div className="flex gap-3">
            {hit.record.coverUrl ? (
              <img
                src={hit.record.coverUrl}
                alt=""
                className="h-36 w-24 shrink-0 rounded-3xl bg-paper object-cover"
                onError={(event) => {
                  event.currentTarget.style.display = 'none';
                }}
              />
            ) : (
              <div className="flex h-36 w-24 shrink-0 items-center justify-center rounded-3xl bg-brand-50 text-center text-[10px] font-semibold uppercase tracking-wide text-brand-700">
                No cover
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">{hit.record.formatLabel}</p>
              <h2 className="mt-1 text-xl font-bold leading-tight">{hit.record.title}</h2>
              <p className="mt-1 text-sm text-stone-700">
                {hit.record.creator || (hit.record.format === 'book' ? 'Author unknown' : 'Artist unknown')}
              </p>
              <p className="mt-1 text-xs text-stone-500">
                {barcodeKindLabel(hit.record.codeKind)} {hit.record.code}
                {hit.record.isbn13 && hit.record.isbn13 !== hit.record.code ? ` · ISBN-13 ${hit.record.isbn13}` : ''}
              </p>
              <p className="mt-1 text-xs text-stone-500">
                {[hit.record.publisher, hit.record.year].filter(Boolean).join(' · ') || 'Publisher not in the public catalogue'}
              </p>
            </div>
          </div>
          {hit.record.coverUrl && (
            <div className="mt-3">
              <StudioPhoto
                originalUrl={hit.record.coverUrl}
                cleanedUrl={photo.cleanedUrl}
                view={photo.view}
                busy={photo.busy}
                note={photo.note}
                error={photo.error}
                backdrop={photo.backdrop}
                onClean={(backdrop) => { void photo.clean(backdrop); }}
                onView={photo.setView}
              />
            </div>
          )}

          <label className="mt-4 block text-sm font-medium">
            Condition
            <select
              className="field-input"
              value={condition}
              onChange={(event) => setCondition(event.target.value as ShopCondition)}
            >
              {SHOP_CONDITIONS.map((key) => (
                <option key={key} value={key}>{CONDITION_LABELS[key]}</option>
              ))}
            </select>
          </label>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-3xl bg-brand-600 p-3 text-white shadow-card">
              <p className="text-xs uppercase tracking-widest text-white/70">Shop floor · about 14 days</p>
              <p className="mt-1 text-3xl font-bold">{formatGbp(quote.railGbp)}</p>
            </div>
            <div className="rounded-3xl border border-brand-100 bg-paper p-3">
              <p className="text-xs uppercase tracking-widest text-gray-500">
                {quote.estimate ? 'Estimated online resale' : hit.ebay.estimatedSold ? 'Estimated sold price' : 'eBay active asking price'}
              </p>
              <p className="mt-1 text-2xl font-bold">{formatGbp(quote.onlineValueGbp)}</p>
              {quote.askingLowGbp != null && quote.askingHighGbp != null && (
                <p className="mt-1 text-xs text-stone-500">
                  {hit.ebay.estimatedSold
                    ? `Middle half ${formatGbp(quote.askingLowGbp)}–${formatGbp(quote.askingHighGbp)}. About 15% below live eBay UK pre-owned asking prices. Not eBay sold history.`
                    : `Middle half ${formatGbp(quote.askingLowGbp)}–${formatGbp(quote.askingHighGbp)}. Asking prices, not an estimated sold price.`}
                </p>
              )}
              {quote.estimate && (
                <p className="mt-1 text-xs font-bold uppercase tracking-wide text-amber-800">Estimate · not a sold price</p>
              )}
            </div>
          </div>
          <p className="mt-2 text-xs text-stone-600">{quote.label}</p>
          {hit.ebay.note && <p className="mt-1 text-xs text-stone-500">{hit.ebay.note}</p>}

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a className="btn-secondary min-h-11 rounded-full px-3 text-center" href={links.ebaySoldUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
              Check on eBay UK Sold
            </a>
            <a className="btn-secondary min-h-11 rounded-full px-3 text-center" href={links.vintedUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
              Check on Vinted
            </a>
          </div>
          <p className="mt-1 text-xs text-stone-500">Opens a search. Marginn does not scrape these sites.</p>

          {quote.sendOnline && (
            <div className="mt-3 rounded-3xl border-2 border-brand-600 bg-brand-50 p-3">
              <p className="font-bold text-brand-700">High value · send online</p>
              <p className="mt-1 text-sm text-brand-700">
                {props.autoList
                  ? 'Auto-list built a draft below. Nothing is published until you tap publish.'
                  : 'The shop decides. Nothing is listed until you use the form below.'}
              </p>
              <ListOnlinePanel
                brand={hit.record.creator}
                category={hit.record.category}
                condition={condition}
                sizeLabel={hit.record.code}
                style={hit.record.title}
                shopName={props.shopName}
                town={props.town}
                askingGbp={quote.onlineValueGbp}
                autoList={props.autoList}
                creatorRole={hit.record.format === 'book' ? 'author' : 'brand'}
                formatLabel={hit.record.formatLabel}
                priceNote={quote.estimate
                  ? 'Suggested price is an estimate, not a sold price.'
                  : 'Suggested price uses eBay active asking prices, not sold prices.'}
                studio={hit.record.coverUrl ? {
                  originalUrl: hit.record.coverUrl,
                  cleanedUrl: photo.cleanedUrl,
                  view: photo.view,
                  busy: photo.busy,
                  note: photo.note,
                  error: photo.error,
                  backdrop: photo.backdrop,
                  onClean: (backdrop) => { void photo.clean(backdrop); },
                  onView: photo.setView,
                } : null}
              />
            </div>
          )}

          <div className="mt-4 rounded-3xl border border-stone-200 bg-stone-50 p-4">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={giftAid} onChange={(event) => setGiftAid(event.target.checked)} />
              <span>
                <span className="font-semibold">Gift Aid</span>
                <span className="block text-stone-600">Optional. 25p per £1. This does not change the rail price.</span>
              </span>
            </label>
            {giftAid && (
              <>
                <label className="mt-3 flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={donorOptIn} onChange={(event) => setDonorOptIn(event.target.checked)} />
                  <span>Donor opts in to one message if this sells.</span>
                </label>
                <label className="mt-3 block text-sm font-medium">
                  Donor reference
                  <input
                    className="field-input"
                    value={donorReference}
                    maxLength={80}
                    onChange={(event) => setDonorReference(event.target.value)}
                    placeholder="Envelope or donor number"
                  />
                </label>
                <p className="mt-2 text-sm text-stone-700">
                  {claim == null
                    ? 'Confirm a rail price to see the Gift Aid claim.'
                    : `If this donation is eligible, the claim is ${formatGbpPence(claim)}.`}
                </p>
              </>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => props.onPrint({
                id: 'barcode-current',
                category: hit.record.category,
                brand: hit.record.creator,
                style: hit.record.title,
                condition,
                price: quote.railGbp,
                sendOnline: quote.sendOnline,
                giftAid,
                donorReference: donorReference.trim(),
              })}
            >
              Print ticket
            </button>
            <button type="button" className="btn-primary" disabled={props.saving} onClick={() => void save()}>
              {props.saving ? 'Saving…' : 'Save to shop rail'}
            </button>
          </div>
          <button
            type="button"
            className="mt-3 min-h-11 text-sm font-semibold text-brand-700 underline"
            onClick={() => {
              setHit(null);
              setError(null);
              lastCamera.current = '';
            }}
          >
            Scan another barcode
          </button>
        </article>
      )}
    </div>
  );
}
