import { Link } from 'react-router-dom';
import CharityShell from '../charity/CharityShell';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { qcRow } from '../../listings/workflow';
import { Thumb } from './StatusBadge';

export default function QcQueuePage() {
  const workflow = useListingWorkflow();
  const now = Date.now();

  return (
    <CharityShell notice={workflow.notice}>
      <div className="mx-auto max-w-lg" data-testid="qc-queue">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#2d5a40]">QC</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#122b1e]">Awaiting approval</h1>
        <p className="mt-2 text-sm text-stone-600">
          {workflow.ready ? `${workflow.queue.length} draft${workflow.queue.length === 1 ? '' : 's'} waiting.` : 'Loading the queue…'}
        </p>
        <ul className="mt-5 space-y-3">
          {workflow.ready && workflow.queue.length === 0 && (
            <li className="rounded-[24px] border border-dashed border-[#a3cbb3] bg-white px-4 py-10 text-center text-sm text-stone-600">
              The QC queue is clear.
              <Link to="/shop" className="mt-3 block font-semibold text-[#1a3d2b]">Back to the shop</Link>
            </li>
          )}
          {workflow.queue.map((listing) => {
            const row = qcRow(listing, now);
            return (
              <li key={row.id}>
                <Link
                  to={`/shop/qc/${row.id}`}
                  className="flex items-center gap-3 rounded-[24px] bg-white p-3 shadow-card"
                >
                  <Thumb src={row.photoUrl} alt={row.title} className="h-16 w-16 shrink-0 rounded-2xl" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-[#122b1e]">{row.title}</span>
                    <span className="mt-0.5 block text-sm text-stone-600">
                      {row.creator} · {row.when}
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-[#2d5a40]">{row.priceLabel}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </CharityShell>
  );
}
