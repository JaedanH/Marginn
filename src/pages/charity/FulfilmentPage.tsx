import { useState } from 'react';
import CharityShell from './CharityShell';
import PostageLabelSheet from './PostageLabelSheet';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { collectPracticeListing, attachPostageLabel, markPracticeDispatched, practiceListings } from '../../charity/marketplace';
import { withdrawEbayOffer } from '../../charity/ebaySell';
import { loadPractice, type PracticeMarketplaceListing } from '../../charity/practiceStore';
import {
  PARCEL_PRESETS,
  POSTAGE_SERVICES,
  isUkPostcode,
  normalisePostcode,
  requestPostageLabel,
  type ParcelPresetId,
  type PostageLabelRecord,
  type PostageServiceId,
} from '../../charity/postage';
import { readShopDesk, writeShopDesk } from '../../charity/shopSettings';
import { Badge } from '../../components/ui/market';

interface LabelDraft {
  service: PostageServiceId;
  preset: ParcelPresetId;
  fromName: string;
  fromLine1: string;
  fromCity: string;
  fromPostcode: string;
  toName: string;
  toLine1: string;
  toCity: string;
  toPostcode: string;
}

function sampleOrder(shopName: string): PracticeMarketplaceListing {
  return {
    id: 'sandbox-sample-order',
    title: 'Test order · Barbour jacket (sandbox)',
    description: 'Sandbox sample so a test postage label can be printed before a real sale. Not a customer order.',
    priceGbp: 36,
    condition: 'good',
    sizeLabel: 'M',
    category: 'jacket',
    brand: 'Barbour',
    shopName,
    town: '',
    status: 'sold',
    fulfilment: 'post',
    trackingNumber: '',
    collectionCode: '',
    ebayStatus: 'not_connected',
    ebayListingId: '',
    postageGbp: 3.95,
    createdAt: '2026-12-10T12:00:00.000Z',
    labelStatus: 'none',
    postageLabel: null,
  };
}

function statusLabel(row: PracticeMarketplaceListing): string {
  if (row.labelStatus === 'dispatched') return 'Dispatched';
  if (row.labelStatus === 'ready_to_dispatch') return 'Ready to dispatch';
  if (row.status === 'reserved') return 'Reserve';
  return 'Needs a label';
}

export default function FulfilmentPage() {
  const workspace = useCharityWorkspace();
  const practice = loadPractice();
  const shop = practice.shops.find((row) => row.id === practice.activeShopId) ?? practice.shops[0];
  const desk = readShopDesk(shop?.id ?? 'practice-shop');
  const practiceReturn = !desk.returnLine1 && !shop?.address;
  const defaults: LabelDraft = {
    service: 'royal_mail_tracked_48',
    preset: 'small_parcel',
    fromName: desk.returnName || shop?.name || 'Practice shop',
    fromLine1: desk.returnLine1 || shop?.address || '12 Market Street',
    fromCity: desk.returnCity || shop?.town || 'Testville',
    fromPostcode: desk.returnPostcode || shop?.postcode || 'TE5 1AA',
    toName: 'Test buyer',
    toLine1: '14 Example Road',
    toCity: 'Testville',
    toPostcode: 'TV1 2AB',
  };

  const [rows, setRows] = useState(practiceListings);
  const [drafts, setDrafts] = useState<Record<string, LabelDraft>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [openLabel, setOpenLabel] = useState<PostageLabelRecord | null>(null);

  const stored = rows.filter((row) => row.status === 'sold' || row.status === 'reserved');
  const hasPost = stored.some((row) => row.status === 'sold' && row.fulfilment === 'post');
  const open = hasPost ? stored : [...stored, sampleOrder(shop?.name ?? 'Practice shop')];

  const draftFor = (id: string): LabelDraft => drafts[id] ?? defaults;

  const patchDraft = (id: string, patch: Partial<LabelDraft>) => {
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? defaults), ...patch } }));
  };

  const createLabel = async (row: PracticeMarketplaceListing) => {
    const draft = draftFor(row.id);
    if (!draft.fromName.trim() || !draft.toName.trim() || !draft.fromLine1.trim() || !draft.toLine1.trim()) {
      setErrors((current) => ({ ...current, [row.id]: 'Add the shop return address and the buyer address.' }));
      return;
    }
    if (!isUkPostcode(draft.fromPostcode) || !isUkPostcode(draft.toPostcode)) {
      setErrors((current) => ({ ...current, [row.id]: 'Use UK postcodes for both addresses.' }));
      return;
    }
    setBusyId(row.id);
    setErrors((current) => ({ ...current, [row.id]: '' }));
    const label = await requestPostageLabel({
      service: draft.service,
      preset: draft.preset,
      reference: row.id,
      from: {
        name: draft.fromName.trim(),
        line1: draft.fromLine1.trim(),
        city: draft.fromCity.trim(),
        postcode: normalisePostcode(draft.fromPostcode),
        country: 'GB',
      },
      to: {
        name: draft.toName.trim(),
        line1: draft.toLine1.trim(),
        city: draft.toCity.trim(),
        postcode: normalisePostcode(draft.toPostcode),
        country: 'GB',
      },
    });
    writeShopDesk(shop?.id ?? 'practice-shop', {
      returnName: draft.fromName.trim(),
      returnLine1: draft.fromLine1.trim(),
      returnCity: draft.fromCity.trim(),
      returnPostcode: normalisePostcode(draft.fromPostcode),
    });
    attachPostageLabel(row, label);
    setRows(practiceListings());
    setOpenLabel(label);
    setMessage(`${label.test ? 'Test label ready' : 'Label ready'}. ${label.trackingNumber}. The order is ready to dispatch.`);
    setBusyId(null);
  };

  return (
    <CharityShell notice={workspace.notice}>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Shop fulfilment</p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">Pick and post</h1>
      <p className="mb-4 mt-1 max-w-2xl text-sm text-stone-600">
        Choose a UK service and a parcel preset, then create a postage label. Without a carrier test key this is a Test / Sandbox label, not valid for carriage. eBay withdraw stays in the sandbox.
      </p>
      {message && <p className="mb-3 rounded-card bg-brand-50 px-4 py-3 text-sm text-brand-700">{message}</p>}
      <ul className="space-y-3">
        {open.length === 0 && (
          <li className="rounded-card border border-dashed border-brand-200 bg-white p-8 text-center text-sm text-stone-600 shadow-card">
            Nothing to fulfil.
          </li>
        )}
        {open.map((row) => {
          const draft = draftFor(row.id);
          const sample = row.id === 'sandbox-sample-order' && !rows.some((item) => item.id === row.id);
          const posted = row.status === 'sold' && row.fulfilment === 'post';
          return (
            <li key={row.id} className="rounded-card bg-white p-4 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{row.title}</p>
                  <p className="mt-1 text-sm text-stone-600">
                    {row.fulfilment} · eBay {row.ebayStatus.replaceAll('_', ' ')}
                    {sample ? ' · Seed price £36, estimate, not a sold price' : ''}
                  </p>
                </div>
                <Badge>{sample ? 'Test order' : statusLabel(row)}</Badge>
              </div>
              {sample && (
                <p className="mt-2 text-sm text-stone-600">
                  Sandbox sample so you can print a test label before a real sale. Not a customer order.
                  {practiceReturn ? ' The return address is a practice address until the shop sets one.' : ''}
                </p>
              )}
              {posted && !row.postageLabel && (
                <form
                  className="mt-3 space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void createLabel(row);
                  }}
                >
                  <label className="block text-sm font-medium">
                    Service
                    <select
                      className="field-input"
                      value={draft.service}
                      onChange={(event) => patchDraft(row.id, { service: event.target.value as PostageServiceId })}
                    >
                      {POSTAGE_SERVICES.map((service) => (
                        <option key={service.id} value={service.id}>{service.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-medium">
                    Parcel preset
                    <select
                      className="field-input"
                      value={draft.preset}
                      onChange={(event) => patchDraft(row.id, { preset: event.target.value as ParcelPresetId })}
                    >
                      {PARCEL_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>{preset.label} · {preset.detail}</option>
                      ))}
                    </select>
                  </label>
                  <p className="text-xs text-stone-500">Size preset for the label. Not a live postage quote.</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="text-sm font-medium">
                      Shop return name
                      <input className="field-input" value={draft.fromName} onChange={(event) => patchDraft(row.id, { fromName: event.target.value })} />
                    </label>
                    <label className="text-sm font-medium">
                      Return line
                      <input className="field-input" value={draft.fromLine1} onChange={(event) => patchDraft(row.id, { fromLine1: event.target.value })} />
                    </label>
                    <label className="text-sm font-medium">
                      Return town
                      <input className="field-input" value={draft.fromCity} onChange={(event) => patchDraft(row.id, { fromCity: event.target.value })} />
                    </label>
                    <label className="text-sm font-medium">
                      Return postcode
                      <input className="field-input" value={draft.fromPostcode} onChange={(event) => patchDraft(row.id, { fromPostcode: event.target.value })} />
                    </label>
                    <label className="text-sm font-medium">
                      Buyer name
                      <input className="field-input" value={draft.toName} onChange={(event) => patchDraft(row.id, { toName: event.target.value })} />
                    </label>
                    <label className="text-sm font-medium">
                      Buyer line
                      <input className="field-input" value={draft.toLine1} onChange={(event) => patchDraft(row.id, { toLine1: event.target.value })} />
                    </label>
                    <label className="text-sm font-medium">
                      Buyer town
                      <input className="field-input" value={draft.toCity} onChange={(event) => patchDraft(row.id, { toCity: event.target.value })} />
                    </label>
                    <label className="text-sm font-medium">
                      Buyer postcode
                      <input className="field-input" value={draft.toPostcode} onChange={(event) => patchDraft(row.id, { toPostcode: event.target.value })} />
                    </label>
                  </div>
                  <p className="text-xs text-stone-500">The buyer address is a test address until you replace it.</p>
                  {errors[row.id] && <p className="text-sm text-amber-800">{errors[row.id]}</p>}
                  <button type="submit" className="btn-primary w-full" disabled={busyId === row.id}>
                    {busyId === row.id ? 'Creating label…' : 'Create postage label'}
                  </button>
                </form>
              )}
              {row.postageLabel && (
                <div className="mt-3 rounded-card bg-brand-50 p-3 text-sm text-brand-700">
                  <p className="font-semibold">{row.labelStatus === 'dispatched' ? 'Dispatched' : 'Ready to dispatch'}</p>
                  <p className="mt-1">Tracking {row.postageLabel.trackingNumber}</p>
                  <p className="mt-1">{row.postageLabel.serviceLabel} · {row.postageLabel.presetLabel} · {row.postageLabel.test ? 'Test / sandbox' : 'Live'}</p>
                  <button type="button" className="btn-secondary mt-2 w-full" onClick={() => setOpenLabel(row.postageLabel)}>
                    View postage label
                  </button>
                </div>
              )}
              {row.trackingNumber && !row.postageLabel && (
                <p className="mt-3 text-sm font-medium text-brand-700">Tracking {row.trackingNumber}</p>
              )}
              {posted && row.labelStatus === 'ready_to_dispatch' && (
                <button
                  type="button"
                  className="btn-primary mt-3 w-full"
                  onClick={() => {
                    markPracticeDispatched(row.id);
                    setRows(practiceListings());
                    void withdrawEbayOffer(row.ebayListingId).then((ebay) => {
                      setMessage(`Marked dispatched. ${ebay}`);
                    });
                  }}
                >
                  Mark dispatched
                </button>
              )}
              {row.labelStatus === 'dispatched' && <p className="mt-3 text-sm font-medium text-brand-700">Dispatched.</p>}
              {row.status === 'sold' && row.fulfilment === 'collect' && <p className="mt-3 text-sm font-medium text-brand-700">Collected in the shop.</p>}
              {row.status === 'reserved' && (
                <form
                  className="mt-3 flex flex-col gap-2 sm:flex-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    try {
                      collectPracticeListing(row.id, codes[row.id] ?? '');
                      setRows(practiceListings());
                      void withdrawEbayOffer(row.ebayListingId).then((ebay) => {
                        setMessage(`Collected. The Marginn listing is sold. ${ebay}`);
                      });
                    } catch (err) {
                      setMessage(err instanceof Error ? err.message : 'Code did not match');
                    }
                  }}
                >
                  <input
                    className="field-input mt-0 min-h-12 flex-1"
                    placeholder="Collection code"
                    value={codes[row.id] ?? ''}
                    onChange={(event) => setCodes((current) => ({ ...current, [row.id]: event.target.value }))}
                  />
                  <button type="submit" className="btn-primary">Collect</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {openLabel && <PostageLabelSheet label={openLabel} onClose={() => setOpenLabel(null)} />}
    </CharityShell>
  );
}
