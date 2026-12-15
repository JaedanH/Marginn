import { useState } from 'react';
import { ScanBarcode } from 'lucide-react';
import { tillCheckPractice, walkInPracticeSale } from '../../charity/reserve';
import type { TillDecision } from '../../charity/reserveRules';

/** Till scan for a practice bag. A sold-online item cannot be sold again in the shop. */
export default function TillCheck() {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<(TillDecision & { itemLabel: string; itemId: string | null }) | null>(null);
  const [note, setNote] = useState<string | null>(null);

  return (
    <form
      className="rounded-3xl border border-brand-200 bg-white p-4 shadow-card"
      onSubmit={(event) => {
        event.preventDefault();
        setNote(null);
        setResult(tillCheckPractice(code));
      }}
    >
      <div className="flex items-center gap-2 text-brand-700">
        <ScanBarcode className="h-4 w-4" aria-hidden="true" />
        <h2 className="font-semibold">Till check</h2>
      </div>
      <p className="mt-1 text-sm text-stone-600">
        Scan the till id or barcode. Sold online — deposit retained cannot be sold in the shop. A grace-window hold can still be sold to a walk-in. No card is charged.
      </p>
      <label className="mt-3 block text-sm font-medium" htmlFor="till-check-code">
        Till id or barcode
        <input
          id="till-check-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2"
          placeholder="Item id"
        />
      </label>
      <button type="submit" className="btn-primary mt-3">Check till</button>
      {result && (
        <div
          role="status"
          className={`mt-3 rounded-3xl p-3 text-sm ${result.block ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-700'}`}
        >
          <p className="font-bold">{result.title}</p>
          <p className="mt-1">{result.itemLabel}</p>
          <p className="mt-1">{result.detail}</p>
          {result.walkIn && (
            <button
              type="button"
              className="btn-secondary mt-3"
              onClick={() => {
                try {
                  if (!result.itemId) throw new Error('Item not in this bag');
                  walkInPracticeSale(result.itemId);
                  setResult(tillCheckPractice(result.itemId));
                  setNote('Walk-in sale recorded. Hold deposit marked refunded in test mode. No card was charged.');
                } catch (err) {
                  setNote(err instanceof Error ? err.message : 'Could not record the walk-in sale');
                }
              }}
            >
              Record walk-in sale
            </button>
          )}
        </div>
      )}
      {note && <p className="mt-2 text-sm text-brand-700">{note}</p>}
    </form>
  );
}
