import { useState } from 'react';
import CharityShell from './CharityShell';
import TillCheck from './TillCheck';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import {
  collectPracticeHold,
  practiceHolds,
  pullPracticeHold,
  RESERVATION_STATUS_LABEL,
  TEST_MODE_DEPOSIT_LABEL,
} from '../../charity/reserve';
import { loadPractice } from '../../charity/practiceStore';

export default function ReservationsPage() {
  const workspace = useCharityWorkspace();
  const [holds, setHolds] = useState(practiceHolds);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const refresh = () => setHolds(practiceHolds());

  return (
    <CharityShell notice={workspace.notice}>
      <h1 className="text-2xl font-bold text-brand-700">Reservations</h1>
      <p className="mt-1 mb-4 max-w-2xl text-sm text-stone-600">
        Holds from the practice rail on this browser. A live shop uses the same statuses after the reserve migration is applied.
        {' '}{TEST_MODE_DEPOSIT_LABEL} The full rail price is due at collection. The hold deposit is not a part payment.
      </p>
      <div className="mb-6 max-w-xl">
        <TillCheck />
      </div>
      {message && <p className="mb-3 text-sm text-brand-700">{message}</p>}
      <ul className="space-y-3">
        {holds.length === 0 && (
          <li className="rounded-3xl border border-stone-200 bg-white p-4 text-sm text-stone-600">No live holds.</li>
        )}
        {holds.map((hold) => {
          const item = loadPractice().items.find((row) => row.id === hold.itemId);
          return (
            <li key={hold.id} className="rounded-3xl border border-brand-200 bg-white p-4 shadow-card">
              <p className="font-medium">{item?.brand || 'Item'} · {item?.category}</p>
              <p className="text-sm font-semibold text-brand-700">{RESERVATION_STATUS_LABEL[hold.status]}</p>
              <p className="text-sm text-stone-600">
                Till id {hold.itemId}. Deposit £{hold.depositGbp.toFixed(2)} ({hold.depositPercent}%).
                Balance due £{hold.balanceDueGbp.toFixed(2)}. {TEST_MODE_DEPOSIT_LABEL}
                {hold.reservedUntil ? ` Until ${hold.reservedUntil.slice(0, 16).replace('T', ' ')} UTC.` : ''}
                {hold.pulledAt ? ' Pulled from the floor.' : ''}
              </p>
              {hold.status === 'reserved_grace' && (
                <button
                  type="button"
                  className="btn-secondary mt-3"
                  onClick={() => {
                    pullPracticeHold(hold.id);
                    refresh();
                    setMessage('Marked pulled from the floor. The grace window is unchanged.');
                  }}
                >
                  Volunteer pulled this
                </button>
              )}
              <form
                className="mt-3 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  try {
                    collectPracticeHold(hold.id, codes[hold.id] ?? '');
                    refresh();
                    setMessage(`Collected. The buyer pays the full £${hold.balanceDueGbp.toFixed(2)}. The deposit was not taken off that balance. No card was captured.`);
                  } catch (err) {
                    setMessage(err instanceof Error ? err.message : 'Could not collect');
                  }
                }}
              >
                <input
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  placeholder="Collection code"
                  value={codes[hold.id] ?? ''}
                  onChange={(event) => setCodes((current) => ({ ...current, [hold.id]: event.target.value }))}
                />
                <button type="submit" className="btn-primary">Mark collected</button>
              </form>
            </li>
          );
        })}
      </ul>
    </CharityShell>
  );
}
