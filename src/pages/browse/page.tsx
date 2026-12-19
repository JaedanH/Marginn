import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { practiceListings } from '../../charity/marketplace';
import { publishedPracticeBundles } from '../../outfits/store';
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
import { Badge, CardSkeleton, EmptyState, PhotoFrame, PriceChip } from '../../components/ui/market';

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
    <div className="min-h-screen bg-paper">
      <Header />
      <main className="mx-auto max-w-6xl px-4 py-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">{channel === 'online' ? 'High value' : 'Live rail'}</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">{channel === 'online' ? 'Online listings' : 'What’s on charity shop rails today'}</h1>
        <p className="text-sm text-gray-600 mt-2 max-w-2xl">
          {channel === 'online'
            ? 'Pieces a shop chose to list after a high-value flag. The price is the shop’s asking price. Reserve to collect, or buy to have it posted. eBay cross-listing stays in the sandbox until that shop connects.'
            : 'These are the prices on the ticket, from shops that chose to list them. The online estimate and the send-online flag are not shown. Pieces are in the shop only and may already have sold.'}
        </p>

        {channel === 'rail' && source === 'practice' && (
          <p className="mt-4 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700">
            Practice rail on this browser. These cards are not a live charity listing. A shop’s public rail stays off until they opt in, and only after the database migration is applied.
          </p>
        )}

        {channel === 'rail' && (
        <form onSubmit={apply} className="mt-6 grid gap-3 rounded-card border border-brand-100 bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4">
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
            <button type="submit" className="btn-primary min-h-11 px-4">
              Show newest
            </button>
          </div>
          <p className="sm:col-span-2 lg:col-span-4 text-xs text-gray-500">
            Distance in miles is not available. Shops are not geocoded, so filter by town or postcode. No radius is being guessed.
          </p>
        </form>
        )}

        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          <Link to="/browse" className={`min-h-11 border-b-2 pb-1 ${channel === 'rail' ? 'border-brand-600 font-semibold text-brand-700' : 'border-transparent text-stone-500'}`}>Shop rail</Link>
          <Link to="/browse?channel=online" className={`min-h-11 border-b-2 pb-1 ${channel === 'online' ? 'border-brand-600 font-semibold text-brand-700' : 'border-transparent text-stone-500'}`}>Online / high value</Link>
          {user ? (
            <button type="button" onClick={() => void saveSearch()} className="font-semibold text-brand-700">
              Save this search
            </button>
          ) : (
            <Link to="/signup?next=/browse" className="text-gray-600">Sign in to save this search</Link>
          )}
          <Link to="/browse/saved" className="text-gray-600">Saved searches</Link>
          <Link to="/browse/outfits" className="font-semibold text-brand-700">Outfit builder</Link>
          <Link to="/reseller-pro" className="text-gray-600">Reseller Pro (placeholder)</Link>
        </div>

        {channel === 'online' && (
          <ul className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
            {practiceListings('listed').length === 0 && publishedPracticeBundles().length === 0 && (
              <EmptyState
                title="No high-value listings yet"
                body="A shop flags an item on the floor, then lists it. eBay cross-listing stays in the sandbox until that shop connects."
              />
            )}
            {publishedPracticeBundles().map((bundle) => (
              <li key={bundle.id}>
                <Link to="/browse/outfits" className="block h-full overflow-hidden rounded-card bg-white shadow-card">
                  <div className="relative aspect-[3/4] bg-brand-50">
                    <PhotoFrame src={bundle.coverPhotoUrls[0]} alt="" />
                    <div className="absolute left-3 top-3"><Badge>Outfit bundle</Badge></div>
                    <div className="absolute bottom-3 left-3"><PriceChip kind="online">Bundle £{bundle.bundlePriceGbp.toFixed(2)}</PriceChip></div>
                  </div>
                  <div className="p-3 sm:p-4">
                    <p className="font-semibold leading-snug">{bundle.title}</p>
                    <p className="mt-1 text-xs text-stone-500">{bundle.shopName} · {bundle.components.length} pieces</p>
                  </div>
                </Link>
              </li>
            ))}
            {practiceListings('listed').map((item) => (
              <li key={item.id}>
                <Link to={`/browse/listing/${item.id}`} className="block h-full overflow-hidden rounded-card bg-white shadow-card">
                  <div className="relative aspect-[3/4]">
                    <PhotoFrame alt="" />
                    <div className="absolute left-3 top-3"><Badge>High value</Badge></div>
                    <div className="absolute bottom-3 left-3"><PriceChip kind="online">Online £{item.priceGbp.toFixed(2)}</PriceChip></div>
                  </div>
                  <div className="p-3 sm:p-4">
                    <p className="font-semibold leading-snug">{item.title}</p>
                    <p className="mt-1 text-xs text-stone-500">{item.shopName} · {item.condition}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {channel === 'rail' && loading && (
          <ul className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4" aria-busy="true" aria-label="Loading the rail">
            {Array.from({ length: 6 }, (_, index) => <li key={index}><CardSkeleton /></li>)}
          </ul>
        )}
        {channel === 'rail' && !loading && items.length === 0 && (
          <div className="mt-6">
            <EmptyState
              title="Nothing is listed"
              body="Shops opt in from their shop settings. Sold, hidden, and items older than the shop’s window (14 days unless they change it) stay off this page."
            />
          </div>
        )}
        {channel === 'rail' && !loading && (
        <ul className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
          {items.map((item) => (
            <li key={item.id}>
              <Link to={`/browse/${item.id}`} className="block h-full overflow-hidden rounded-card bg-white shadow-card">
                <div className="relative aspect-[3/4] bg-brand-50">
                  <PhotoFrame src={item.imageUrl} alt="" />
                  {item.reserved && <div className="absolute left-3 top-3"><Badge>Reserve</Badge></div>}
                  <div className="absolute bottom-3 left-3"><PriceChip kind="rail">Rail {formatGbp(item.railPriceGbp)}</PriceChip></div>
                </div>
                <div className="p-3 sm:p-4">
                  <p className="font-semibold leading-snug">{railTitle(item)}</p>
                  <p className="mt-1 text-xs text-stone-500">
                    {CONDITION_LABELS[item.condition as ShopCondition] ?? item.condition}
                    {item.sizeLabel ? ` · ${item.sizeLabel}` : ''}
                  </p>
                  <p className="mt-2 text-sm text-stone-700">{item.shopName}{item.town ? ` · ${item.town}` : ''}</p>
                  <p className="mt-1 text-xs text-stone-500">{scannedAgo(item.createdAt)}</p>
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
