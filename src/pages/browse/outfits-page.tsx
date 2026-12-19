import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Share2, Shirt } from 'lucide-react';
import Header from '../../components/feature/Header';
import { PhotoFrame } from '../../components/ui/market';
import { formatGbp } from '../../charity/pricingGuide';
import { loadPractice, updatePractice } from '../../charity/practiceStore';
import { useAuth } from '../../context/AuthContext';
import { loadOutfitStock } from '../../outfits/catalog';
import { outfitTotal } from '../../outfits/pricing';
import { reserveOutfitItems } from '../../outfits/reserveOutfit';
import { saveRemoteOutfit, reserveRemoteOutfit } from '../../outfits/remote';
import { OUTFIT_SLOTS, SLOT_LABEL, type OutfitSlot } from '../../outfits/slots';
import { suggestComplementary } from '../../outfits/suggest';
import {
  ensurePracticeReserveRules,
  loadSavedOutfits,
  markPracticePieceReserved,
  saveOutfit,
} from '../../outfits/store';
import type { OutfitPiece, SavedOutfit } from '../../outfits/types';

function newToken(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

export default function OutfitBuilderPage() {
  const { user } = useAuth();
  const [stock, setStock] = useState<OutfitPiece[]>([]);
  const [source, setSource] = useState<'shop' | 'practice'>('practice');
  const [slots, setSlots] = useState<Partial<Record<OutfitSlot, OutfitPiece>>>({});
  const [activeSlot, setActiveSlot] = useState<OutfitSlot>('top');
  const [title, setTitle] = useState('Weekend rail look');
  const [saved, setSaved] = useState<SavedOutfit[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [holds, setHolds] = useState<string[]>([]);
  const [currentId, setCurrentId] = useState<string>(() => crypto.randomUUID());
  const [shareToken, setShareToken] = useState<string>(() => newToken());

  useEffect(() => {
    setSaved(loadSavedOutfits());
    void loadOutfitStock().then((result) => {
      setStock(result.items);
      setSource(result.source);
    });
  }, []);

  const filled = OUTFIT_SLOTS.map((slot) => slots[slot]).filter((piece): piece is OutfitPiece => Boolean(piece));
  const total = outfitTotal(filled.map((piece) => piece.priceGbp));
  const shops = [...new Set(filled.map((piece) => `${piece.shopName}${piece.town ? ` · ${piece.town}` : ''}`))];
  const suggestions = useMemo(() => suggestComplementary(stock.filter((item) => item.source !== 'bundle'), slots), [stock, slots]);
  const slotStock = stock.filter((item) => item.slot === activeSlot && item.source !== 'bundle');

  const place = (piece: OutfitPiece, slot: OutfitSlot) => {
    setSlots((current) => ({ ...current, [slot]: piece }));
    setNote(null);
  };

  const persist = async () => {
    const now = new Date().toISOString();
    const outfit: SavedOutfit = {
      id: currentId,
      title: title.trim() || 'Saved outfit',
      shareToken,
      slots,
      createdAt: now,
      updatedAt: now,
    };
    setSaved(saveOutfit(outfit));
    if (user) {
      const error = await saveRemoteOutfit(outfit, user.id);
      if (error) setNote(error);
    }
    return outfit;
  };

  const reserveAll = async () => {
    if (filled.length === 0) {
      setNote('Add at least one piece before reserving.');
      return;
    }
    const outfit = await persist();
    if (user && source === 'shop') {
      const remote = await reserveRemoteOutfit(outfit.id);
      if (remote.ok) {
        setNote('Reserved every piece with each shop’s reserve rules. No card was charged.');
        return;
      }
      if (!remote.missing) {
        setNote(remote.error);
        return;
      }
    }

    try {
      ensurePracticeReserveRules();
      const practice = loadPractice();
      const rulesFor = (shopId: string) => {
        const shop = practice.shops.find((row) => row.id === shopId) ?? practice.shops[0];
        return {
          holdDepositPercent: shop?.holdDepositPercent ?? null,
          graceWindowHours: shop?.graceWindowHours ?? null,
          maxConcurrentReserves: shop?.maxConcurrentReserves ?? null,
        };
      };
      const result = reserveOutfitItems({
        items: filled.map((piece) => ({ piece, rules: rulesFor(piece.shopId) })),
        existing: practice.reservations,
        now: Date.now(),
        idFor: () => crypto.randomUUID(),
      });
      updatePractice((state) => {
        state.reservations = result.reservations;
      });
      for (const piece of filled) markPracticePieceReserved(piece.id);
      setHolds(result.holds.map((hold) => `${hold.shopName}: ${hold.collectionCode} · deposit £${hold.depositGbp.toFixed(2)}`));
      setNote('Reserved every piece. Each shop’s deposit, grace window, and cap were applied. Stripe test mode. No card was charged.');
      setStock((rows) => rows.map((row) => (filled.some((piece) => piece.id === row.id) ? { ...row, reserved: true } : row)));
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not reserve this outfit.');
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper pb-28">
      <Header />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Marketplace</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-brand-700">Outfit builder</h1>
        <p className="mt-2 max-w-2xl text-sm text-stone-600">
          Build a look from charity-shop stock. Suggestions use category, colour, size, and style already on the listing. Reserve uses each shop’s own hold rules.
        </p>
        {source === 'practice' && (
          <p className="mt-4 rounded-[24px] border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700">
            Practice stock on this browser. These pieces are not live charity listings.
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          <Link to="/browse" className="font-semibold text-brand-700">Shop rail</Link>
          <Link to="/browse?channel=online" className="text-stone-500">Online / high value</Link>
        </div>

        <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="outfit-slots">
          {OUTFIT_SLOTS.map((slot) => {
            const piece = slots[slot];
            return (
              <button
                key={slot}
                type="button"
                onClick={() => setActiveSlot(slot)}
                className={`overflow-hidden rounded-[24px] bg-white text-left shadow-card ${activeSlot === slot ? 'ring-2 ring-brand-600' : ''}`}
                data-testid={`slot-${slot}`}
              >
                <div className="relative aspect-square bg-brand-50 lg:aspect-[3/4]">
                  {piece ? <PhotoFrame src={piece.photoUrl} alt="" /> : (
                    <div className="flex h-full items-center justify-center text-brand-600">
                      <Shirt className="h-8 w-8" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{SLOT_LABEL[slot]}</p>
                  <p className="mt-1 truncate text-sm font-semibold text-brand-700">{piece?.title ?? 'Choose a piece'}</p>
                  {piece && <p className="text-sm text-stone-600">{formatGbp(piece.priceGbp)} · {piece.shopName}</p>}
                </div>
              </button>
            );
          })}
        </section>

        <section className="mt-6 rounded-[24px] bg-white p-4 shadow-card">
          <h2 className="font-semibold text-brand-700">{SLOT_LABEL[activeSlot]} from the rail</h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {slotStock.map((piece) => (
              <li key={piece.id}>
                <button
                  type="button"
                  disabled={piece.reserved}
                  onClick={() => place(piece, activeSlot)}
                  className="block w-full overflow-hidden rounded-[24px] bg-paper text-left disabled:opacity-50"
                  data-testid={`stock-${piece.id}`}
                >
                  <div className="aspect-[3/4] bg-brand-50">
                    <PhotoFrame src={piece.photoUrl} alt="" />
                  </div>
                  <div className="p-3">
                    <p className="truncate text-sm font-semibold text-brand-700">{piece.title}</p>
                    <p className="text-xs text-stone-500">{piece.sizeLabel} · {formatGbp(piece.priceGbp)}</p>
                    <p className="truncate text-xs text-stone-500">{piece.shopName}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6 rounded-[24px] bg-white p-4 shadow-card" data-testid="outfit-suggestions">
          <h2 className="font-semibold text-brand-700">Suggested to complete the look</h2>
          {suggestions.length === 0 ? (
            <p className="mt-2 text-sm text-stone-500">Add a piece and complementary stock will show here.</p>
          ) : (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {suggestions.map((row) => (
                <li key={row.piece.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-2xl bg-paper p-2 text-left"
                    onClick={() => place(row.piece, row.slot)}
                  >
                    <div className="h-16 w-16 overflow-hidden rounded-2xl bg-brand-50">
                      <PhotoFrame src={row.piece.photoUrl} alt="" />
                    </div>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-brand-700">{row.piece.title}</span>
                      <span className="block text-xs text-stone-500">{SLOT_LABEL[row.slot]} · {row.reason}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-6 rounded-[24px] bg-white p-4 shadow-card">
          <label className="block text-sm font-medium text-stone-700">
            Outfit name
            <input className="field-input" value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <p className="mt-4 text-2xl font-bold text-brand-700">{formatGbp(total)}</p>
          <p className="mt-1 text-sm text-stone-600">
            {shops.length === 0 ? 'No shops yet.' : shops.join(' · ')}
          </p>
          {note && <p className="mt-3 rounded-2xl bg-brand-50 p-3 text-sm text-brand-700" role="status">{note}</p>}
          {holds.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-brand-700">
              {holds.map((line) => <li key={line}>Collection {line}</li>)}
            </ul>
          )}
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <button type="button" className="btn-secondary" onClick={() => void persist().then(() => setNote('Outfit saved on this account or this browser.'))}>
              <Bookmark className="mr-2 h-4 w-4" aria-hidden="true" />
              Save
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                void persist().then(async (outfit) => {
                  const url = `${window.location.origin}/browse/outfits/share/${outfit.shareToken}`;
                  try {
                    await navigator.clipboard.writeText(url);
                    setNote('Share link copied.');
                  } catch {
                    setNote(url);
                  }
                });
              }}
            >
              <Share2 className="mr-2 h-4 w-4" aria-hidden="true" />
              Share
            </button>
            <button type="button" className="btn-primary" data-testid="reserve-outfit" onClick={() => void reserveAll()}>
              Reserve all
            </button>
          </div>
        </section>

        {saved.length > 0 && (
          <section className="mt-6">
            <h2 className="font-semibold text-brand-700">Saved outfits</h2>
            <ul className="mt-3 grid gap-2">
              {saved.map((outfit) => (
                <li key={outfit.id}>
                  <button
                    type="button"
                    className="w-full rounded-[24px] bg-white p-4 text-left shadow-card"
                    onClick={() => {
                      setCurrentId(outfit.id);
                      setShareToken(outfit.shareToken);
                      setTitle(outfit.title);
                      setSlots(outfit.slots);
                    }}
                  >
                    <p className="font-semibold text-brand-700">{outfit.title}</p>
                    <p className="text-sm text-stone-500">{Object.keys(outfit.slots).length} pieces</p>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
