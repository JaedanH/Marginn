import { useEffect, useMemo, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { attachEbayResult, draftListing, listingClipboard, listPracticeItem } from '../../charity/marketplace';
import { publishToEbaySandbox } from '../../charity/ebaySell';
import { CATEGORY_LABELS, type ShopCategory, type ShopCondition } from '../../charity/pricingGuide';
import type { StudioBackdrop } from '../../charity/studioPhoto';
import StudioPhoto from './StudioPhoto';

export default function ListOnlinePanel(props: {
  brand: string;
  category: ShopCategory;
  condition: ShopCondition;
  sizeLabel: string;
  style: string;
  shopName: string;
  town: string;
  askingGbp: number;
  autoList?: boolean;
  creatorRole?: 'brand' | 'author';
  formatLabel?: string;
  priceNote?: string;
  studio?: {
    originalUrl: string;
    cleanedUrl: string | null;
    view: 'original' | 'clean';
    busy: boolean;
    note: string | null;
    error: string | null;
    backdrop: StudioBackdrop;
    onClean: (backdrop: StudioBackdrop) => void;
    onView: (view: 'original' | 'clean') => void;
  } | null;
}) {
  const draft = useMemo(() => draftListing({
    brand: props.brand,
    category: props.category,
    condition: props.condition,
    sizeLabel: props.sizeLabel,
    style: props.style,
    shopName: props.shopName,
    town: props.town,
    askingGbp: props.askingGbp,
    creatorRole: props.creatorRole,
    formatLabel: props.formatLabel,
    priceNote: props.priceNote,
  }), [
    props.brand,
    props.category,
    props.condition,
    props.sizeLabel,
    props.style,
    props.shopName,
    props.town,
    props.askingGbp,
    props.creatorRole,
    props.formatLabel,
    props.priceNote,
  ]);
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description);
  const [price, setPrice] = useState(String(draft.priceGbp));
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTitle(draft.title);
    setDescription(draft.description);
    setPrice(String(draft.priceGbp));
    setNote(null);
    setCopied(null);
    setFallbackText(null);
  }, [draft.title, draft.description, draft.priceGbp]);

  const copy = async () => {
    const text = listingClipboard({
      title,
      description,
      priceGbp: Number(price) || props.askingGbp,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied('Copied. Paste the title, description, and price into Vinted or Depop.');
      setFallbackText(null);
    } catch {
      setCopied('Clipboard was blocked. Select the text below and copy it.');
      setFallbackText(text);
    }
  };

  const download = () => {
    const href = props.studio?.cleanedUrl;
    if (!href) return;
    const link = document.createElement('a');
    link.href = href;
    link.download = 'marginn-studio-photo.png';
    link.click();
  };

  return (
    <form
      className="mt-2 space-y-3 rounded-card border border-brand-200 bg-white p-3 shadow-card"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        const listing = listPracticeItem({
          title,
          description,
          priceGbp: Number(price) || props.askingGbp,
          condition: props.condition,
          sizeLabel: props.sizeLabel,
          category: props.category,
          brand: props.brand,
        });
        void publishToEbaySandbox({
          title: listing.title,
          description: listing.description,
          priceGbp: listing.priceGbp,
        }).then((ebay) => {
          attachEbayResult(listing.id, ebay.published, ebay.listingId);
          setNote(`Listed on Marginn as “${listing.title}”. eBay: ${ebay.note}`);
          setBusy(false);
        });
      }}
    >
      <div>
        <p className="text-sm font-semibold">List on Marginn and eBay</p>
        <p className="mt-1 text-xs text-stone-500">
          {props.autoList
            ? 'Auto-list filled this draft from the scan. Check it, then publish with one tap. eBay stays in the sandbox until the shop connects.'
            : 'Draft from the scan. Edit it, then list. eBay publish uses the official Sell API in the sandbox and does nothing until the shop connects.'}
          {' '}Nothing is scraped from Vinted, Depop, or eBay.
        </p>
      </div>
      {props.autoList && (
        <p className="rounded-xl bg-brand-600 px-3 py-2 text-sm font-semibold text-white">
          Ready to publish. One tap lists it on Marginn and sends it to the eBay sandbox.
        </p>
      )}
      {props.studio?.originalUrl && (
        <StudioPhoto
          originalUrl={props.studio.originalUrl}
          cleanedUrl={props.studio.cleanedUrl}
          view={props.studio.view}
          busy={props.studio.busy}
          note={props.studio.note}
          error={props.studio.error}
          backdrop={props.studio.backdrop}
          onClean={props.studio.onClean}
          onView={props.studio.onView}
        />
      )}
      <label className="block text-sm font-medium">
        Title
        <input className="field-input" value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="block text-sm font-medium">
        Description
        <textarea className="field-input" rows={6} value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <label className="block text-sm font-medium">
        Suggested price £
        <input className="field-input" value={price} onChange={(event) => setPrice(event.target.value)} />
      </label>
      <p className="text-xs text-stone-500">
        {CATEGORY_LABELS[props.category]} · {props.condition} · {props.sizeLabel || 'size not set'} · {props.shopName}
        {props.studio?.cleanedUrl ? ' · Clean photo ready to download.' : ' · Clean the photo to download a studio shot.'}
      </p>
      <div className="grid grid-cols-1 gap-2">
        <button type="button" className="btn-secondary w-full" onClick={() => void copy()}>
          <Copy className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
          Copy for Vinted / Depop
        </button>
        <button type="button" className="btn-secondary w-full" disabled={!props.studio?.cleanedUrl} onClick={download}>
          <Download className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
          Download clean photo
        </button>
        <button type="submit" disabled={busy} className="btn-primary w-full disabled:opacity-50">
          {busy ? 'Listing…' : props.autoList ? 'Publish to Marginn and eBay' : 'List on Marginn and eBay'}
        </button>
      </div>
      {copied && <p className="text-sm text-brand-700">{copied}</p>}
      {fallbackText && (
        <textarea className="field-input" rows={6} readOnly value={fallbackText} aria-label="Listing text to copy" />
      )}
      {note && <p className="text-sm text-stone-700">{note}</p>}
    </form>
  );
}
