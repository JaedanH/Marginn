import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Download, Store } from 'lucide-react';
import CharityShell from '../charity/CharityShell';
import { assistedClipboard, assistedCsv, partnerApiLabel } from '../../listings/assisted';
import { channelAccess, MARKETPLACE_LABEL, MARKETPLACES, type MarketplaceId } from '../../listings/workflow';
import { parityNotice } from '../../listings/parityStore';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { useStaffRole } from '../../listings/useStaffRole';

const OFFICIAL: MarketplaceId[] = ['ebay', 'shopify', 'etsy'];

export default function ChannelsPage() {
  const workflow = useListingWorkflow();
  const staff = useStaffRole();
  const [listingId, setListingId] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const listing = workflow.listings.find((row) => row.id === listingId) ?? workflow.listings[0];

  const banner = useMemo(
    () => (workflow.source === 'remote' ? workflow.notice : `${workflow.notice ?? ''} ${parityNotice('practice')}`.trim()),
    [workflow.notice, workflow.source],
  );

  const copy = async () => {
    if (!listing) return;
    const text = assistedClipboard(listing);
    try {
      await navigator.clipboard.writeText(text);
      setCopied('Copied title, description, price, and specifics.');
    } catch {
      setCopied(text);
    }
  };

  const downloadCsv = () => {
    if (!listing) return;
    const blob = new Blob([assistedCsv(listing)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${listing.tracking.sku || 'listing'}-assisted.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const downloadImages = () => {
    if (!listing) return;
    listing.photoUrls.forEach((src, index) => {
      const anchor = document.createElement('a');
      anchor.href = src;
      anchor.download = `${listing.tracking.sku || listing.id}-${index + 1}.svg`;
      anchor.click();
    });
  };

  const markListed = async (marketplace: MarketplaceId) => {
    if (!listing) return;
    setBusy(true);
    try {
      if (!listing.exports.some((row) => row.marketplace === marketplace)) {
        const selected = listing.exports.map((row) => row.marketplace);
        const added = await workflow.setMarketplaces(listing.id, [...selected, marketplace]);
        if (!added.ok) {
          setNote(added.error);
          return;
        }
      }
      const result = await workflow.markManual(listing.id, marketplace);
      setNote(result.ok ? `Marked as listed by hand on ${MARKETPLACE_LABEL[marketplace]}. Delist it there yourself when it sells.` : result.error);
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    setBusy(true);
    try {
      const result = await workflow.syncSales();
      setNote(result.ok ? `${result.note} Matched ${result.matched}.` : result.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <CharityShell notice={banner}>
      <div className="mx-auto max-w-lg space-y-4" data-testid="channels">
        <Link to="/shop" className="text-sm font-semibold text-[#1a3d2b]">Shop</Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#2d5a40]">Crosslisting</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#122b1e]">Channels</h1>
          <p className="mt-2 text-sm text-stone-600">
            eBay, Shopify, and Etsy use their official APIs. Vinted, Depop, TikTok Shop, and Facebook Marketplace need a partner API, so they stay on Assisted Export.
          </p>
        </div>

        <section className="rounded-[24px] bg-white p-4 shadow-card">
          <h2 className="font-semibold text-[#122b1e]">Official APIs</h2>
          <ul className="mt-3 space-y-3">
            {OFFICIAL.map((id) => (
              <li key={id} className="rounded-2xl border border-[#d0e5d8] p-3">
                <p className="font-semibold text-[#122b1e]">{MARKETPLACE_LABEL[id]}</p>
                <p className="mt-1 text-sm text-stone-600">
                  {id === 'ebay' && 'Sell Inventory publish, offer withdraw, and Fulfillment order sync. Sandbox unless production is explicitly allowed.'}
                  {id === 'shopify' && 'Admin API: connect the shop, publish a product, archive it on sale, and read paid orders. Token stays in Edge secrets.'}
                  {id === 'etsy' && 'Open API v3: OAuth refresh, create, update, and deactivate a listing, plus paid receipts. Shared secret stays on the server.'}
                </p>
                <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-[#2d5a40]">Not connected until the Edge secrets are set</p>
              </li>
            ))}
          </ul>
          <button type="button" className="btn-secondary mt-4 w-full" disabled={busy || !staff.allowed('delist')} onClick={() => void sync()}>
            Sync sold orders
          </button>
        </section>

        <section className="rounded-[24px] bg-white p-4 shadow-card" data-testid="assisted-export">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-[#1a3d2b]" aria-hidden="true" />
            <h2 className="font-semibold text-[#122b1e]">Assisted Export</h2>
          </div>
          <label className="mt-3 block text-sm font-medium text-stone-700">
            Listing
            <select className="field-input" value={listing?.id ?? ''} onChange={(event) => setListingId(event.target.value)}>
              {workflow.listings.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
            </select>
          </label>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button type="button" className="btn-secondary" disabled={!listing || !staff.allowed('export')} onClick={() => void copy()}>
              <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
              Copy
            </button>
            <button type="button" className="btn-secondary" disabled={!listing || !staff.allowed('export')} onClick={downloadCsv}>
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              CSV
            </button>
            <button type="button" className="btn-secondary" disabled={!listing?.photoUrls.length || !staff.allowed('export')} onClick={downloadImages}>
              Images
            </button>
          </div>
          {copied && <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded-2xl bg-[#f6f4f0] p-3 text-xs text-[#122b1e]">{copied}</pre>}
          <ul className="mt-4 space-y-3">
            {MARKETPLACES.filter((id) => channelAccess(id) === 'partner').map((id) => (
              <li key={id} className="rounded-2xl border border-[#d0e5d8] p-3">
                <p className="text-sm font-semibold text-[#122b1e]">{MARKETPLACE_LABEL[id]}</p>
                <p className="mt-1 text-sm text-stone-600">{partnerApiLabel(id)}</p>
                <button type="button" className="btn-secondary mt-2 w-full" disabled={busy || !listing || !staff.allowed('export')} onClick={() => void markListed(id)}>
                  Mark as listed by hand
                </button>
              </li>
            ))}
          </ul>
          {note && <p className="mt-3 text-sm text-[#122b1e]" role="status">{note}</p>}
        </section>
      </div>
    </CharityShell>
  );
}
