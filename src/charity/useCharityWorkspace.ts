import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  acceptInvites,
  errorText,
  loadMyMemberships,
  loadOrganisation,
  loadShops,
  schemaMissing,
  type CharityMembership,
  type CharityOrganisation,
  type CharityShop,
} from './api';

const SHOP_KEY = 'marginn.charity.activeShop';

export type WorkspaceMode = 'loading' | 'practice' | 'offline' | 'setup' | 'remote';

export function useCharityWorkspace() {
  const { user, session } = useAuth();
  const [mode, setMode] = useState<WorkspaceMode>('loading');
  const [notice, setNotice] = useState<string | null>(null);
  const [organisation, setOrganisation] = useState<CharityOrganisation | null>(null);
  const [shops, setShops] = useState<CharityShop[]>([]);
  const [memberships, setMemberships] = useState<CharityMembership[]>([]);
  const [activeShopId, setActiveShopIdState] = useState<string | null>(null);
  const [schemaUnavailable, setSchemaUnavailable] = useState(false);

  const refresh = useCallback(async () => {
    if (!user) {
      setSchemaUnavailable(false);
      setMode('practice');
      setNotice(
        'Practice session on this browser. Sign in and set up a shop to save priced items. Nothing here is written to a charity.',
      );
      setOrganisation(null);
      setShops([]);
      setMemberships([]);
      setActiveShopIdState(null);
      return;
    }

    try {
      await acceptInvites();
      const rows = await loadMyMemberships();
      const mine = rows.filter((row) => row.user_id === user.id);
      if (mine.length === 0) {
        setSchemaUnavailable(false);
        setMode('setup');
        setNotice('This account is not on a shop yet. Set the charity up, or accept an invite sent to this email.');
        setOrganisation(null);
        setShops([]);
        setMemberships([]);
        setActiveShopIdState(null);
        return;
      }

      const primary = mine.find((row) => row.role === 'chain_admin') ?? mine[0];
      const orgId = primary.organisation_id;
      const [org, shopRows] = await Promise.all([
        loadOrganisation(orgId),
        loadShops(orgId),
      ]);
      setOrganisation(org);
      setShops(shopRows);
      setMemberships(mine);
      const stored = localStorage.getItem(SHOP_KEY);
      const allowed = shopRows.some((shop) => shop.id === stored);
      setActiveShopIdState(allowed ? stored : (shopRows[0]?.id ?? null));
      setSchemaUnavailable(false);
      setMode('remote');
      setNotice(null);
    } catch (err) {
      const asObj = err as { code?: string; message?: string };
      if (schemaMissing(asObj)) {
        setSchemaUnavailable(true);
        setMode('offline');
        setNotice(
          'You are signed in, but the charity shop tables are not in this database yet. Apply migration 20261205150000_charity_shop_accounts.sql. Until then this session stays on this browser and is labelled as practice data.',
        );
      } else {
        setSchemaUnavailable(false);
        setMode('offline');
        setNotice(`${errorText(err)} Pricing can continue on this browser only.`);
      }
      setOrganisation(null);
      setShops([]);
      setMemberships([]);
      setActiveShopIdState(null);
    }
  }, [user]);

  useEffect(() => {
    void refresh();
  }, [refresh, session?.access_token]);

  const setActiveShopId = (id: string) => {
    setActiveShopIdState(id);
    localStorage.setItem(SHOP_KEY, id);
  };

  const activeShop = shops.find((shop) => shop.id === activeShopId) ?? shops[0] ?? null;
  const orgMemberships = memberships.filter((row) => row.organisation_id === organisation?.id);
  const role = orgMemberships.some((row) => row.role === 'chain_admin')
    ? 'chain_admin'
    : orgMemberships.some((row) => row.role === 'shop_manager' && row.shop_id === activeShop?.id)
      ? 'shop_manager'
      : orgMemberships[0]?.role ?? null;
  const canManage = role === 'chain_admin' || role === 'shop_manager';
  const canAdminChain = role === 'chain_admin';

  return {
    mode,
    notice,
    schemaUnavailable,
    organisation,
    shops,
    memberships,
    activeShop,
    setActiveShopId,
    role,
    canManage: mode === 'practice' || mode === 'offline' ? true : canManage,
    canAdminChain: mode === 'practice' || mode === 'offline' ? true : canAdminChain,
    refresh,
    user,
    session,
  };
}
