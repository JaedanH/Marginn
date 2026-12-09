import { useState } from 'react';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { collectPracticeListing, markPracticePosted, practiceListings } from '../../charity/marketplace';
import { withdrawEbayOffer } from '../../charity/ebaySell';
import { Badge } from '../../components/ui/market';

export default function FulfilmentPage() {
  const workspace = useCharityWorkspace();
  const [rows, setRows] = useState(practiceListings);
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const open = rows.filter((row) => row.status === 'sold' || row.status === 'reserved');

  return (
    <CharityShell notice={workspace.notice}>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Shop fulfilment</p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">Pick and post</h1>
      <p className="mb-4 mt-3 max-w-2xl rounded-[40px] bg-white p-4 text-sm text-stone-600 shadow-card">
        Sold items to post, and reserved items to hand over with the collection code. eBay is marked not connected until sandbox OAuth is completed, so withdrawing the other channel is recorded here only.
      </p>
      {message && <p className="mb-3 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-700">{message}</p>}
      <ul className="space-y-3">
        {open.length === 0 && (
          <li className="mx-auto flex h-[200px] w-[200px] items-center justify-center rounded-full border border-dashed border-brand-200 bg-white p-6 text-center text-sm leading-snug text-stone-600 shadow-card">
            Nothing to fulfil.
          </li>
        )}
        {open.map((row) => (
          <li key={row.id} className="rounded-card bg-white p-4 shadow-card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{row.title}</p>
                <p className="mt-1 text-sm text-stone-600">{row.fulfilment} · eBay {row.ebayStatus.replaceAll('_', ' ')}</p>
              </div>
              <Badge>{row.status === 'reserved' ? 'Reserve' : row.status}</Badge>
            </div>
            {row.status === 'sold' && row.fulfilment === 'post' && !row.trackingNumber && (
              <form
                className="mt-3 flex flex-col gap-2 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  const number = tracking[row.id] ?? '';
                  markPracticePosted(row.id, number);
                  setRows(practiceListings());
                  void withdrawEbayOffer(row.ebayListingId).then((ebay) => {
                    setMessage(`Marked posted${number ? ` with ${number}` : ''}. ${ebay}`);
                  });
                }}
              >
                <input
                  className="field-input mt-0 min-h-12 flex-1"
                  placeholder="Tracking number"
                  value={tracking[row.id] ?? ''}
                  onChange={(event) => setTracking((current) => ({ ...current, [row.id]: event.target.value }))}
                />
                <button type="submit" className="btn-primary">Mark posted</button>
              </form>
            )}
            {row.trackingNumber && <p className="mt-3 text-sm font-medium text-brand-700">Tracking {row.trackingNumber}</p>}
            {row.status === 'sold' && row.fulfilment === 'collect' && <p className="mt-3 text-sm font-medium text-brand-700">Collected in the shop.</p>}
            {row.status === 'reserved' && (
              <form
                className="mt-3 flex flex-col gap-2 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  try {
                    collectPracticeListing(row.id, codes[row.id] ?? '');
                    setRows(practiceListings());
                    void withdrawEbayOffer(row.ebayListingId).then((ebay) => {
                      setMessage(`Collected. The Marginn listing is sold. ${ebay}`);
                    });
                  } catch (err) {
                    setMessage(err instanceof Error ? err.message : 'Code did not match');
                  }
                }}
              >
                <input
                  className="field-input mt-0 min-h-12 flex-1"
                  placeholder="Collection code"
                  value={codes[row.id] ?? ''}
                  onChange={(event) => setCodes((current) => ({ ...current, [row.id]: event.target.value }))}
                />
                <button type="submit" className="btn-primary">Collect</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </CharityShell>
  );
}
