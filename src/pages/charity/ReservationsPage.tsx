import { useState } from 'react';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { collectPracticeHold, practiceHolds } from '../../charity/reserve';
import { loadPractice } from '../../charity/practiceStore';

export default function ReservationsPage() {
  const workspace = useCharityWorkspace();
  const [holds, setHolds] = useState(practiceHolds);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  return (
    <CharityShell notice={workspace.notice}>
      <h1 className="text-2xl font-bold">Reservations</h1>
      <p className="text-sm text-gray-600 mt-1 mb-4 max-w-2xl">
        Holds from the practice rail on this browser. A real shop uses the same screen after the reservation migration.
        Deposits are not charged here. Stripe is test-mode only, and only when a test secret is set on the server.
      </p>
      {message && <p className="mb-3 text-sm text-amber-900">{message}</p>}
      <ul className="space-y-3">
        {holds.length === 0 && <li className="bg-white border border-gray-200 rounded-xl p-4 text-sm text-gray-600">No live holds.</li>}
        {holds.map((hold) => {
          const item = loadPractice().items.find((row) => row.id === hold.itemId);
          return (
            <li key={hold.id} className="bg-white border border-gray-200 rounded-xl p-4">
              <p className="font-medium">{item?.brand || 'Item'} · {item?.category}</p>
              <p className="text-sm text-gray-600">Code on the reseller’s screen. Deposit £{hold.depositGbp.toFixed(2)} not charged. Until {hold.reservedUntil.slice(0, 16).replace('T', ' ')} UTC.</p>
              <form
                className="mt-3 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  try {
                    collectPracticeHold(hold.id, codes[hold.id] ?? '');
                    setHolds(practiceHolds());
                    setMessage('Collected. The deposit is recorded as counting towards the rail price. No card was captured.');
                  } catch (err) {
                    setMessage(err instanceof Error ? err.message : 'Could not collect');
                  }
                }}
              >
                <input
                  className="border border-gray-300 rounded-md px-3 py-2 text-sm"
                  placeholder="Collection code"
                  value={codes[hold.id] ?? ''}
                  onChange={(event) => setCodes((current) => ({ ...current, [hold.id]: event.target.value }))}
                />
                <button type="submit" className="bg-[#1a3d2b] text-white text-sm font-semibold px-3 py-2 rounded-md">Mark collected</button>
              </form>
            </li>
          );
        })}
      </ul>
    </CharityShell>
  );
}
