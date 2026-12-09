import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { loadPractice } from '../../charity/practiceStore';
import { readQueue } from '../../charity/donorMessages';
import { CATEGORY_LABELS, type ShopCategory } from '../../charity/pricingGuide';

export default function InsightsPage() {
  const workspace = useCharityWorkspace();
  const state = loadPractice();
  const shop = state.shops.find((row) => row.id === state.activeShopId) ?? state.shops[0];
  const items = state.items.filter((row) => row.shopId === shop?.id);
  const sold = items.filter((row) => row.soldAt);
  const byCategory = new Map<string, { priced: number; sold: number }>();
  for (const item of items) {
    const row = byCategory.get(item.category) ?? { priced: 0, sold: 0 };
    row.priced += 1;
    if (item.soldAt) row.sold += 1;
    byCategory.set(item.category, row);
  }
  const messages = readQueue();

  return (
    <CharityShell notice={workspace.notice}>
      <p className="text-xs font-semibold uppercase tracking-widest text-amber-800">Marginn Insights — placeholder add-on</p>
      <h1 className="text-2xl font-bold mt-1">Price insights</h1>
      <p className="text-sm text-gray-600 mt-2 max-w-2xl">
        This shop’s own counts are below. They are not a paid report. Cross-charity area averages stay hidden until at least five shops have outcomes, so one charity cannot be picked out. No area price is shown.
      </p>
      <div className="grid sm:grid-cols-3 gap-3 mt-5">
        <Stat label="Priced on this browser" value={String(items.length)} />
        <Stat label="Marked sold" value={String(sold.length)} />
        <Stat label="Shops in the area figure" value="Hidden (need 5)" />
      </div>
      <table className="mt-6 w-full bg-white border border-gray-200 rounded-xl text-sm overflow-hidden">
        <thead className="text-left text-gray-500">
          <tr>
            <th className="px-3 py-2">Category</th>
            <th className="px-3 py-2">Priced</th>
            <th className="px-3 py-2">Sold</th>
          </tr>
        </thead>
        <tbody>
          {[...byCategory.entries()].map(([category, row]) => (
            <tr key={category} className="border-t border-gray-100">
              <td className="px-3 py-2">{CATEGORY_LABELS[category as ShopCategory] ?? category}</td>
              <td className="px-3 py-2">{row.priced}</td>
              <td className="px-3 py-2">{row.sold}</td>
            </tr>
          ))}
          {byCategory.size === 0 && (
            <tr><td className="px-3 py-4 text-gray-500" colSpan={3}>No priced items yet. Underpriced and overpriced calls need sold prices, which are not in this sample.</td></tr>
          )}
        </tbody>
      </table>
      <h2 className="font-semibold mt-8">Donor messages</h2>
      <p className="text-sm text-gray-600 mt-1">Queued previews only. Nothing has been emailed or texted.</p>
      <ul className="mt-3 space-y-2">
        {messages.length === 0 && <li className="text-sm text-gray-500">No donor message queued.</li>}
        {messages.map((row) => (
          <li key={row.id} className="bg-white border border-gray-200 rounded-lg p-3 text-sm">
            <span className="text-xs font-semibold uppercase text-amber-800">Not sent</span>
            <p className="mt-1">{row.text}</p>
          </li>
        ))}
      </ul>
    </CharityShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-brand-100 bg-white p-4 shadow-card">
      <p className="text-xl font-bold">{value}</p>
      <p className="text-xs text-gray-500 mt-1">{label}</p>
    </div>
  );
}
