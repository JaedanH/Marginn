import { useState } from 'react';
import { attachEbayResult, draftListing, listPracticeItem } from '../../charity/marketplace';
import { publishToEbaySandbox } from '../../charity/ebaySell';
import { CATEGORY_LABELS, type ShopCategory, type ShopCondition } from '../../charity/pricingGuide';

export default function ListOnlinePanel(props: {
  brand: string;
  category: ShopCategory;
  condition: ShopCondition;
  sizeLabel: string;
  style: string;
  shopName: string;
  town: string;
  askingGbp: number;
}) {
  const draft = draftListing({
    brand: props.brand,
    category: props.category,
    condition: props.condition,
    sizeLabel: props.sizeLabel,
    style: props.style,
    shopName: props.shopName,
    town: props.town,
    askingGbp: props.askingGbp,
  });
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description);
  const [price, setPrice] = useState(String(draft.priceGbp));
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="mt-2 space-y-2 rounded-[40px] border border-brand-200 bg-white p-3 shadow-card"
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
      <p className="text-sm font-semibold">List on Marginn and eBay</p>
      <p className="text-xs text-gray-500">
        Draft from the scan. Edit it, then list. The floor photo stays on this screen in practice mode and is not uploaded. eBay publish uses the official Sell API in the sandbox and does nothing until the shop connects an account.
      </p>
      <label className="block text-sm font-medium">
        Title
        <input className="mt-1 min-h-11 w-full rounded-full border border-gray-300 px-3 py-2" value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="block text-sm font-medium">
        Description
        <textarea className="mt-1 w-full rounded-3xl border border-gray-300 px-3 py-2" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <label className="block text-sm font-medium">
        Online price £
        <input className="mt-1 min-h-11 w-28 rounded-full border border-gray-300 px-3 py-2" value={price} onChange={(event) => setPrice(event.target.value)} />
      </label>
      <p className="text-xs text-gray-500">
        {CATEGORY_LABELS[props.category]} · {props.condition} · {props.sizeLabel || 'size not set'} · {props.shopName}
      </p>
      <button type="submit" disabled={busy} className="btn-primary min-h-11 rounded-full px-5 disabled:opacity-50">
        {busy ? 'Listing…' : 'List on Marginn and eBay'}
      </button>
      {note && <p className="text-sm text-gray-700">{note}</p>}
    </form>
  );
}
