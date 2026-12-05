import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import CharityShell from './CharityShell';
import PriceTickets, { type PriceTicket } from './PriceTickets';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { edgeFunctionAuthHeaders } from '../../supabaseClient';
import { supabaseFunctionUrl } from '../../lib/supabaseFunctions';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { adviseCharityPrice } from '../../charity/priceAdvice';
import { identifyCharityItem, type IdentificationSource } from '../../charity/identifyItem';
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  SHOP_CATEGORIES,
  SHOP_CONDITIONS,
  formatGbp,
  formatGbpPence,
  giftAidClaimGbp,
  type ShopCategory,
  type ShopCondition,
} from '../../charity/pricingGuide';
import { endSession, errorText, savePricedItem, startSession } from '../../charity/api';
import { downloadCsv, pricedItemsToCsv } from '../../charity/csv';
import { loadPractice, updatePractice, type PracticeItem } from '../../charity/practiceStore';

interface BagItem extends PriceTicket {
  low: number | null;
  high: number | null;
  onlineValueGbp: number | null;
  priceSource: 'shop_band' | 'unavailable';
  identificationSource: IdentificationSource;
  createdAt: string;
}

export default function FloorPage() {
  const workspace = useCharityWorkspace();
  const { user, session, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [category, setCategory] = useState<ShopCategory | ''>('');
  const [condition, setCondition] = useState<ShopCondition | ''>('');
  const [brand, setBrand] = useState('');
  const [style, setStyle] = useState('');
  const [giftAid, setGiftAid] = useState(false);
  const [donorReference, setDonorReference] = useState('');
  const [liveValue, setLiveValue] = useState<number | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [photoWasRead, setPhotoWasRead] = useState(false);
  const [idNote, setIdNote] = useState('Photograph the donation, confirm what it is, print the ticket, then the next item.');
  const [identifying, setIdentifying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bag, setBag] = useState<BagItem[]>([]);
  const [sessionLabel, setSessionLabel] = useState('This bag');
  const [remoteSessionId, setRemoteSessionId] = useState<string | null>(null);
  const [practiceShopName, setPracticeShopName] = useState('Practice shop');
  const [printJob, setPrintJob] = useState<PriceTicket[] | null>(null);

  useEffect(() => {
    if (workspace.mode === 'practice' || workspace.mode === 'offline') {
      const stored = loadPractice();
      setSessionLabel(stored.sessionLabel);
      setPracticeShopName(stored.shops.find((shop) => shop.id === stored.activeShopId)?.name ?? 'Practice shop');
      setBag(stored.items.filter((item) => item.shopId === stored.activeShopId).map(toBagItem));
    }
  }, [workspace.mode]);

  useEffect(() => {
    if (!printJob?.length) return;
    window.print();
    setPrintJob(null);
  }, [printJob]);

  useEffect(() => {
    const paymentSuccess = searchParams.get('payment_success');
    const sessionId = searchParams.get('session_id');
    const plan = searchParams.get('plan');
    if (paymentSuccess !== '1' || !sessionId) return;
    navigate('/shop', { replace: true });

    const verify = async () => {
      try {
        const headers = await edgeFunctionAuthHeaders({ session });
        const res = await fetch(supabaseFunctionUrl('stripe-success'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ session_id: sessionId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'Payment verification failed');
        await refreshProfile();
        await workspace.refresh();
        showToast(plan === 'charity_shop' ? 'Shop plan is active' : 'Plan activated', 'success');
      } catch (err) {
        showToast(errorText(err), 'error');
      }
    };
    void verify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const advice = useMemo(
    () => adviseCharityPrice({ category, condition, brand, liveOnlineValueGbp: liveValue }),
    [category, condition, brand, liveValue],
  );

  const source: IdentificationSource = photoWasRead ? 'analyse-item' : category ? 'staff' : 'unavailable';
  const ready = Boolean(category && condition && advice.priceSource === 'shop_band');
  const claim = giftAid ? giftAidClaimGbp(advice.suggestedPriceGbp) : null;
  const shopName = workspace.mode === 'remote' ? (workspace.activeShop?.name ?? 'Your shop') : practiceShopName;

  const currentTicket = (): PriceTicket | null => {
    if (!category || !condition) return null;
    return {
      id: 'current',
      category,
      brand: brand.trim(),
      style: style.trim(),
      condition,
      price: advice.suggestedPriceGbp,
      sendOnline: advice.sellOnline,
      giftAid,
      donorReference: donorReference.trim(),
    };
  };

  const onFile = (next: File | null) => {
    if (!next) return;
    if (!next.type.startsWith('image/')) {
      showToast('Choose a photo', 'error');
      return;
    }
    if (next.size > 10 * 1024 * 1024) {
      showToast('Photo must be under 10MB', 'error');
      return;
    }
    setFile(next);
    setPhotoWasRead(false);
    setLiveValue(null);
    setImageUrl(null);
    setIdNote('Photo ready. Confirm the category and condition. Change anything that looks wrong.');
    const reader = new FileReader();
    reader.onload = () => setPreview(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(next);
  };

  const identify = async () => {
    if (!file) return;
    setIdentifying(true);
    const result = await identifyCharityItem({ file, session: session ?? null, userId: user?.id ?? null });
    setIdentifying(false);
    setIdNote(result.note);
    if (result.status === 'unavailable') {
      setPhotoWasRead(false);
      setLiveValue(null);
      return;
    }
    setPhotoWasRead(true);
    if (result.category) setCategory(result.category);
    if (result.condition) setCondition(result.condition);
    if (result.brand) setBrand(result.brand);
    if (result.style) setStyle(result.style);
    setLiveValue(result.liveOnlineValueGbp);
    setImageUrl(result.imageUrl);
  };

  const resetItem = () => {
    setFile(null);
    setPreview(null);
    setCategory('');
    setCondition('');
    setBrand('');
    setStyle('');
    setGiftAid(false);
    setDonorReference('');
    setLiveValue(null);
    setImageUrl(null);
    setPhotoWasRead(false);
    setIdNote('Next item. Photo, confirm, print.');
    if (fileRef.current) fileRef.current.value = '';
  };

  const addToBag = async () => {
    if (!category || !condition || advice.priceSource !== 'shop_band') {
      showToast('Confirm a category and condition first', 'error');
      return;
    }
    setSaving(true);
    const local: BagItem = {
      id: crypto.randomUUID(),
      category,
      brand: brand.trim(),
      style: style.trim(),
      condition,
      price: advice.suggestedPriceGbp,
      low: advice.lowGbp,
      high: advice.highGbp,
      sendOnline: advice.sellOnline,
      giftAid,
      donorReference: donorReference.trim(),
      onlineValueGbp: advice.onlineValueGbp,
      priceSource: advice.priceSource,
      identificationSource: source,
      createdAt: new Date().toISOString(),
    };

    try {
      if (workspace.mode === 'remote' && workspace.activeShop && workspace.organisation && user) {
        let sessionId = remoteSessionId;
        if (!sessionId) {
          sessionId = await startSession({
            organisationId: workspace.organisation.id,
            shopId: workspace.activeShop.id,
            userId: user.id,
            label: sessionLabel,
          });
          setRemoteSessionId(sessionId);
        }
        local.id = await savePricedItem({
          organisationId: workspace.organisation.id,
          shopId: workspace.activeShop.id,
          sessionId,
          userId: user.id,
          category,
          brand: local.brand,
          style: local.style,
          condition,
          suggestedPriceGbp: advice.suggestedPriceGbp,
          lowGbp: advice.lowGbp,
          highGbp: advice.highGbp,
          priceSource: advice.priceSource,
          sellOnline: advice.sellOnline,
          onlineReason: advice.onlineReason,
          onlineValueGbp: advice.onlineValueGbp,
          onlineValueSource: advice.onlineValueSource,
          identificationSource: source,
          giftAid,
          donorReference,
          imageUrl,
        });
        setBag((current) => [local, ...current]);
      } else {
        const stored = updatePractice((state) => {
          state.sessionLabel = sessionLabel;
          state.items.unshift({
            id: local.id,
            shopId: state.activeShopId,
            category,
            brand: local.brand,
            style: local.style,
            condition,
            suggestedPriceGbp: advice.suggestedPriceGbp,
            lowGbp: advice.lowGbp,
            highGbp: advice.highGbp,
            priceSource: advice.priceSource,
            sellOnline: advice.sellOnline,
            onlineReason: advice.onlineReason,
            onlineValueGbp: advice.onlineValueGbp,
            onlineValueSource: advice.onlineValueSource,
            identificationSource: source,
            giftAid,
            donorReference: donorReference.trim(),
            createdAt: local.createdAt,
          });
        });
        setBag(stored.items.filter((item) => item.shopId === stored.activeShopId).map(toBagItem));
      }
      resetItem();
    } catch (err) {
      showToast(errorText(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const newBag = async () => {
    if (workspace.mode === 'remote' && remoteSessionId) {
      try {
        await endSession(remoteSessionId);
      } catch (err) {
        showToast(errorText(err), 'error');
      }
    }
    setRemoteSessionId(null);
    setBag([]);
    if (workspace.mode !== 'remote') {
      updatePractice((state) => {
        state.items = state.items.filter((item) => item.shopId !== state.activeShopId);
        state.sessionLabel = 'This bag';
      });
    }
    setSessionLabel('This bag');
    resetItem();
  };

  const exportBag = () => {
    if (bag.length === 0) {
      showToast('Price an item before exporting', 'error');
      return;
    }
    const csv = pricedItemsToCsv(
      bag.map((item) => ({
        createdAt: item.createdAt,
        shop: shopName,
        category: CATEGORY_LABELS[item.category],
        brand: item.brand,
        style: item.style,
        condition: CONDITION_LABELS[item.condition],
        railPriceGbp: item.price,
        lowGbp: item.low,
        highGbp: item.high,
        sendOnline: item.sendOnline,
        onlineValueGbp: item.onlineValueGbp,
        giftAid: item.giftAid,
        donorReference: item.donorReference,
        priceSource: item.priceSource,
        identificationSource: item.identificationSource,
      })),
    );
    downloadCsv(`marginn-${sessionLabel.replace(/\s+/g, '-').toLowerCase()}.csv`, csv);
  };

  const railTotal = bag.reduce((sum, item) => sum + (item.price ?? 0), 0);
  const onlineCount = bag.filter((item) => item.sendOnline).length;

  return (
    <CharityShell notice={workspace.notice}>
      <PriceTickets tickets={printJob ?? []} shopName={shopName} />
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#1a3d2b] font-semibold">Pricing floor</p>
          <h1 className="text-2xl font-bold mt-1">{shopName}</h1>
          <p className="text-sm text-gray-600 mt-1">Photo, confirm, print, next item. One shift is enough to learn it.</p>
        </div>
        {workspace.mode === 'setup' && (
          <Link to="/shop/setup" className="bg-[#1a3d2b] text-white text-sm font-semibold px-4 py-2 rounded-md">
            Set up this charity
          </Link>
        )}
        {workspace.mode === 'remote' && workspace.shops.length > 1 && (
          <label className="text-sm text-gray-600">
            Shop
            <select
              className="ml-2 border border-gray-300 rounded-md px-2 py-1.5 bg-white"
              value={workspace.activeShop?.id ?? ''}
              onChange={(event) => {
                workspace.setActiveShopId(event.target.value);
                setBag([]);
                setRemoteSessionId(null);
              }}
            >
              {workspace.shops.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <ol className="flex flex-wrap gap-2 mb-5 text-xs font-semibold uppercase tracking-wide text-gray-500">
        <li className="bg-white border border-gray-200 rounded-full px-3 py-1">1 Photo</li>
        <li className="bg-white border border-gray-200 rounded-full px-3 py-1">2 Confirm</li>
        <li className="bg-white border border-gray-200 rounded-full px-3 py-1">3 Print</li>
        <li className="bg-white border border-gray-200 rounded-full px-3 py-1">4 Next item</li>
      </ol>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6">
        <section className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6">
          <div
            role="button"
            tabIndex={0}
            className="border-2 border-dashed border-gray-300 rounded-xl p-4 text-center cursor-pointer bg-gray-50"
            onClick={() => fileRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                fileRef.current?.click();
              }
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              onFile(event.dataTransfer.files[0] ?? null);
            }}
          >
            {preview ? (
              <img src={preview} alt="Donation to price" className="max-h-52 mx-auto rounded-lg object-contain" />
            ) : (
              <div className="py-8">
                <i className="ri-camera-line text-3xl text-gray-400" />
                <p className="mt-2 text-sm text-gray-600">Take a photo. You can also skip it and choose the category.</p>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(event) => onFile(event.target.files?.[0] ?? null)}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void identify()}
              disabled={!file || identifying}
              className="border border-[#1a3d2b] text-[#1a3d2b] text-sm font-semibold px-4 py-2 rounded-md disabled:opacity-50"
            >
              {identifying ? 'Reading photo…' : 'Read the photo'}
            </button>
            <span className="text-xs text-gray-500">{photoWasRead ? 'Read from the photo — confirm it' : 'Not read from a photo yet'}</span>
          </div>
          <p className="mt-2 text-sm text-gray-600">{idNote}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            <label className="text-sm font-medium">
              Category
              <select
                className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2.5 bg-white text-base"
                value={category}
                onChange={(event) => setCategory(event.target.value as ShopCategory | '')}
              >
                <option value="">Choose</option>
                {SHOP_CATEGORIES.map((key) => (
                  <option key={key} value={key}>
                    {CATEGORY_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Condition
              <select
                className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2.5 bg-white text-base"
                value={condition}
                onChange={(event) => setCondition(event.target.value as ShopCondition | '')}
              >
                <option value="">Choose</option>
                {SHOP_CONDITIONS.map((key) => (
                  <option key={key} value={key}>
                    {CONDITION_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Brand
              <input
                className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2.5"
                value={brand}
                onChange={(event) => setBrand(event.target.value)}
                placeholder="Leave blank if unclear"
              />
            </label>
            <label className="text-sm font-medium">
              Style
              <input
                className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2.5"
                value={style}
                onChange={(event) => setStyle(event.target.value)}
                placeholder="Optional"
              />
            </label>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#1a3d2b] text-white p-4">
              <p className="text-xs uppercase tracking-widest text-white/70">Rail price · about 2 weeks</p>
              <p className="text-4xl font-bold mt-1">{advice.suggestedPriceGbp == null ? '—' : formatGbp(advice.suggestedPriceGbp)}</p>
              <p className="text-sm text-white/80 mt-1">
                {advice.lowGbp != null && advice.highGbp != null
                  ? `Range ${formatGbp(advice.lowGbp)} – ${formatGbp(advice.highGbp)}`
                  : 'Confirm category and condition'}
              </p>
            </div>
            <div className="rounded-xl border border-gray-200 p-4">
              <p className="text-xs uppercase tracking-widest text-gray-500">Estimated online price</p>
              <p className="text-3xl font-bold mt-1">
                {advice.onlineValueGbp == null ? 'Not available' : formatGbp(advice.onlineValueGbp)}
              </p>
              <p className="text-xs text-gray-500 mt-2">Separate from the rail price. Blank when no sold listings came back. Marginn does not list the item online.</p>
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-2">{advice.priceGuideLabel}</p>

          {advice.sellOnline && (
            <div className="mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4">
              <p className="font-bold text-amber-950">Send online</p>
              <p className="text-sm text-amber-950 mt-1">{advice.onlineNote}</p>
            </div>
          )}
          {!advice.sellOnline && <p className="mt-3 text-sm text-gray-600">{advice.onlineNote}</p>}

          <div className="mt-4 rounded-xl bg-gray-50 border border-gray-200 p-4">
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={giftAid}
                onChange={(event) => setGiftAid(event.target.checked)}
              />
              <span>
                <span className="font-semibold">Gift Aid</span>
                <span className="block text-gray-600">
                  Optional. Eligible donations let the charity claim 25p per £1. This does not change the rail price.
                </span>
              </span>
            </label>
            {giftAid && (
              <div className="mt-3">
                <label className="text-sm font-medium block">
                  Donor reference
                  <input
                    className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2"
                    value={donorReference}
                    maxLength={80}
                    onChange={(event) => setDonorReference(event.target.value)}
                    placeholder="Envelope or donor number, if you have one"
                  />
                </label>
                <p className="text-sm text-gray-700 mt-2">
                  {claim == null
                    ? 'Confirm a rail price to see the Gift Aid claim.'
                    : `If this donation is eligible, the claim is ${formatGbpPence(claim)} (25p per £1 of the rail price). The shop confirms eligibility.`}
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!ready}
              onClick={() => {
                const ticket = currentTicket();
                if (ticket) setPrintJob([ticket]);
              }}
              className="border border-black text-black font-semibold py-3 rounded-md disabled:opacity-40"
            >
              Print ticket
            </button>
            <button
              type="button"
              onClick={() => void addToBag()}
              disabled={saving || !ready}
              className="bg-black text-white font-semibold py-3 rounded-md disabled:opacity-40"
            >
              {saving ? 'Saving…' : 'Next item'}
            </button>
          </div>
        </section>

        <aside className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 h-fit lg:sticky lg:top-24">
          <label className="text-sm font-medium block">
            Bag name
            <input
              className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2"
              value={sessionLabel}
              onChange={(event) => setSessionLabel(event.target.value)}
            />
          </label>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-xl font-bold">{bag.length}</p>
              <p className="text-xs text-gray-500">Items</p>
            </div>
            <div>
              <p className="text-xl font-bold">{formatGbp(railTotal)}</p>
              <p className="text-xs text-gray-500">Rail total</p>
            </div>
            <div>
              <p className="text-xl font-bold">{onlineCount}</p>
              <p className="text-xs text-gray-500">Send online</p>
            </div>
          </div>
          <ul className="mt-4 divide-y divide-gray-100 max-h-80 overflow-auto">
            {bag.length === 0 && <li className="py-6 text-sm text-gray-500">Nothing priced in this bag yet.</li>}
            {bag.map((item) => (
              <li key={item.id} className="py-3">
                <div className="flex justify-between gap-3">
                  <div>
                    <p className="font-medium text-sm">
                      {CATEGORY_LABELS[item.category]}
                      {item.brand ? ` · ${item.brand}` : ''}
                    </p>
                    <p className="text-xs text-gray-500">
                      {CONDITION_LABELS[item.condition]}
                      {item.giftAid ? ' · Gift Aid' : ''}
                    </p>
                  </div>
                  <p className="font-semibold text-sm">{item.price == null ? '—' : formatGbp(item.price)}</p>
                </div>
                {item.sendOnline && (
                  <p className="text-xs font-semibold text-amber-800 mt-1">
                    Send online{item.onlineValueGbp != null ? ` · ${formatGbp(item.onlineValueGbp)} online` : ' · online price not available'}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-4 grid gap-2">
            <button
              type="button"
              disabled={bag.length === 0}
              onClick={() => setPrintJob(bag.map((item) => ({ ...item })))}
              className="w-full border border-gray-300 rounded-md py-2 text-sm font-medium disabled:opacity-40"
            >
              Print tickets for this bag
            </button>
            <button
              type="button"
              disabled={bag.length === 0}
              onClick={exportBag}
              className="w-full border border-gray-300 rounded-md py-2 text-sm font-medium disabled:opacity-40"
            >
              Download CSV for the till
            </button>
            <button type="button" onClick={() => void newBag()} className="w-full border border-gray-300 rounded-md py-2 text-sm font-medium">
              Start a new bag
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-3">
            The CSV is for tills you already use, such as Cybertill, Kudos, or Tengo. Marginn does not take payment.
          </p>
        </aside>
      </div>
    </CharityShell>
  );
}

function toBagItem(item: PracticeItem): BagItem {
  return {
    id: item.id,
    category: item.category,
    brand: item.brand,
    style: item.style,
    condition: item.condition,
    price: item.suggestedPriceGbp,
    low: item.lowGbp,
    high: item.highGbp,
    sendOnline: item.sellOnline,
    giftAid: item.giftAid ?? false,
    donorReference: item.donorReference ?? '',
    onlineValueGbp: item.onlineValueGbp,
    priceSource: item.priceSource,
    identificationSource: item.identificationSource,
    createdAt: item.createdAt,
  };
}
