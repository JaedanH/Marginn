import { useState } from 'react';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { collectPracticeListing, markPracticePosted, practiceListings } from '../../charity/marketplace';
import { withdrawEbayOffer } from '../../charity/ebaySell';

export default function FulfilmentPage() {
  const workspace = useCharityWorkspace();
  const [rows, setRows] = useState(practiceListings);
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const open = rows.filter((row) => row.status === 'sold' || row.status === 'reserved');

  return (
    <CharityShell notice={workspace.notice}>
      <h1 className="text-2xl font-bold">Pick and post</h1>
      <p className="text-sm text-gray-600 mt-1 mb-4 max-w-2xl">
        Sold items to post, and reserved items to hand over with the collection code. eBay is marked not connected until sandbox OAuth is completed, so withdrawing the other channel is recorded here only.
      </p>
      {message && <p className="mb-3 text-sm">{message}</p>}
      <ul className="space-y-3">
        {open.length === 0 && <li className="bg-white border border-gray-200 rounded-xl p-4 text-sm text-gray-600">Nothing to fulfil.</li>}
        {open.map((row) => (
          <li key={row.id} className="bg-white border border-gray-200 rounded-xl p-4 text-sm">
            <p className="font-semibold">{row.title}</p>
            <p className="text-gray-600">{row.status} · {row.fulfilment} · eBay {row.ebayStatus.replace('_', ' ')}</p>
            {row.status === 'sold' && row.fulfilment === 'post' && !row.trackingNumber && (
              <form
                className="mt-2 flex gap-2"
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
                  className="border border-gray-300 rounded-md px-3 py-2"
                  placeholder="Tracking number"
                  value={tracking[row.id] ?? ''}
                  onChange={(event) => setTracking((current) => ({ ...current, [row.id]: event.target.value }))}
                />
                <button type="submit" className="bg-[#1a3d2b] text-white px-3 py-2 rounded-md">Mark posted</button>
              </form>
            )}
            {row.trackingNumber && <p className="mt-2 text-gray-700">Tracking {row.trackingNumber}</p>}
            {row.status === 'sold' && row.fulfilment === 'collect' && <p className="mt-2 text-gray-700">Collected in the shop.</p>}
            {row.status === 'reserved' && (
              <form
                className="mt-2 flex gap-2"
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
                  className="border border-gray-300 rounded-md px-3 py-2"
                  placeholder="Collection code"
                  value={codes[row.id] ?? ''}
                  onChange={(event) => setCodes((current) => ({ ...current, [row.id]: event.target.value }))}
                />
                <button type="submit" className="bg-[#1a3d2b] text-white px-3 py-2 rounded-md">Collect</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </CharityShell>
  );
}
