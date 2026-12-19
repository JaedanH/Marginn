import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, ScanBarcode } from 'lucide-react';
import CharityShell from './CharityShell';
import BarcodeScanPanel from './BarcodeScanPanel';
import PriceTickets, { type PriceTicket } from './PriceTickets';
import TillCheck from './TillCheck';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { edgeFunctionAuthHeaders } from '../../supabaseClient';
import { supabaseFunctionUrl } from '../../lib/supabaseFunctions';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { identifyPhotos } from '../../charity/scan/pipeline';
import { fetchEbayActiveMedian } from '../../charity/scan/ebayBrowse';
import { quotePrice } from '../../charity/scan/pricing';
import { BRAND_ACCEPT_CONFIDENCE } from '../../charity/scan/parseLabel';
import { shopPricingQuery } from '../../../supabase/functions/_shared/brandSearchQuery.ts';
import BrandCheckPrompt from '../../components/feature/BrandCheckPrompt';
import { LOW_CONFIDENCE } from '../../charity/scan/types';
import type { ScanPhoto } from '../../charity/scan/types';
import GuidedCapture from './GuidedCapture';
import ListOnlinePanel from './ListOnlinePanel';
import StudioPhoto from './StudioPhoto';
import { useStudioPhoto } from './useStudioPhoto';
import { readShopDesk, writeShopDesk } from '../../charity/shopSettings';
import type { IdentificationSource } from '../../charity/identifyItem';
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
import { resolveBrandAndStyle } from '../../charity/brandStyle';
import type { OnlineReason, OnlineValueSource } from '../../charity/priceAdvice';
import type { MediaRailDraft } from '../../charity/scan/mediaPricing';
import { downloadCsv, pricedItemsToCsv } from '../../charity/csv';
import { loadPractice, updatePractice, type PracticeItem } from '../../charity/practiceStore';
import ListingHomePanel from '../listings/ListingHomePanel';

interface BagItem extends PriceTicket {
  low: number | null;
  high: number | null;
  onlineValueGbp: number | null;
  /** seed = brand-tier table. ebay-active = Browse API asking prices. */
  onlineOrigin: 'seed' | 'ebay-active' | 'unavailable';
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

  const [captureKey, setCaptureKey] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [category, setCategory] = useState<ShopCategory | ''>('');
  const [condition, setCondition] = useState<ShopCondition | ''>('');
  const [brand, setBrand] = useState('');
  const [productLine, setProductLine] = useState('');
  const [style, setStyle] = useState('');
  const [pricingPhase, setPricingPhase] = useState<'label' | 'ebay' | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [sizeLabel, setSizeLabel] = useState('');
  const [giftAid, setGiftAid] = useState(false);
  const [donorOptIn, setDonorOptIn] = useState(false);
  const [donorReference, setDonorReference] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [photoWasRead, setPhotoWasRead] = useState(false);
  const [idNote, setIdNote] = useState('Photograph the front, the brand label, and the care label. Then confirm anything highlighted.');
  const [conf, setConf] = useState<Record<string, number>>({});
  const [rawOcr, setRawOcr] = useState('');
  const [ebayMedian, setEbayMedian] = useState<number | null>(null);
  const [ebayLow, setEbayLow] = useState<number | null>(null);
  const [ebayHigh, setEbayHigh] = useState<number | null>(null);
  const [ebayEstimatedSold, setEbayEstimatedSold] = useState(false);
  const [ebayCount, setEbayCount] = useState(0);
  const [railRatio, setRailRatio] = useState(0.4);
  const [sendThreshold, setSendThreshold] = useState(25);
  const [identifying, setIdentifying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bag, setBag] = useState<BagItem[]>([]);
  const [sessionLabel, setSessionLabel] = useState('This bag');
  const [remoteSessionId, setRemoteSessionId] = useState<string | null>(null);
  const [practiceShopName, setPracticeShopName] = useState('Practice shop');
  const [printJob, setPrintJob] = useState<PriceTicket[] | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [inputMode, setInputMode] = useState<'photo' | 'barcode'>('photo');
  const [autoList, setAutoList] = useState(false);
  const libraryRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<string | null>(null);
  const photo = useStudioPhoto(preview);

  useEffect(() => {
    const id = workspace.mode === 'remote' && workspace.activeShop?.id
      ? workspace.activeShop.id
      : (loadPractice().activeShopId || 'practice-shop');
    setAutoList(readShopDesk(id).autoListHighValue);
  }, [workspace.mode, workspace.activeShop?.id]);

  useEffect(() => {
    if (workspace.mode === 'practice' || workspace.mode === 'offline') {
      const stored = loadPractice();
      setSessionLabel(stored.sessionLabel);
      const practiceShop = stored.shops.find((shop) => shop.id === stored.activeShopId);
      setPracticeShopName(practiceShop?.name ?? 'Practice shop');
      setRailRatio(practiceShop?.railRatio ?? 0.4);
      setSendThreshold(practiceShop?.sendOnlineThresholdGbp ?? 25);
      setBag(stored.items.filter((item) => item.shopId === stored.activeShopId).map(toBagItem));
    }
  }, [workspace.mode]);

  useEffect(() => {
    if (!printJob?.length) return;
    window.print();
    setPrintJob(null);
  }, [printJob]);

  useEffect(() => {
    if (!identifying && pricingPhase == null) {
      setWaitSeconds(0);
      return;
    }
    const id = window.setInterval(() => setWaitSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(id);
  }, [identifying, pricingPhase]);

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

  const quote = useMemo(
    () => quotePrice({
      category,
      condition,
      brand,
      brandConfirmed: brand.trim().length > 0 && (conf.brand ?? 0) >= BRAND_ACCEPT_CONFIDENCE,
      ebayActiveMedianGbp: ebayMedian,
      ebayLowGbp: ebayLow,
      ebayHighGbp: ebayHigh,
      ebayEstimatedSold,
      ebayCount,
      railRatio: workspace.activeShop?.rail_ratio ?? railRatio,
      sendOnlineThresholdGbp: workspace.activeShop?.send_online_threshold_gbp ?? sendThreshold,
    }),
    [category, condition, brand, conf.brand, ebayMedian, ebayLow, ebayHigh, ebayEstimatedSold, ebayCount, railRatio, sendThreshold, workspace.activeShop],
  );
  const advice = {
    suggestedPriceGbp: quote.railGbp,
    lowGbp: quote.railGbp,
    highGbp: quote.premiumGbp,
    priceSource: quote.railGbp == null ? 'unavailable' as const : 'shop_band' as const,
    priceGuideLabel: quote.label,
    sellOnline: quote.sendOnline,
    onlineReason: quote.sendOnline ? 'live_value' as const : null,
    onlineValueGbp: quote.onlineValueGbp,
    onlineValueSource: quote.onlineOrigin === 'ebay-active' ? 'live' as const : 'unavailable' as const,
    onlineNote: quote.label,
  };

  const source: IdentificationSource = photoWasRead ? 'analyse-item' : category ? 'staff' : 'unavailable';
  const ready = Boolean(category && condition && advice.priceSource === 'shop_band');
  const claim = giftAid ? giftAidClaimGbp(advice.suggestedPriceGbp) : null;
  const shopName = workspace.mode === 'remote' ? (workspace.activeShop?.name ?? 'Your shop') : practiceShopName;

  const currentTicket = (): PriceTicket | null => {
    if (!category || !condition) return null;
    return {
      id: 'current',
      category,
      brand: resolveBrandAndStyle(brand, style).brand,
      style: resolveBrandAndStyle(brand, style).style,
      condition,
      price: advice.suggestedPriceGbp,
      sendOnline: advice.sellOnline,
      giftAid,
      donorReference: donorReference.trim(),
    };
  };

  const loadEbayPrice = async (input: {
    brand: string;
    brandConfirmed: boolean;
    productLine: string;
    category: ShopCategory | '';
    style: string;
    material: string;
    note: string;
  }) => {
    setPricingPhase('ebay');
    setEbayMedian(null);
    setEbayLow(null);
    setEbayHigh(null);
    setEbayEstimatedSold(false);
    setEbayCount(0);
    setIdNote(`${input.note} A seed rail price is shown while eBay UK asking prices are checked.`.trim());
    try {
      const query = shopPricingQuery({
        brand: input.brand,
        brandConfirmed: input.brandConfirmed,
        productLine: input.productLine,
        categoryLabel: input.category ? CATEGORY_LABELS[input.category] : '',
        style: input.style,
        material: input.material,
      });
      const ebay = await fetchEbayActiveMedian(query);
      setEbayMedian(ebay.medianGbp);
      setEbayLow(ebay.lowGbp);
      setEbayHigh(ebay.highGbp);
      setEbayEstimatedSold(ebay.estimatedSold);
      setEbayCount(ebay.count);
      setIdNote(`${input.note} ${ebay.note}`.trim());
    } catch (err) {
      setIdNote(err instanceof Error ? err.message : 'eBay UK prices were not reached. The seed rail price is still shown.');
    } finally {
      setPricingPhase(null);
    }
  };

  const identify = async (shots: ScanPhoto[], clip = false) => {
    setIdentifying(true);
    setPricingPhase('label');
    setIdNote('Reading the label. The rail price will show as soon as the category is known.');
    try {
      const result = await identifyPhotos(shots, { clip });
      setPhotoWasRead(true);
      if (result.category.value) setCategory(result.category.value);
      if (result.condition.value) setCondition(result.condition.value);
      const hinted = brand.trim();
      const staffAlreadyConfirmed = (conf.brand ?? 0) >= BRAND_ACCEPT_CONFIDENCE;
      const mapped = resolveBrandAndStyle(result.brand.value || hinted, result.style.value || style);
      const readBrand = mapped.brand;
      const confirmed = result.brand.confidence >= BRAND_ACCEPT_CONFIDENCE
        || (staffAlreadyConfirmed && hinted.length > 0 && !result.brand.value);
      if (readBrand) setBrand(readBrand);
      if (result.productLine) setProductLine(result.productLine);
      setRawOcr(result.rawOcr);
      if (result.sizeLabel.value) setSizeLabel(result.sizeLabel.value);
      if (mapped.style) setStyle(mapped.style);
      setManualOpen(true);
      setConf({
        category: result.category.confidence,
        brand: readBrand ? (confirmed ? Math.max(result.brand.confidence, BRAND_ACCEPT_CONFIDENCE) : result.brand.confidence) : 0,
        size: result.sizeLabel.confidence,
        material: result.material.confidence,
        condition: result.condition.confidence,
      });
      const front = shots.find((shot) => shot.role === 'front');
      if (front && !previewRef.current) {
        const url = URL.createObjectURL(front.file);
        previewRef.current = url;
        setPreview(url);
      }
      setIdentifying(false);
      await loadEbayPrice({
        brand: readBrand,
        brandConfirmed: confirmed && readBrand.length > 0,
        productLine: result.productLine || productLine,
        category: result.category.value || category,
        style: result.style.value || style,
        material: '',
        note: result.note,
      });
    } catch (err) {
      setIdNote(err instanceof Error ? err.message : 'The open-model read failed. Choose the category yourself. No price was invented from a failed read.');
      setIdentifying(false);
      setPricingPhase(null);
    }
  };

  const resetItem = () => {
    if (previewRef.current?.startsWith('blob:')) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPreview(null);
    setCategory('');
    setCondition('');
    setBrand('');
    setProductLine('');
    setRawOcr('');
    setStyle('');
    setSizeLabel('');
    setGiftAid(false);
    setDonorReference('');
    setImageUrl(null);
    setPhotoWasRead(false);
    setDonorOptIn(false);
    setConf({});
    setEbayMedian(null);
    setEbayLow(null);
    setEbayHigh(null);
    setEbayEstimatedSold(false);
    setEbayCount(0);
    setCaptureKey((key) => key + 1);
    setManualOpen(false);
    setIdNote('Next item. Photo, confirm, print.');
    if (fileRef.current) fileRef.current.value = '';
    if (libraryRef.current) libraryRef.current.value = '';
  };

  const readChosenPhoto = (next: File | null) => {
    if (!next || !next.type.startsWith('image/')) {
      if (next) showToast('Choose a photo', 'error');
      return;
    }
    if (next.size > 10 * 1024 * 1024) {
      showToast('Photo must be under 10MB', 'error');
      return;
    }
    setPhotoWasRead(false);
    setImageUrl(null);
    setIdNote('Photo ready. You can clean the background while the label is read.');
    if (previewRef.current?.startsWith('blob:')) URL.revokeObjectURL(previewRef.current);
    const url = URL.createObjectURL(next);
    previewRef.current = url;
    setPreview(url);
    void identify([{ role: 'front', file: next }], false);
  };

  const saveDraft = async (draft: {
    category: ShopCategory;
    brand: string;
    style: string;
    condition: ShopCondition;
    sizeLabel: string;
    suggestedPriceGbp: number | null;
    lowGbp: number | null;
    highGbp: number | null;
    sendOnline: boolean;
    giftAid: boolean;
    donorReference: string;
    donorOptIn: boolean;
    onlineValueGbp: number | null;
    onlineOrigin: BagItem['onlineOrigin'];
    onlineReason: OnlineReason | null;
    onlineValueSource: OnlineValueSource;
    identificationSource: IdentificationSource;
    imageUrl: string | null;
    priceSource: 'shop_band' | 'unavailable';
    barcode?: string;
    mediaFormat?: string;
  }): Promise<boolean> => {
    if (!draft.category || !draft.condition || draft.priceSource !== 'shop_band') {
      showToast('Confirm a category and condition first', 'error');
      return false;
    }
    setSaving(true);
    const mapped = resolveBrandAndStyle(draft.brand, draft.style);
    const local: BagItem = {
      id: crypto.randomUUID(),
      category: draft.category,
      brand: mapped.brand,
      style: mapped.style,
      condition: draft.condition,
      price: draft.suggestedPriceGbp,
      low: draft.lowGbp,
      high: draft.highGbp,
      sendOnline: draft.sendOnline,
      giftAid: draft.giftAid,
      donorReference: draft.donorReference.trim(),
      onlineValueGbp: draft.onlineValueGbp,
      onlineOrigin: draft.onlineOrigin,
      priceSource: draft.priceSource,
      identificationSource: draft.identificationSource,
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
          category: draft.category,
          brand: local.brand,
          style: local.style,
          condition: draft.condition,
          suggestedPriceGbp: draft.suggestedPriceGbp,
          lowGbp: draft.lowGbp,
          highGbp: draft.highGbp,
          priceSource: draft.priceSource,
          sellOnline: draft.sendOnline,
          onlineReason: draft.onlineReason,
          onlineValueGbp: draft.onlineValueGbp,
          onlineValueSource: draft.onlineValueSource,
          identificationSource: draft.identificationSource,
          giftAid: draft.giftAid,
          donorReference: draft.donorReference,
          sizeLabel: draft.sizeLabel.trim(),
          imageUrl: draft.imageUrl,
          barcode: draft.barcode,
          mediaFormat: draft.mediaFormat,
        });
        setBag((current) => [local, ...current]);
      } else {
        const stored = updatePractice((state) => {
          state.sessionLabel = sessionLabel;
          state.items.unshift({
            id: local.id,
            shopId: state.activeShopId,
            category: draft.category,
            brand: local.brand,
            style: local.style,
            condition: draft.condition,
            suggestedPriceGbp: draft.suggestedPriceGbp,
            lowGbp: draft.lowGbp,
            highGbp: draft.highGbp,
            priceSource: draft.priceSource,
            sellOnline: draft.sendOnline,
            onlineReason: draft.onlineReason,
            onlineValueGbp: draft.onlineValueGbp,
            onlineValueSource: draft.onlineValueSource,
            identificationSource: draft.identificationSource,
            giftAid: draft.giftAid,
            donorReference: draft.donorReference.trim(),
            donorOptIn: draft.donorOptIn,
            sizeLabel: draft.sizeLabel.trim(),
            hiddenFromPublic: false,
            soldAt: null,
            createdAt: local.createdAt,
          });
        });
        setBag(stored.items.filter((item) => item.shopId === stored.activeShopId).map(toBagItem));
      }
      return true;
    } catch (err) {
      showToast(errorText(err), 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addToBag = async () => {
    if (!category || !condition || advice.priceSource !== 'shop_band') {
      showToast('Confirm a category and condition first', 'error');
      return;
    }
    const mapped = resolveBrandAndStyle(brand, style);
    const ok = await saveDraft({
      category,
      brand: mapped.brand,
      style: mapped.style,
      condition,
      sizeLabel: sizeLabel.trim(),
      suggestedPriceGbp: advice.suggestedPriceGbp,
      lowGbp: advice.lowGbp,
      highGbp: advice.highGbp,
      sendOnline: advice.sellOnline,
      giftAid,
      donorReference: donorReference.trim(),
      donorOptIn,
      onlineValueGbp: advice.onlineValueGbp,
      onlineOrigin: quote.onlineOrigin,
      onlineReason: advice.onlineReason,
      onlineValueSource: advice.onlineValueSource,
      identificationSource: source,
      imageUrl,
      priceSource: advice.priceSource,
    });
    if (ok) resetItem();
  };

  const saveMedia = async (draft: MediaRailDraft): Promise<boolean> => saveDraft(draft);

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
      <div className="mb-8">
        <ListingHomePanel />
      </div>
      <div id="scan" className="mb-4 flex scroll-mt-28 flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Pricing floor</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">{shopName}</h1>
          <p className="mt-1 text-sm text-stone-600">Photo for clothes. Barcode for books, vinyl, CDs, DVDs and games.</p>
          <label className="mt-4 flex items-start gap-3 rounded-card border border-brand-200 bg-white p-3 shadow-card">
            <input
              type="checkbox"
              className="mt-1"
              checked={autoList}
              onChange={(event) => {
                const next = event.target.checked;
                setAutoList(next);
                const id = workspace.mode === 'remote' && workspace.activeShop?.id
                  ? workspace.activeShop.id
                  : (loadPractice().activeShopId || 'practice-shop');
                writeShopDesk(id, { autoListHighValue: next });
              }}
            />
            <span>
              <span className="font-semibold">Auto-list high-value items</span>
              <span className="mt-1 block text-sm font-normal text-stone-600">
                When a clothes or media scan is above the shop threshold, Marginn fills a listing draft with the title, description, suggested price, and the cleaned photo if you cleaned one. You still tap once to publish.
              </span>
            </span>
          </label>
        </div>
        {workspace.mode === 'setup' && (
          <Link to="/shop/setup" className="btn-primary">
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

      <div className="mb-5 max-w-xl">
        <TillCheck />
      </div>

      <ol className="mb-5 flex flex-wrap gap-2 text-xs font-semibold uppercase tracking-wide text-brand-700">
        <li className="rounded-full bg-white px-3 py-2 shadow-sm">{inputMode === 'barcode' ? '1 Barcode' : '1 Photo'}</li>
        <li className="rounded-full bg-white px-3 py-2 shadow-sm">2 Confirm</li>
        <li className="rounded-full bg-white px-3 py-2 shadow-sm">3 Print</li>
        <li className="rounded-full bg-white px-3 py-2 shadow-sm">4 Next item</li>
      </ol>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6">
        <section className="rounded-card bg-white p-4 shadow-card sm:p-6">
          <div className="grid grid-cols-2 gap-2">
            <label
              className={`${inputMode === 'photo' ? 'btn-primary' : 'btn-secondary'} min-h-11 w-full cursor-pointer rounded-full px-3 text-sm`}
              onClick={() => setInputMode('photo')}
            >
              <Camera className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
              {identifying ? 'Reading…' : 'Take a photo'}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(event) => {
                  setInputMode('photo');
                  readChosenPhoto(event.target.files?.[0] ?? null);
                  event.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              className={`${inputMode === 'barcode' ? 'btn-primary' : 'btn-secondary'} min-h-11 w-full rounded-full px-3 text-sm`}
              aria-pressed={inputMode === 'barcode'}
              onClick={() => setInputMode('barcode')}
            >
              <ScanBarcode className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
              Scan barcode
            </button>
          </div>
          <p className="mt-2 text-xs text-stone-500">
            {inputMode === 'photo'
              ? 'Clothes stay on a photo. Switch across for books, vinyl, CDs, DVDs and games.'
              : 'Barcode mode for books, vinyl, CDs, DVDs and games. Take a photo to go back to clothes.'}
          </p>
          {inputMode === 'barcode' ? (
            <BarcodeScanPanel
              shopName={shopName}
              town={workspace.mode === 'remote'
                ? (workspace.activeShop?.town ?? '')
                : (loadPractice().shops.find((shop) => shop.id === loadPractice().activeShopId)?.town ?? '')}
              railRatio={workspace.activeShop?.rail_ratio ?? railRatio}
              thresholdGbp={workspace.activeShop?.send_online_threshold_gbp ?? sendThreshold}
              saving={saving}
              autoList={autoList}
              onSave={saveMedia}
              onPrint={(ticket) => setPrintJob([ticket])}
            />
          ) : (
          <div>
            <button
              type="button"
              className="mt-2 min-h-11 w-full text-sm font-semibold text-brand-700 underline"
              onClick={() => libraryRef.current?.click()}
            >
              Upload from library
            </button>
            <input
              ref={libraryRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                readChosenPhoto(event.target.files?.[0] ?? null);
                event.target.value = '';
              }}
            />
            <label className="mt-3 block text-xs font-medium text-stone-500">
              Brand (optional)
              <input
                className="mt-1 block min-h-11 w-full max-w-xs rounded-full border border-stone-200 px-3 text-sm text-stone-700"
                value={brand}
                onChange={(event) => {
                  setBrand(event.target.value);
                  setConf((current) => ({ ...current, brand: event.target.value.trim() ? 0.55 : 0 }));
                }}
                placeholder="If you know it"
              />
            </label>
            {brand.trim() && (conf.brand ?? 0) > 0 && (conf.brand ?? 0) < BRAND_ACCEPT_CONFIDENCE && (
              <BrandCheckPrompt
                brand={brand.trim()}
                confidence={conf.brand ?? null}
                onConfirm={() => {
                  setConf((current) => ({ ...current, brand: 1 }));
                  void loadEbayPrice({
                    brand: brand.trim(),
                    brandConfirmed: true,
                    productLine,
                    category,
                    style,
                    material: '',
                    note: 'Brand confirmed by staff.',
                  });
                }}
              />
            )}
            {(identifying || pricingPhase) && (
              <div className="mt-3 rounded-3xl border border-brand-200 bg-white p-4" role="status" aria-live="polite">
                <p className="text-sm font-semibold text-brand-700">
                  {pricingPhase === 'ebay' ? 'Checking eBay UK asking prices' : 'Reading the label'} · {waitSeconds}s
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-50">
                  <div
                    className="h-full rounded-full bg-brand-600 transition-all"
                    style={{ width: pricingPhase === 'ebay' ? '70%' : '35%' }}
                  />
                </div>
                <ol className="mt-3 space-y-1 text-sm text-stone-600">
                  <li>{identifying || pricingPhase === 'label' ? 'Reading the label…' : 'Label read'}</li>
                  <li>{pricingPhase === 'ebay' ? 'Checking eBay UK asking prices…' : 'eBay prices next'}</li>
                  <li>Rail price uses the seed table until the asking-to-sold estimate is back</li>
                </ol>
              </div>
            )}
            <p className="mt-2 text-xs text-gray-500">{photoWasRead ? 'Open-model read — confirm highlighted fields' : preview ? 'Photo attached' : 'Not read yet'}</p>
            <p className="mt-2 text-sm text-gray-600">{idNote}</p>
          <button
            type="button"
            className="btn-secondary mt-4 min-h-11 w-full rounded-full"
            aria-expanded={manualOpen}
            onClick={() => setManualOpen((open) => !open)}
          >
            {manualOpen ? 'Hide typed fields' : 'Type it in instead'}
          </button>
          {(manualOpen || photoWasRead || preview) && (
          <>
          {manualOpen && (
          <div className="mt-4">
          <GuidedCapture key={captureKey} busy={identifying} onPhotos={(shots, options) => void identify(shots, options.clip)} />
          </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            <label className={`text-sm font-medium ${conf.category != null && conf.category < LOW_CONFIDENCE ? 'text-amber-800' : ''}`}>
              Category {conf.category != null ? `(${Math.round(conf.category * 100)}% confidence)` : ''}
              <select
                className="field-input"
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
            <label className={`text-sm font-medium ${conf.condition != null && conf.condition < LOW_CONFIDENCE ? 'text-amber-800' : ''}`}>
              Condition {conf.condition != null && conf.condition < LOW_CONFIDENCE ? '(not read — tap one)' : ''}
              <select
                className="field-input"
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
            <label className={`text-sm font-medium ${!brand ? 'text-amber-800' : ''}`}>
              Brand{' '}
              {brand && (conf.brand ?? 0) >= BRAND_ACCEPT_CONFIDENCE
                ? `(${Math.round((conf.brand ?? 0) * 100)}% — the word is on the label)`
                : '(unknown — confirm or leave blank)'}
              <input
                className="field-input"
                value={brand}
                onChange={(event) => {
                  setBrand(event.target.value);
                  setConf((current) => ({ ...current, brand: event.target.value.trim() ? 0.55 : 0 }));
                }}
                placeholder="Unknown"
              />
            </label>
            {rawOcr ? (
              <p className="sm:col-span-2 text-sm text-gray-600">Label text read: “{rawOcr}”</p>
            ) : null}
            <label className="text-sm font-medium">
              Style
              <input
                className="field-input"
                value={style}
                onChange={(event) => setStyle(event.target.value)}
                placeholder="Optional"
              />
            </label>
            <label className="text-sm font-medium">
              Size
              <input
                className="field-input"
                value={sizeLabel}
                onChange={(event) => setSizeLabel(event.target.value)}
                placeholder="If you can read it"
              />
            </label>
          </div>
          </>
          )}

          <h2 className="mt-6 text-sm font-semibold uppercase tracking-[0.16em] text-brand-600">Scan result</h2>
          {preview && (
            <div className="mt-2">
              <StudioPhoto
                originalUrl={preview}
                cleanedUrl={photo.cleanedUrl}
                view={photo.view}
                busy={photo.busy}
                note={photo.note}
                error={photo.error}
                backdrop={photo.backdrop}
                onClean={(backdrop) => { void photo.clean(backdrop); }}
                onView={photo.setView}
              />
            </div>
          )}
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-3xl bg-brand-600 p-3 text-white shadow-card">
              <p className="text-xs uppercase tracking-widest text-white/70">Quick-sale rail · about 14 days</p>
              <p className="text-3xl font-bold mt-1">{advice.suggestedPriceGbp == null ? '—' : formatGbp(advice.suggestedPriceGbp)}</p>
              <p className="text-sm text-white/80 mt-1">
                {advice.lowGbp != null && advice.highGbp != null
                  ? `Range ${formatGbp(advice.lowGbp)} – ${formatGbp(advice.highGbp)}`
                  : 'Confirm category and condition'}
              </p>
            </div>
            <div className="rounded-3xl border border-brand-100 bg-paper p-3">
              <p className="text-xs uppercase tracking-widest text-gray-500">
                {quote.onlineOrigin === 'ebay-active'
                  ? (ebayEstimatedSold ? 'Estimated sold price' : 'eBay active asking price')
                  : quote.onlineOrigin === 'seed' ? 'Seed table estimate' : 'Online figure'}
              </p>
              <p className="text-2xl font-bold mt-1">
                {quote.onlineValueGbp == null ? 'Not available' : formatGbp(quote.onlineValueGbp)}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                {quote.onlineOrigin === 'seed'
                  ? 'Seed data, not a sold listing. Not shown on the public rail.'
                  : ebayEstimatedSold && quote.askingLowGbp != null && quote.askingHighGbp != null
                    ? `Middle half ${formatGbp(quote.askingLowGbp)}–${formatGbp(quote.askingHighGbp)}. About 15% below live eBay UK pre-owned asking prices. Not eBay sold history.`
                    : 'Active listings, not sold prices. Not shown on the public rail.'}
                {quote.recommendedGbp != null ? ` Quick £${quote.railGbp} · recommended £${quote.recommendedGbp} · premium £${quote.premiumGbp}.` : ''}
              </p>
            </div>
          </div>
          {advice.sellOnline && category && condition && (
            <div className="mt-2 rounded-3xl border-2 border-brand-600 bg-brand-50 p-3">
              <p className="font-bold text-brand-700">Send online</p>
              <p className="mt-1 text-sm text-brand-700">{advice.onlineNote}</p>
              <p className="mt-1 text-xs text-brand-700">
                {autoList
                  ? 'Auto-list built a draft below. Nothing is published until you tap publish.'
                  : 'The shop decides. Nothing is listed until you use the form below.'}
              </p>
              <ListOnlinePanel
                brand={brand}
                category={category}
                condition={condition}
                sizeLabel={sizeLabel}
                style={style}
                shopName={shopName}
                town={workspace.mode === 'remote'
                  ? (workspace.activeShop?.town ?? '')
                  : (loadPractice().shops.find((shop) => shop.id === loadPractice().activeShopId)?.town ?? '')}
                askingGbp={quote.onlineValueGbp ?? advice.suggestedPriceGbp ?? 0}
                autoList={autoList}
                priceNote={quote.onlineOrigin === 'seed'
                  ? 'Suggested price is a seed-table estimate, not a sold price.'
                  : quote.onlineOrigin === 'ebay-active'
                    ? 'Suggested price uses eBay active asking prices, not sold prices.'
                    : 'Suggested price is the shop’s figure for this draft.'}
                studio={preview ? {
                  originalUrl: preview,
                  cleanedUrl: photo.cleanedUrl,
                  view: photo.view,
                  busy: photo.busy,
                  note: photo.note,
                  error: photo.error,
                  backdrop: photo.backdrop,
                  onClean: (backdrop) => { void photo.clean(backdrop); },
                  onView: photo.setView,
                } : null}
              />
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
                  Optional. Eligible donations let the charity claim 25p per £1. This does not change the rail price. This is not an HMRC retail Gift Aid submission.
                </span>
              </span>
            </label>
            {giftAid && (
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={donorOptIn} onChange={(event) => setDonorOptIn(event.target.checked)} />
                <span>Donor opts in to one message if this sells. Consent is required. The shop must also turn messages on. Nothing is sent without an email provider key.</span>
              </label>
            )}
            {giftAid && (
              <div className="mt-3">
                <label className="text-sm font-medium block">
                  Donor reference
                  <input
                    className="field-input"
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
              className="btn-secondary"
            >
              Print ticket
            </button>
            <button
              type="button"
              onClick={() => void addToBag()}
              disabled={saving || !ready}
              className="btn-primary"
            >
              {saving ? 'Saving…' : 'Next item'}
            </button>
          </div>
          </div>
          )}
        </section>

        <aside className="h-fit rounded-card bg-white p-4 shadow-card sm:p-5 lg:sticky lg:top-28">
          <label className="text-sm font-medium block">
            Bag name
            <input
              className="field-input"
              value={sessionLabel}
              onChange={(event) => setSessionLabel(event.target.value)}
            />
          </label>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl bg-brand-50 p-3">
              <p className="text-xl font-bold text-brand-700">{bag.length}</p>
              <p className="text-xs text-stone-600">Items</p>
            </div>
            <div className="rounded-2xl bg-brand-50 p-3">
              <p className="text-xl font-bold text-brand-700">{formatGbp(railTotal)}</p>
              <p className="text-xs text-stone-600">Rail total</p>
            </div>
            <div className="rounded-2xl bg-brand-50 p-3">
              <p className="text-xl font-bold text-brand-700">{onlineCount}</p>
              <p className="text-xs text-stone-600">Send online</p>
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
                      {item.style ? ` · ${item.style}` : ''}
                      {item.giftAid ? ' · Gift Aid' : ''}
                    </p>
                  </div>
                  <p className="font-semibold text-sm">{item.price == null ? '—' : formatGbp(item.price)}</p>
                </div>
                {item.sendOnline && (
                  <p className="mt-1 text-xs font-semibold text-brand-700">
                    Send online · {onlineBagText(item)}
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
              className="btn-secondary w-full"
            >
              Print tickets for this bag
            </button>
            <button
              type="button"
              disabled={bag.length === 0}
              onClick={exportBag}
              className="btn-secondary w-full"
            >
              Download CSV for the till
            </button>
            <button type="button" onClick={() => void newBag()} className="btn-secondary w-full">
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

function onlineBagText(item: BagItem): string {
  if (item.onlineValueGbp == null) return 'online price not available';
  if (item.onlineOrigin === 'ebay-active') return `${formatGbp(item.onlineValueGbp)} from eBay asking prices`;
  return `${formatGbp(item.onlineValueGbp)} seed estimate, not a sold listing`;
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
    onlineOrigin: item.onlineValueSource === 'live' ? 'ebay-active' : item.onlineValueGbp != null ? 'seed' : 'unavailable',
    priceSource: item.priceSource,
    identificationSource: item.identificationSource,
    createdAt: item.createdAt,
  };
}
