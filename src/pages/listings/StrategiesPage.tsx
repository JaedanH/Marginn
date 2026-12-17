import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import CharityShell from '../charity/CharityShell';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { parityNotice } from '../../listings/parityStore';
import { strategySummary, type StrategyKind } from '../../listings/workflow';
import RepricePanel from './RepricePanel';

const EMPTY = {
  name: '',
  kind: 'custom' as StrategyKind,
  repriceEveryDays: '7',
  relistEveryDays: '30',
  priceStepPct: '10',
  notes: '',
};

export default function StrategiesPage() {
  const workflow = useListingWorkflow();
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await workflow.saveStrategy({
        id: editingId ?? crypto.randomUUID(),
        organisationId: workflow.organisationId,
        name: form.name,
        kind: form.kind,
        repriceEveryDays: form.kind === 'reprice_relist' ? Number(form.repriceEveryDays) : null,
        relistEveryDays: form.kind === 'reprice_relist' ? Number(form.relistEveryDays) : null,
        priceStepPct: form.kind === 'reprice_relist' ? Number(form.priceStepPct) : null,
        notes: form.notes,
        builtin: false,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setForm(EMPTY);
      setEditingId(null);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      const result = await workflow.deleteStrategy(id);
      if (!result.ok) setError(result.error);
      else if (editingId === id) {
        setEditingId(null);
        setForm(EMPTY);
      }
    } finally {
      setBusy(false);
    }
  };

  const edit = (id: string) => {
    const strategy = workflow.strategies.find((row) => row.id === id);
    if (!strategy || strategy.builtin) return;
    setEditingId(strategy.id);
    setForm({
      name: strategy.name,
      kind: strategy.kind,
      repriceEveryDays: String(strategy.repriceEveryDays ?? 7),
      relistEveryDays: String(strategy.relistEveryDays ?? 30),
      priceStepPct: String(strategy.priceStepPct ?? 10),
      notes: strategy.notes,
    });
    setError(null);
  };

  return (
    <CharityShell notice={workflow.source === 'remote' ? workflow.notice : `${workflow.notice ?? ''} ${parityNotice('practice')}`.trim()}>
      <div className="mx-auto max-w-lg space-y-4" data-testid="strategies">
        <Link to="/shop" className="text-sm font-semibold text-[#1a3d2b]">Shop</Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#2d5a40]">Selling</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#122b1e]">Strategy templates</h1>
          <p className="mt-2 text-sm text-stone-600">
            Assign a preset before you approve a draft. Built-in presets stay as they are and can be selected on a listing. A reprice plan drops the price on its cadence and stops at the floor.
          </p>
        </div>

        <ul className="space-y-3">
          {workflow.strategies.map((strategy) => (
            <li key={strategy.id} className="rounded-[24px] bg-white p-4 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-[#122b1e]">{strategy.name}</p>
                  <p className="mt-1 text-sm text-stone-600">{strategySummary(strategy)}</p>
                </div>
                {strategy.builtin ? (
                  <span className="rounded-full bg-[#e8f2ec] px-2.5 py-1 text-xs font-semibold text-[#1a3d2b]">Preset</span>
                ) : (
                  <span className="flex gap-3">
                    <button type="button" className="text-sm font-semibold text-[#1a3d2b]" disabled={busy} onClick={() => edit(strategy.id)}>
                      Edit
                    </button>
                    <button type="button" className="text-sm font-semibold text-[#122b1e]" disabled={busy} onClick={() => void remove(strategy.id)}>
                      Remove
                    </button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>

        <RepricePanel />

        <form className="space-y-3 rounded-[24px] bg-white p-4 shadow-card" onSubmit={(event) => void submit(event)}>
          <h2 className="font-semibold text-[#122b1e]">{editingId ? 'Edit strategy' : 'New strategy'}</h2>
          <label className="block text-sm font-medium text-stone-700">
            Name
            <input className="field-input" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} required />
          </label>
          <label className="block text-sm font-medium text-stone-700">
            Kind
            <select
              className="field-input"
              value={form.kind}
              onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value as StrategyKind }))}
            >
              <option value="bin_gtc">Buy It Now GTC</option>
              <option value="reprice_relist">Reprice and relist</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          {form.kind === 'reprice_relist' && (
            <div className="grid grid-cols-3 gap-2">
              <NumberField label="Reprice days" value={form.repriceEveryDays} onChange={(value) => setForm((current) => ({ ...current, repriceEveryDays: value }))} />
              <NumberField label="Relist days" value={form.relistEveryDays} onChange={(value) => setForm((current) => ({ ...current, relistEveryDays: value }))} />
              <NumberField label="Step %" value={form.priceStepPct} onChange={(value) => setForm((current) => ({ ...current, priceStepPct: value }))} />
            </div>
          )}
          <label className="block text-sm font-medium text-stone-700">
            Notes
            <textarea className="field-input min-h-24" value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} />
          </label>
          {error && <p className="text-sm text-[#122b1e]" role="alert">{error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={busy}>{editingId ? 'Save changes' : 'Save strategy'}</button>
        </form>
      </div>
    </CharityShell>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-xs font-medium text-stone-700">
      {label}
      <input className="field-input" inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
