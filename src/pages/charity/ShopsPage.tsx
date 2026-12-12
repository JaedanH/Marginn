import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { addShop, errorText, updateShopListing } from '../../charity/api';
import { clampCommission } from '../../charity/marketplace';
import { loadPractice, updatePractice } from '../../charity/practiceStore';
import { suggestRailRatio } from '../../charity/scan/pricing';
import { useToast } from '../../context/ToastContext';

export default function ShopsPage() {
  const workspace = useCharityWorkspace();
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [town, setTown] = useState('');
  const [practiceShops, setPracticeShops] = useState(loadPractice().shops);
  const [busy, setBusy] = useState(false);
  const [listingOn, setListingOn] = useState(false);
  const [postcode, setPostcode] = useState('');
  const [address, setAddress] = useState('');
  const [hours, setHours] = useState('');
  const [ageDays, setAgeDays] = useState(14);
  const [settingsTown, setSettingsTown] = useState('');
  const [railRatio, setRailRatio] = useState(0.4);
  const [threshold, setThreshold] = useState(25);
  const [postage, setPostage] = useState(3.95);
  const [commissionPct, setCommissionPct] = useState(6);

  useEffect(() => {
    if (workspace.mode === 'practice' || workspace.mode === 'offline') {
      const stored = loadPractice();
      setPracticeShops(stored.shops);
      const shop = stored.shops.find((entry) => entry.id === stored.activeShopId) ?? stored.shops[0];
      if (shop) {
        setListingOn(shop.publicListing);
        setPostcode(shop.postcode);
        setAddress(shop.address);
        setHours(shop.openingHours);
        setAgeDays(shop.listingMaxAgeDays);
        setSettingsTown(shop.town);
        setRailRatio(shop.railRatio ?? 0.4);
        setThreshold(shop.sendOnlineThresholdGbp ?? 25);
        setPostage(shop.postageGbp ?? 3.95);
        setCommissionPct(Math.round((shop.commissionRate ?? 0.06) * 100));
      }
    }
  }, [workspace.mode]);

  useEffect(() => {
    if (workspace.mode !== 'remote' || !workspace.activeShop) return;
    const shop = workspace.activeShop;
    setListingOn(shop.public_listing);
    setPostcode(shop.postcode ?? '');
    setAddress(shop.address ?? '');
    setHours(shop.opening_hours ?? '');
    setAgeDays(shop.listing_max_age_days ?? 14);
    setSettingsTown(shop.town ?? '');
    setRailRatio(Number(shop.rail_ratio ?? 0.4));
    setThreshold(Number(shop.send_online_threshold_gbp ?? 25));
    setPostage(Number(shop.postage_gbp ?? 3.95));
    setCommissionPct(Math.round(Number(shop.commission_rate ?? 0.06) * 100));
  }, [workspace.mode, workspace.activeShop]);

  const shops = workspace.mode === 'remote' ? workspace.shops : practiceShops;
  const seats = workspace.organisation?.plan === 'charity_shop' ? workspace.organisation.paid_shop_seats : 1;
  const pilot = workspace.mode !== 'remote' || workspace.organisation?.plan !== 'charity_shop';

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      if (workspace.mode === 'remote' && workspace.organisation) {
        if (!workspace.canAdminChain) {
          showToast('A chain admin adds shops', 'error');
          return;
        }
        await addShop({ organisationId: workspace.organisation.id, name, town });
        await workspace.refresh();
      } else {
        const next = updatePractice((state) => {
          state.shops.push({
            id: crypto.randomUUID(),
            name: name.trim(),
            town: town.trim(),
            postcode: '',
            address: '',
            openingHours: '',
            publicListing: false,
            listingMaxAgeDays: 14,
            railRatio: 0.4,
            sendOnlineThresholdGbp: 25,
            outcomes: [],
            depositFlatGbp: 2,
            holdHours: 24,
            donorMessagesEnabled: false,
            donorTemplate: 'Your {item} sold for £{price}. If Gift Aid applies, the claim is 25p per £1. This is not an HMRC submission.',
            postageGbp: 3.95,
            commissionRate: 0.06,
          });
        });
        setPracticeShops(next.shops);
      }
      setName('');
      setTown('');
      showToast('Shop added', 'success');
    } catch (err) {
      showToast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <CharityShell notice={workspace.notice}>
      <h1 className="text-2xl font-bold">Shops</h1>
      <p className="text-sm text-gray-600 mt-1 mb-5 max-w-2xl">
        {pilot
          ? 'The free pilot covers one shop and unlimited pricing. Add more shops when you pay £29 a month for each extra shop.'
          : `This plan covers ${seats} shop${seats === 1 ? '' : 's'} at a flat monthly fee, with unlimited pricing on each.`}
      </p>
      <ul className="bg-white border border-gray-200 rounded-xl divide-y mb-6">
        {shops.map((shop) => (
          <li key={shop.id} className="p-4">
            <p className="font-medium">{shop.name}</p>
            <p className="text-sm text-gray-500">{shop.town || 'Town not set'}</p>
            <p className="text-xs text-gray-500 mt-1">
              {'public_listing' in shop ? (shop.public_listing ? 'On the public rail' : 'Not on the public rail') : shop.publicListing ? 'On the public rail' : 'Not on the public rail'}
            </p>
          </li>
        ))}
      </ul>
      {workspace.mode !== 'setup' && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              setBusy(true);
              try {
                if (workspace.mode === 'remote' && workspace.activeShop) {
                  await updateShopListing({
                    shopId: workspace.activeShop.id,
                    publicListing: listingOn,
                    town: settingsTown,
                    postcode,
                    address,
                    openingHours: hours,
                    listingMaxAgeDays: ageDays,
                    railRatio,
                    sendOnlineThresholdGbp: threshold,
                    postageGbp: postage,
                    commissionRate: clampCommission(commissionPct / 100),
                  });
                  await workspace.refresh();
                } else {
                  const next = updatePractice((state) => {
                    const shop = state.shops.find((entry) => entry.id === state.activeShopId) ?? state.shops[0];
                    if (!shop) return;
                    shop.publicListing = listingOn;
                    shop.town = settingsTown.trim();
                    shop.postcode = postcode.trim();
                    shop.address = address.trim();
                    shop.openingHours = hours.trim();
                    shop.listingMaxAgeDays = Math.min(60, Math.max(1, ageDays || 14));
                    shop.railRatio = Math.min(0.85, Math.max(0.15, railRatio || 0.4));
                    shop.sendOnlineThresholdGbp = Math.max(1, threshold || 25);
                    shop.postageGbp = Math.max(0, postage || 0);
                    shop.commissionRate = clampCommission(commissionPct / 100);
                  });
                  setPracticeShops(next.shops);
                }
                showToast(listingOn ? 'Public rail is on for this shop' : 'Public rail is off', 'success');
              } catch (err) {
                showToast(errorText(err), 'error');
              } finally {
                setBusy(false);
              }
            })();
          }}
          className="bg-white border border-gray-200 rounded-xl p-4 grid gap-3 mb-6"
        >
          <h2 className="font-semibold">Public live rail</h2>
          <p className="text-xs text-gray-500">
            Suggested ratio from recorded sold outcomes on this browser: {suggestRailRatio(railRatio, (loadPractice().shops.find((shop) => shop.id === loadPractice().activeShopId)?.outcomes) ?? []).toFixed(2)}. This is a rule, not a trained model. It does not change the ratio until you save.
          </p>
          <p className="text-sm text-gray-600">
            Off by default. When it is on, priced items can appear on /browse with the rail price, shop, and town.
            Visitors do not see the online estimate or the send-online flag. Hide a single item, or mark it sold, from Priced items.
          </p>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={listingOn} onChange={(event) => setListingOn(event.target.checked)} />
            List this shop on the public rail
          </label>
          <label className="text-sm font-medium">
            Town
            <input value={settingsTown} onChange={(event) => setSettingsTown(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Postcode
            <input value={postcode} onChange={(event) => setPostcode(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Address
            <input value={address} onChange={(event) => setAddress(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Opening hours
            <input value={hours} onChange={(event) => setHours(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" placeholder="Mon–Sat 10:00–17:00" />
          </label>
          <label className="text-sm font-medium">
            Rail ratio (share of the online figure, for about 14 days)
            <input
              type="number"
              min={0.15}
              max={0.85}
              step={0.05}
              value={railRatio}
              onChange={(event) => setRailRatio(Number(event.target.value))}
              className="mt-1 w-28 border border-gray-300 rounded-md px-3 py-2"
            />
          </label>
          <label className="text-sm font-medium">
            High-value threshold £
            <input
              type="number"
              min={1}
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
              className="mt-1 w-28 border border-gray-300 rounded-md px-3 py-2"
            />
          </label>
          <label className="text-sm font-medium">
            Postage for buy-and-post £
            <input
              type="number"
              min={0}
              step={0.01}
              value={postage}
              onChange={(event) => setPostage(Number(event.target.value))}
              className="mt-1 w-28 border border-gray-300 rounded-md px-3 py-2"
            />
          </label>
          <label className="text-sm font-medium">
            Commission % (5–8, not collected)
            <input
              type="number"
              min={5}
              max={8}
              value={commissionPct}
              onChange={(event) => setCommissionPct(Number(event.target.value))}
              className="mt-1 w-28 border border-gray-300 rounded-md px-3 py-2"
            />
          </label>
          <p className="text-xs text-gray-500">Default 6%. This is a placeholder application fee. Stripe test mode only. Connect onboarding is not live.</p>
          <label className="text-sm font-medium">
            Hide items after (days)
            <input
              type="number"
              min={1}
              max={60}
              value={ageDays}
              onChange={(event) => setAgeDays(Number(event.target.value))}
              className="mt-1 w-28 border border-gray-300 rounded-md px-3 py-2"
            />
          </label>
          <button type="submit" disabled={busy} className="justify-self-start bg-[#1a3d2b] text-white text-sm font-semibold px-4 py-2 rounded-md disabled:opacity-50">
            Save rail settings
          </button>
        </form>
      )}
      {workspace.mode === 'setup' ? (
        <Link to="/shop/setup" className="text-sm font-semibold text-[#1a3d2b]">
          Set up the charity first
        </Link>
      ) : (
        <form onSubmit={(event) => void add(event)} className="bg-white border border-gray-200 rounded-xl p-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Shop name
            <input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Town
            <input value={town} onChange={(event) => setTown(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className="bg-[#1a3d2b] text-white text-sm font-semibold px-4 py-2 rounded-md disabled:opacity-50">
              Add a shop
            </button>
          </div>
        </form>
      )}
    </CharityShell>
  );
}
