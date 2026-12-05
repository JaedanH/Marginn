import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { createOrganisation, errorText } from '../../charity/api';
import { useToast } from '../../context/ToastContext';

export default function SetupPage() {
  const workspace = useCharityWorkspace();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [town, setTown] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await createOrganisation({ name, shopName, town });
      await workspace.refresh();
      showToast('Shop ready. Start pricing on the floor.', 'success');
      navigate('/shop');
    } catch (err) {
      showToast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <CharityShell notice={workspace.notice}>
      <h1 className="text-2xl font-bold">Set up your charity</h1>
      <p className="text-sm text-gray-600 mt-1 mb-5 max-w-xl">
        This creates the charity, the first shop, and makes you the admin. The free pilot includes that shop and unlimited pricing. Invite volunteers after this.
      </p>
      <form onSubmit={(event) => void submit(event)} className="bg-white border border-gray-200 rounded-xl p-5 grid gap-4 max-w-lg">
        <label className="text-sm font-medium">
          Charity name
          <input required value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" />
        </label>
        <label className="text-sm font-medium">
          First shop
          <input required value={shopName} onChange={(event) => setShopName(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" placeholder="High street shop" />
        </label>
        <label className="text-sm font-medium">
          Town
          <input value={town} onChange={(event) => setTown(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2" />
        </label>
        <button type="submit" disabled={busy || !workspace.user} className="bg-[#1a3d2b] text-white font-semibold py-3 rounded-md disabled:opacity-50">
          {workspace.user ? (busy ? 'Saving…' : 'Create shop') : 'Sign in to save a shop'}
        </button>
      </form>
    </CharityShell>
  );
}
