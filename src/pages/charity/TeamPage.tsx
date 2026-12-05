import { useEffect, useState } from 'react';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { errorText, inviteMember, loadTeam, revokeInvite, type CharityMembership } from '../../charity/api';
import { loadPractice, updatePractice, type PracticeMember } from '../../charity/practiceStore';
import { useToast } from '../../context/ToastContext';

export default function TeamPage() {
  const workspace = useCharityWorkspace();
  const { showToast } = useToast();
  const [members, setMembers] = useState<Array<CharityMembership | PracticeMember>>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'volunteer' | 'shop_manager' | 'chain_admin'>('volunteer');
  const [shopId, setShopId] = useState('');
  const [busy, setBusy] = useState(false);

  const remote = workspace.mode === 'remote';

  useEffect(() => {
    if (workspace.mode === 'loading') return;
    if (!remote) {
      setMembers(loadPractice().members);
      return;
    }
    if (!workspace.organisation) return;
    loadTeam(workspace.organisation.id)
      .then(setMembers)
      .catch((err) => showToast(errorText(err), 'error'));
  }, [workspace.mode, workspace.organisation, remote, showToast]);

  useEffect(() => {
    if (workspace.activeShop && !shopId) setShopId(workspace.activeShop.id);
  }, [workspace.activeShop, shopId]);

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!workspace.canManage) {
      showToast('Only a manager can invite people', 'error');
      return;
    }
    const cleaned = email.trim().toLowerCase();
    if (!cleaned.includes('@')) {
      showToast('Enter an email address', 'error');
      return;
    }
    if (role !== 'chain_admin' && remote && !shopId) {
      showToast('Choose a shop for this person', 'error');
      return;
    }
    setBusy(true);
    try {
      if (remote && workspace.organisation) {
        await inviteMember({
          organisationId: workspace.organisation.id,
          shopId: role === 'chain_admin' ? null : shopId,
          email: cleaned,
          role,
        });
        setMembers(await loadTeam(workspace.organisation.id));
      } else {
        const next = updatePractice((state) => {
          state.members.push({
            id: crypto.randomUUID(),
            email: cleaned,
            role,
            shopId: role === 'chain_admin' ? null : state.activeShopId,
            status: 'invited',
          });
        });
        setMembers(next.members);
      }
      setEmail('');
      showToast('Invite saved. They join when they sign up with this email.', 'success');
    } catch (err) {
      showToast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeInvite = async (member: CharityMembership | PracticeMember) => {
    try {
      if (remote && 'status' in member && member.status === 'invited') {
        await revokeInvite(member.id);
        if (workspace.organisation) setMembers(await loadTeam(workspace.organisation.id));
      } else if (!remote) {
        const next = updatePractice((state) => {
          state.members = state.members.filter((row) => row.id !== member.id);
        });
        setMembers(next.members);
      }
    } catch (err) {
      showToast(errorText(err), 'error');
    }
  };

  return (
    <CharityShell notice={workspace.notice}>
      <h1 className="text-2xl font-bold">Team</h1>
      <p className="text-sm text-gray-600 mt-1 mb-5 max-w-2xl">
        Managers and volunteers each sign in with their own email. An invite stays pending until that person creates an account with the same address. Practice invites stay on this browser only.
      </p>

      {workspace.canManage && (
        <form onSubmit={(event) => void invite(event)} className="bg-white border border-gray-200 rounded-xl p-4 grid gap-3 sm:grid-cols-2 mb-6">
          <label className="text-sm font-medium sm:col-span-2">
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2"
              placeholder="volunteer@example.com"
            />
          </label>
          <label className="text-sm font-medium">
            Role
            <select
              className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2 bg-white"
              value={role}
              onChange={(event) => setRole(event.target.value as typeof role)}
            >
              <option value="volunteer">Volunteer</option>
              <option value="shop_manager">Shop manager</option>
              {workspace.canAdminChain && <option value="chain_admin">Chain admin</option>}
            </select>
          </label>
          {remote && role !== 'chain_admin' && (
            <label className="text-sm font-medium">
              Shop
              <select
                className="mt-1 w-full border border-gray-300 rounded-md px-3 py-2 bg-white"
                value={shopId}
                onChange={(event) => setShopId(event.target.value)}
              >
                {workspace.shops.map((shop) => (
                  <option key={shop.id} value={shop.id}>
                    {shop.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className="bg-[#1a3d2b] text-white text-sm font-semibold px-4 py-2 rounded-md disabled:opacity-50">
              {busy ? 'Saving…' : 'Invite'}
            </button>
          </div>
        </form>
      )}

      <ul className="bg-white border border-gray-200 rounded-xl divide-y">
        {members.length === 0 && <li className="p-4 text-sm text-gray-500">No invites yet.</li>}
        {members.map((member) => (
          <li key={member.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium text-sm">{member.email}</p>
              <p className="text-xs text-gray-500 capitalize">
                {member.role.replace('_', ' ')} · {'status' in member ? member.status : 'invited'}
              </p>
            </div>
            {'status' in member && member.status !== 'invited' ? null : (
              <button type="button" onClick={() => void removeInvite(member)} className="text-sm text-red-700">
                Remove invite
              </button>
            )}
          </li>
        ))}
      </ul>
    </CharityShell>
  );
}
