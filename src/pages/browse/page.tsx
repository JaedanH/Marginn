import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { practiceListings } from '../../charity/marketplace';
import Header from '../../components/feature/Header';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  SHOP_CATEGORIES,
  formatGbp,
  type ShopCategory,
  type ShopCondition,
} from '../../charity/pricingGuide';
import {
  EMPTY_RAIL_FILTERS,
  loadPublicRail,
  railTitle,
  scannedAgo,
  type PublicRailItem,
  type RailFilters,
} from '../../charity/publicRail';
import { errorText, saveResellerSearch } from '../../charity/api';

export default function BrowsePage() {
  const [params, setParams] = useSearchParams();
  const channel = params.get('channel') === 'online' ? 'online' : 'rail';
  const { user } = useAuth();
  const { showToast } = useToast();
  const [filters, setFilters] = useState<RailFilters>(() => filtersFromParams(params));
  const [items, setItems] = useState<PublicRailItem[]>([]);
  const [source, setSource] = useState<'shop' | 'practice'>('shop');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadPublicRail(filters)
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setSource(result.source);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters]);

  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    const next = new URLSearchParams();
    (Object.keys(filters) as Array<keyof RailFilters>).forEach((key) => {
      if (filters[key]) next.set(key, filters[key]);
    });
    if (channel === 'online') next.set('channel', 'online');
    setParams(next);
    setFilters({ ...filters });
  };

  const saveSearch = async () => {
    if (!user) return;
    try {
      await saveResellerSearch(filters);
      showToast('Search saved on this account. Alerts are not sent.', 'success');
    } catch (err) {
      showToast(errorText(err), 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f4f0]">
      <Header />
      <main className="max-w-6xl mx-auto px-4 py-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#1a3d2b]">{channel === 'online' ? 'High value' : 'Live rail'}</p>
        <h1 className="text-3xl font-bold mt-1">{channel === 'online' ? 'Online listings' : 'What’s on charity shop rails today'}</h1>
        <p className="text-sm text-gray-600 mt-2 max-w-2xl">
          {channel === 'online'
            ? 'Pieces a shop chose to list after a high-value flag. The price is the shop’s asking price. Reserve to collect, or buy to have it posted. eBay cross-listing stays in the sandbox until that shop connects.'
            : 'These are the prices on the ticket, from shops that chose to list them. The online estimate and the send-online flag are not shown. Pieces are in the shop only and may already have sold.'}
        </p>

        {channel === 'rail' && source === 'practice' && (
          <p className="mt-4 text-sm bg-amber-50 border border-amber-200 text-amber-950 rounded-lg px-4 py-3">
            Practice rail on this browser. These cards are not a live charity listing. A shop’s public rail stays off until they opt in, and only after the database migration is applied.
          </p>
        )}

        {channel === 'rail' && (
        <form onSubmit={apply} className="mt-6 bg-white border border-gray-200 rounded-xl p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Town" value={filters.town} onChange={(town) => setFilters({ ...filters, town })} />
          <Field label="Postcode" value={filters.postcode} onChange={(postcode) => setFilters({ ...filters, postcode })} />
          <label className="text-sm font-medium">
            Category
            <select
              className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2 bg-white"
              value={filters.category}
              onChange={(event) => setFilters({ ...filters, category: event.target.value })}
            >
              <option value="">Any</option>
              {SHOP_CATEGORIES.map((key) => (
                <option key={key} value={key}>{CATEGORY_LABELS[key]}</option>
              ))}
            </select>
          </label>
          <Field label="Size" value={filters.size} onChange={(size) => setFilters({ ...filters, size })} />
          <Field label="Brand" value={filters.brand} onChange={(brand) => setFilters({ ...filters, brand })} />
          <Field label="Min £" value={filters.minPrice} onChange={(minPrice) => setFilters({ ...filters, minPrice })} />
          <Field label="Max £" value={filters.maxPrice} onChange={(maxPrice) => setFilters({ ...filters, maxPrice })} />
          <div className="flex items-end">
            <button type="submit" className="bg-[#1a3d2b] text-white text-sm font-semibold px-4 py-2 rounded-md">
              Show newest
            </button>
          </div>
          <p className="sm:col-span-2 lg:col-span-4 text-xs text-gray-500">
            Distance in miles is not available. Shops are not geocoded, so filter by town or postcode. No radius is being guessed.
          </p>
        </form>
        )}

        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          <Link to="/browse" className={`pb-1 ${channel === 'rail' ? 'font-semibold text-[#1a3d2b] border-b-2 border-[#1a3d2b]' : 'text-gray-500'}`}>Shop rail</Link>
          <Link to="/browse?channel=online" className={`pb-1 ${channel === 'online' ? 'font-semibold text-[#1a3d2b] border-b-2 border-[#1a3d2b]' : 'text-gray-500'}`}>Online / high value</Link>
          {user ? (
            <button type="button" onClick={() => void saveSearch()} className="font-semibold text-[#1a3d2b]">
              Save this search
            </button>
          ) : (
            <Link to="/signup?next=/browse" className="text-gray-600">Sign in to save this search</Link>
          )}
          <Link to="/browse/saved" className="text-gray-600">Saved searches</Link>
          <Link to="/reseller-pro" className="text-gray-600">Reseller Pro (placeholder)</Link>
        </div>

        {channel === 'online' && (
          <ul className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {practiceListings('listed').length === 0 && (
              <li className="bg-white border border-gray-200 rounded-xl p-6 text-sm text-gray-600">
                No high-value listings yet. A shop flags an item on the floor, then lists it. eBay cross-listing stays in the sandbox until that shop connects.
              </li>
            )}
            {practiceListings('listed').map((item) => (
              <li key={item.id}>
                <Link to={`/browse/listing/${item.id}`} className="block bg-white border border-gray-200 rounded-xl p-4 h-full">
                  <p className="text-xs uppercase tracking-widest text-[#1a3d2b]">Online</p>
                  <p className="font-semibold mt-1">{item.title}</p>
                  <p className="text-2xl font-bold mt-2">£{item.priceGbp.toFixed(2)}</p>
                  <p className="text-xs text-gray-500 mt-1">{item.shopName} · {item.condition}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {channel === 'rail' && loading && <p className="mt-8 text-sm text-gray-500">Loading the rail…</p>}
        {channel === 'rail' && !loading && items.length === 0 && (
          <p className="mt-8 bg-white border border-gray-200 rounded-xl p-6 text-sm text-gray-600">
            Nothing is listed. Shops opt in from their shop settings. Sold, hidden, and items older than the shop’s window (14 days unless they change it) stay off this page.
          </p>
        )}
        {channel === 'rail' && (
        <ul className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <li key={item.id}>
              <Link to={`/browse/${item.id}`} className="block bg-white border border-gray-200 rounded-xl overflow-hidden h-full">
                <div className="h-36 bg-gray-100 flex items-center justify-center text-gray-400 text-sm">
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    'No photo from the scan'
                  )}
                </div>
                <div className="p-4">
                  <p className="font-semibold">{railTitle(item)}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {CONDITION_LABELS[item.condition as ShopCondition] ?? item.condition}
                    {item.sizeLabel ? ` · ${item.sizeLabel}` : ''}
                  </p>
                  <p className="text-2xl font-bold mt-2">{formatGbp(item.railPriceGbp)}</p>
                  <p className="text-xs text-gray-500">Rail price {item.reserved ? '· Reserved' : ''}</p>
                  <p className="text-sm mt-2">{item.shopName}{item.town ? ` · ${item.town}` : ''}</p>
                  <p className="text-xs text-gray-500 mt-1">{scannedAgo(item.createdAt)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        )}
      </main>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <input
        className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function filtersFromParams(params: URLSearchParams): RailFilters {
  const next = { ...EMPTY_RAIL_FILTERS };
  (Object.keys(next) as Array<keyof RailFilters>).forEach((key) => {
    next[key] = params.get(key) ?? '';
  });
  return next;
}
