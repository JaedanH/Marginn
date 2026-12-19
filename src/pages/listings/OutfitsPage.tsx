import { useMemo, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import CharityShell from '../charity/CharityShell';
import { PhotoFrame } from '../../components/ui/market';
import { formatGbp } from '../../charity/pricingGuide';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { useStaffRole } from '../../listings/useStaffRole';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import {
  assistedBundleClipboard,
  assistedBundleCsv,
  componentFromListing,
  createBundleDraft,
  onComponentSold,
  publishBundle,
  sellBundle,
} from '../../outfits/bundles';
import { bundlePricing } from '../../outfits/pricing';
import { publishRemoteBundle } from '../../outfits/remote';
import { OUTFIT_SLOTS, SLOT_LABEL, slotForCategory, type OutfitSlot } from '../../outfits/slots';
import { loadBundles, shopPracticeListings, upsertBundle } from '../../outfits/store';
import type { BundleComponent, OutfitBundle } from '../../outfits/types';

export default function OutfitsPage() {
  const workflow = useListingWorkflow();
  const staff = useStaffRole();
  const workspace = useCharityWorkspace();
  const [bundles, setBundles] = useState<OutfitBundle[]>(() => loadBundles());
  const [picks, setPicks] = useState<Partial<Record<OutfitSlot, BundleComponent>>>({});
  const [title, setTitle] = useState('Shop floor look');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const readOnly = !staff.allowed('edit_price');

  const listings = useMemo(() => {
    const live = workflow.listings
      .filter((row) => row.status === 'active')
      .map((row) => ({
        id: row.id,
        title: row.title,
        priceGbp: row.priceGbp,
        photoUrls: row.photoUrls,
        status: row.status,
        specifics: { category: row.specifics.category, size: row.specifics.size, brand: row.specifics.brand },
      }));
    const extras = (workspace.mode === 'remote' ? [] : shopPracticeListings())
      .filter((piece) => !live.some((row) => row.id === piece.id))
      .map((piece) => ({
        id: piece.id,
        title: piece.title,
        priceGbp: piece.priceGbp,
        photoUrls: piece.photoUrl ? [piece.photoUrl] : [],
        status: 'active',
        specifics: { category: piece.category, size: piece.sizeLabel, brand: piece.brand },
      }));
    return [...live, ...extras];
  }, [workflow.listings, workspace.mode]);

  const components = OUTFIT_SLOTS.map((slot) => picks[slot]).filter((row): row is BundleComponent => Boolean(row));
  const sum = components.reduce((total, row) => total + row.priceGbp, 0);
  const bundlePrice = price === '' ? sum : Number(price);
  let pricingNote = '';
  try {
    if (components.length >= 2) {
      const priced = bundlePricing(components.map((row) => row.priceGbp), bundlePrice || sum);
      pricingNote = `Sum of parts ${formatGbp(priced.sumOfPartsGbp)}. Bundle ${formatGbp(priced.bundlePriceGbp)}. Discount ${formatGbp(priced.discountGbp)} (${priced.discountPercent}%).`;
    }
  } catch (err) {
    pricingNote = err instanceof Error ? err.message : '';
  }

  const addListing = (listingId: string) => {
    const listing = listings.find((row) => row.id === listingId);
    if (!listing) return;
    try {
      const component = componentFromListing(listing);
      setPicks((current) => ({ ...current, [component.slot]: component }));
      setNote(null);
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not add that listing.');
    }
  };

  const saveDraft = async (publish: boolean) => {
    if (readOnly) {
      setNote('Trustee access is read only.');
      return;
    }
    try {
      const draft = createBundleDraft({
        id: crypto.randomUUID(),
        organisationId: workspace.organisation?.id ?? 'practice-org',
        shopId: workspace.activeShop?.id ?? 'practice-shop',
        shopName: workspace.activeShop?.name ?? 'Practice shop',
        town: workspace.activeShop?.town ?? 'Bristol',
        title,
        description: components.map((row) => row.title).join(', '),
        components,
        bundlePriceGbp: bundlePrice || sum,
        now: new Date().toISOString(),
      });
      const next = publish ? publishBundle(draft, listings, new Date().toISOString()) : draft;
      setBundles(upsertBundle(next));
      if (workspace.mode === 'remote') {
        const error = await publishRemoteBundle(next);
        if (error) setNote(error);
      }
      setNote(publish ? 'Bundle published on the Marginn marketplace.' : 'Bundle saved as a draft.');
      setPicks({});
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not save the bundle.');
    }
  };

  const sell = (bundle: OutfitBundle) => {
    try {
      const sold = sellBundle(bundle, new Date().toISOString());
      setBundles(upsertBundle(sold.bundle));
      setNote('Bundle sold. Every component is marked sold.');
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not sell the bundle.');
    }
  };

  const simulateComponentSold = (bundle: OutfitBundle) => {
    const listingId = bundle.components[0]?.listingId;
    if (!listingId) return;
    const result = onComponentSold(loadBundles(), listingId, new Date().toISOString());
    for (const row of result.bundles) upsertBundle(row);
    setBundles(loadBundles());
    setNote('A component sold separately. The bundle was unpublished and flagged.');
  };

  const copy = async (bundle: OutfitBundle) => {
    const text = assistedBundleClipboard(bundle);
    try {
      await navigator.clipboard.writeText(text);
      setNote('Assisted Export copied.');
    } catch {
      setNote(text);
    }
  };

  const csv = (bundle: OutfitBundle) => {
    const blob = new Blob([assistedBundleCsv(bundle)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${bundle.title.replace(/\s+/g, '-').toLowerCase()}-bundle.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <CharityShell notice={workflow.notice}>
      <div className="space-y-4 overflow-x-hidden" data-testid="shop-outfits">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#2d5a40]">Selling</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#122b1e]">Outfit bundles</h1>
          <p className="mt-2 text-sm text-stone-600">
            Combine this shop’s listings into a styled bundle. The cover is a collage of the item photos. External marketplaces use Assisted Export.
          </p>
        </div>

        <section className="rounded-[24px] bg-white p-4 shadow-card">
          <h2 className="font-semibold text-[#122b1e]">Build a bundle</h2>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {OUTFIT_SLOTS.map((slot) => {
              const piece = picks[slot];
              return (
                <div key={slot} className="overflow-hidden rounded-2xl bg-[#f6f4f0]">
                  <div className="aspect-square bg-[#e8f2ec]">
                    <PhotoFrame src={piece?.photoUrl} alt="" />
                  </div>
                  <p className="truncate px-2 py-2 text-xs font-semibold text-[#122b1e]">{piece?.title ?? SLOT_LABEL[slot]}</p>
                </div>
              );
            })}
          </div>
          <label className="mt-4 block text-sm font-medium text-stone-700">
            Add a listing
            <select className="field-input" defaultValue="" onChange={(event) => { addListing(event.target.value); event.target.value = ''; }}>
              <option value="">Choose a listing</option>
              {listings.map((listing) => (
                <option key={listing.id} value={listing.id}>
                  {listing.title} · {formatGbp(listing.priceGbp)} · {slotForCategory(listing.specifics.category) ?? 'other'}
                </option>
              ))}
            </select>
          </label>
          <label className="mt-3 block text-sm font-medium text-stone-700">
            Bundle title
            <input className="field-input" value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="mt-3 block text-sm font-medium text-stone-700">
            Bundle price (£)
            <input className="field-input" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder={sum ? String(sum) : ''} />
          </label>
          {pricingNote && <p className="mt-3 text-sm text-[#122b1e]" data-testid="bundle-pricing">{pricingNote}</p>}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <button type="button" className="btn-secondary" disabled={readOnly} onClick={() => void saveDraft(false)}>Save draft</button>
            <button type="button" className="btn-primary" data-testid="publish-bundle" disabled={readOnly} onClick={() => void saveDraft(true)}>Publish bundle</button>
          </div>
        </section>

        {note && <p className="rounded-[24px] bg-[#e8f2ec] px-4 py-3 text-sm text-[#122b1e]" role="status">{note}</p>}

        <section className="space-y-3">
          <h2 className="font-semibold text-[#122b1e]">This shop’s bundles</h2>
          {bundles.length === 0 && (
            <p className="rounded-[24px] border border-dashed border-[#a3cbb3] bg-white px-4 py-8 text-center text-sm text-stone-600">
              No bundles yet. Add two or more listings and publish.
            </p>
          )}
          {bundles.map((bundle) => (
            <article key={bundle.id} className="rounded-[24px] bg-white p-4 shadow-card" data-testid={`bundle-${bundle.id}`}>
              <div className={`grid gap-1 overflow-hidden rounded-2xl ${bundle.coverPhotoUrls.length <= 2 ? 'grid-cols-2' : 'grid-cols-4'}`}>
                {(bundle.coverPhotoUrls.length > 0 ? bundle.coverPhotoUrls : [null, null]).slice(0, 4).map((src, index) => (
                  <div key={`${bundle.id}-${index}`} className="aspect-square bg-[#e8f2ec]">
                    <PhotoFrame src={src} alt="" />
                  </div>
                ))}
              </div>
              <h3 className="mt-3 font-semibold text-[#122b1e]">{bundle.title}</h3>
              <p className="text-sm text-stone-600">
                {bundle.status} · bundle {formatGbp(bundle.bundlePriceGbp)} · parts {formatGbp(bundle.sumOfPartsGbp)}
              </p>
              {bundle.attentionReason && (
                <p className="mt-2 rounded-2xl bg-[#e8f2ec] px-3 py-2 text-sm text-[#122b1e]">{bundle.attentionReason}</p>
              )}
              <ul className="mt-2 text-sm text-stone-600">
                {bundle.components.map((row) => <li key={row.listingId}>{SLOT_LABEL[row.slot]} · {row.title}</li>)}
              </ul>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <button type="button" className="btn-secondary" disabled={!staff.allowed('export')} onClick={() => void copy(bundle)}>
                  <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
                  Copy export
                </button>
                <button type="button" className="btn-secondary" disabled={!staff.allowed('export')} onClick={() => csv(bundle)}>
                  <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                  CSV
                </button>
                <button type="button" className="btn-secondary" disabled={readOnly} onClick={() => sell(bundle)}>Mark bundle sold</button>
                <button type="button" className="btn-secondary" onClick={() => simulateComponentSold(bundle)}>Flag component sold</button>
              </div>
            </article>
          ))}
        </section>
      </div>
    </CharityShell>
  );
}
