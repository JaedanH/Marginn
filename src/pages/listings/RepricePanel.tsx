import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { previewDrops, resolveFloor } from '../../listings/reprice';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { useStaffRole } from '../../listings/useStaffRole';

function money(value: number): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value);
}

export default function RepricePanel() {
  const workflow = useListingWorkflow();
  const staff = useStaffRole();
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const active = useMemo(
    () => workflow.listings.filter((row) => row.status === 'active' && workflow.strategies.some((strategy) => strategy.id === row.strategyId && strategy.kind === 'reprice_relist')),
    [workflow.listings, workflow.strategies],
  );

  const run = async () => {
    setBusy(true);
    try {
      const result = await workflow.runReprices();
      setNote(result.ok ? `${result.note} ${result.changed} change${result.changed === 1 ? '' : 's'} from ${result.checked} checked listing${result.checked === 1 ? '' : 's'}.` : result.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-[24px] bg-white p-4 shadow-card" data-testid="reprice-preview">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-[#122b1e]">Upcoming price drops</h2>
          <p className="mt-1 text-sm text-stone-600">
            Active listings on a reprice plan. The drop stops at the floor price. Relist is recorded for eBay, Shopify, and Etsy when those official APIs are connected.
          </p>
        </div>
      </div>
      {active.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500">No active listing is on a reprice plan yet.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {active.map((listing) => {
            const strategy = workflow.strategies.find((row) => row.id === listing.strategyId) ?? null;
            const preview = previewDrops(listing, strategy, now);
            return (
              <li key={listing.id} className="rounded-2xl border border-[#d0e5d8] p-3">
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/shop/listings/${listing.id}`} className="font-semibold text-[#122b1e]">{listing.title}</Link>
                  <span className="text-sm font-semibold text-[#2d5a40]">{money(listing.priceGbp)}</span>
                </div>
                <p className="mt-1 text-xs text-stone-500">Floor {money(resolveFloor(listing))}</p>
                <ol className="mt-2 space-y-1 text-sm text-stone-700">
                  {preview.map((row) => (
                    <li key={row.at}>
                      {row.dueNow ? 'Due now' : new Date(row.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                      {' · '}
                      {row.held ? `holds at ${money(row.priceGbp)}` : money(row.priceGbp)}
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className="btn-primary mt-4 w-full" data-testid="reprice-run" disabled={busy || !staff.allowed('reprice')} onClick={() => void run()}>
        {busy ? 'Checking…' : 'Check and run due reprices'}
      </button>
      {!staff.allowed('reprice') && <p className="mt-2 text-sm text-stone-600">This practice role cannot change prices.</p>}
      {note && <p className="mt-3 text-sm text-[#122b1e]" role="status">{note}</p>}
    </section>
  );
}
