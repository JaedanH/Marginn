import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { addShop, errorText } from '../../charity/api';
import { loadPractice, updatePractice } from '../../charity/practiceStore';
import { useToast } from '../../context/ToastContext';

export default function ShopsPage() {
  const workspace = useCharityWorkspace();
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [town, setTown] = useState('');
  const [practiceShops, setPracticeShops] = useState(loadPractice().shops);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (workspace.mode === 'practice' || workspace.mode === 'offline') {
      setPracticeShops(loadPractice().shops);
    }
  }, [workspace.mode]);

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
          state.shops.push({ id: crypto.randomUUID(), name: name.trim(), town: town.trim() || 'This browser' });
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
          </li>
        ))}
      </ul>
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
