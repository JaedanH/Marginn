import { useEffect, useState } from 'react';
import CharityShell from './CharityShell';
import PriceTickets, { type PriceTicket } from './PriceTickets';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { errorText, loadShopHistory, setItemRailState, type CharityPricedItemRow } from '../../charity/api';
import { updatePractice } from '../../charity/practiceStore';
import { downloadCsv, pricedItemsToCsv } from '../../charity/csv';
import { loadPractice } from '../../charity/practiceStore';
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  formatGbp,
  type ShopCategory,
  type ShopCondition,
} from '../../charity/pricingGuide';

export default function HistoryPage() {
  const workspace = useCharityWorkspace();
  const [rows, setRows] = useState<Array<CharityPricedItemRow & { shop_name?: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [printJob, setPrintJob] = useState<PriceTicket[] | null>(null);

  useEffect(() => {
    if (!printJob?.length) return;
    window.print();
    setPrintJob(null);
  }, [printJob]);

  useEffect(() => {
    if (workspace.mode === 'loading') return;
    if (workspace.mode !== 'remote' || !workspace.activeShop) {
      const stored = loadPractice();
      const shop = stored.shops.find((entry) => entry.id === stored.activeShopId);
      setRows(
        stored.items
          .filter((item) => item.shopId === stored.activeShopId)
          .map((item) => ({
            id: item.id,
            shop_id: item.shopId,
            session_id: null,
            category: item.category,
            brand: item.brand,
            style: item.style,
            condition: item.condition,
            suggested_price_gbp: item.suggestedPriceGbp,
            price_low_gbp: item.lowGbp,
            price_high_gbp: item.highGbp,
            price_source: item.priceSource,
            sell_online: item.sellOnline,
            online_reason: item.onlineReason,
            online_value_gbp: item.onlineValueGbp,
            online_value_source: item.onlineValueSource,
            identification_source: item.identificationSource,
            gift_aid: item.giftAid ?? false,
            donor_reference: item.donorReference || null,
            size_label: item.sizeLabel ?? '',
            hidden_from_public: item.hiddenFromPublic ?? false,
            sold_at: item.soldAt ?? null,
            created_at: item.createdAt,
            shop_name: shop?.name ?? 'Practice shop',
          })),
      );
      return;
    }

    let cancelled = false;
    setLoading(true);
    loadShopHistory(workspace.activeShop.id)
      .then((data) => {
        if (!cancelled) setRows(data.map((row) => ({ ...row, shop_name: workspace.activeShop?.name ?? 'Shop' })));
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace.mode, workspace.activeShop]);

  const shopName = workspace.activeShop?.name ?? 'Practice shop';

  const markRow = async (row: CharityPricedItemRow, action: 'sold' | 'hide' | 'show') => {
    try {
      if (workspace.mode !== 'remote') {
        updatePractice((state) => {
          const item = state.items.find((entry) => entry.id === row.id);
          if (!item) return;
          if (action === 'sold') {
            item.soldAt = new Date().toISOString();
            const shop = state.shops.find((entry) => entry.id === state.activeShopId);
            if (shop) shop.outcomes = [...(shop.outcomes ?? []), 'sold'];
          }
          if (action === 'hide') item.hiddenFromPublic = true;
          if (action === 'show') item.hiddenFromPublic = false;
        });
        const stored = loadPractice();
        setRows((current) =>
          current.map((entry) => {
            const next = stored.items.find((item) => item.id === entry.id);
            if (!next) return entry;
            return {
              ...entry,
              sold_at: next.soldAt,
              hidden_from_public: next.hiddenFromPublic,
            };
          }),
        );
        return;
      }
      await setItemRailState(row.id, action === 'sold' ? { sold: true } : { hidden: action === 'hide' });
      setRows((current) =>
        current.map((entry) =>
          entry.id === row.id
            ? {
                ...entry,
                sold_at: action === 'sold' ? new Date().toISOString() : entry.sold_at,
                hidden_from_public: action === 'hide' ? true : action === 'show' ? false : entry.hidden_from_public,
              }
            : entry,
        ),
      );
    } catch (err) {
      setError(errorText(err));
    }
  };

  const exportRows = () => {
    downloadCsv(
      'marginn-priced-items.csv',
      pricedItemsToCsv(
        rows.map((row) => ({
          createdAt: row.created_at,
          shop: row.shop_name ?? shopName,
          category: labelCategory(row.category),
          brand: row.brand,
          style: row.style,
          condition: labelCondition(row.condition),
          railPriceGbp: num(row.suggested_price_gbp),
          lowGbp: num(row.price_low_gbp),
          highGbp: num(row.price_high_gbp),
          sendOnline: row.sell_online,
          onlineValueGbp: num(row.online_value_gbp),
          giftAid: row.gift_aid,
          donorReference: row.donor_reference ?? '',
          priceSource: row.price_source,
          identificationSource: row.identification_source,
        })),
      ),
    );
  };

  return (
    <CharityShell notice={workspace.notice}>
      <PriceTickets tickets={printJob ?? []} shopName={shopName} />
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold">Priced items</h1>
          <p className="text-sm text-gray-600 mt-1">
            {workspace.mode === 'remote' ? shopName : 'Practice list on this browser'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() =>
              setPrintJob(
                rows.flatMap((row) => {
                  const category = row.category as ShopCategory;
                  const condition = row.condition as ShopCondition;
                  if (!CATEGORY_LABELS[category] || !CONDITION_LABELS[condition]) return [];
                  return [
                    {
                      id: row.id,
                      category,
                      brand: row.brand,
                      style: row.style,
                      condition,
                      price: num(row.suggested_price_gbp),
                      sendOnline: row.sell_online,
                      giftAid: row.gift_aid,
                      donorReference: row.donor_reference ?? '',
                    },
                  ];
                }),
              )
            }
            className="border border-gray-300 bg-white rounded-md px-3 py-2 text-sm font-medium disabled:opacity-40"
          >
            Print tickets
          </button>
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={exportRows}
            className="bg-[#1a3d2b] text-white rounded-md px-3 py-2 text-sm font-medium disabled:opacity-40"
          >
            Download CSV
          </button>
        </div>
      </div>
      {loading && <p className="text-sm text-gray-500">Loading priced items…</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      {!loading && rows.length === 0 && (
        <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-xl p-6">
          No priced items yet. Work through a bag on the floor, then come back here.
        </p>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto bg-white border border-gray-200 rounded-xl">
          <table className="min-w-full text-sm">
            <thead className="text-left text-gray-500 border-b">
              <tr>
                <th className="px-3 py-2 font-medium">When</th>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Rail price</th>
                <th className="px-3 py-2 font-medium">Online</th>
                <th className="px-3 py-2 font-medium">Gift Aid</th>
                <th className="px-3 py-2 font-medium">Public rail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-gray-100">
                  <td className="px-3 py-2 whitespace-nowrap text-gray-500">
                    {new Date(row.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                  </td>
                  <td className="px-3 py-2">
                    {labelCategory(row.category)}
                    {row.brand ? ` · ${row.brand}` : ''}
                    <span className="block text-xs text-gray-500">{labelCondition(row.condition)}</span>
                  </td>
                  <td className="px-3 py-2 font-semibold">
                    {row.suggested_price_gbp == null ? '—' : formatGbp(Number(row.suggested_price_gbp))}
                  </td>
                  <td className="px-3 py-2">
                    {row.sell_online ? 'Send online' : 'Rail'}
                    <span className="block text-xs text-gray-500">
                      {row.online_value_gbp == null ? 'No live online price' : formatGbp(Number(row.online_value_gbp))}
                    </span>
                  </td>
                  <td className="px-3 py-2">{row.gift_aid ? row.donor_reference || 'Yes' : 'No'}</td>
                  <td className="px-3 py-2">
                    {row.sold_at ? (
                      <span className="text-gray-500">Sold</span>
                    ) : (
                      <span className="flex flex-col items-start gap-1">
                        <button type="button" className="text-[#1a3d2b] font-medium" onClick={() => void markRow(row, 'sold')}>
                          Mark sold
                        </button>
                        <button
                          type="button"
                          className="text-gray-600"
                          onClick={() => void markRow(row, row.hidden_from_public ? 'show' : 'hide')}
                        >
                          {row.hidden_from_public ? 'Show on public rail' : 'Hide from public'}
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </CharityShell>
  );
}

function num(value: number | null): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function labelCategory(value: string): string {
  return CATEGORY_LABELS[value as ShopCategory] ?? value;
}

function labelCondition(value: string): string {
  return CONDITION_LABELS[value as ShopCondition] ?? value;
}
