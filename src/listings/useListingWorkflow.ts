import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, schemaMissing } from '../charity/api';
import { useCharityWorkspace } from '../charity/useCharityWorkspace';
import { useAuth } from '../context/AuthContext';
import { attemptExport } from './exportAdapter';
import { loadLocal, saveLocal } from './localStore';
import { deleteRemoteStrategy, loadRemote, saveRemoteListing, saveRemoteStrategy } from './remote';
import {
  applyDetails,
  applyExportResult,
  applyTracking,
  approveAndAdvance,
  assignStrategy,
  createDraft,
  markSold,
  migrationNotice,
  needsAttention,
  practiceNotice,
  qcQueue,
  recentListings,
  removeStrategy,
  saveStrategy,
  setTargetMarketplaces,
  withListing,
  type InternalTracking,
  type ListingDetails,
  type MarketplaceId,
  type SellingStrategy,
  type WorkflowState,
} from './workflow';

const EMPTY: WorkflowState = { listings: [], strategies: [] };

function asSchemaError(err: unknown): { code?: string; message?: string } {
  if (err && typeof err === 'object') {
    const row = err as { code?: string; message?: string };
    return { code: row.code, message: row.message };
  }
  return { message: errorText(err) };
}

export function useListingWorkflow() {
  const workspace = useCharityWorkspace();
  const { user } = useAuth();
  const organisationId = workspace.organisation?.id ?? 'practice-org';
  const shopId = workspace.activeShop?.id ?? 'practice-shop';
  const [state, setState] = useState<WorkflowState>(EMPTY);
  const [notice, setNotice] = useState<string | null>(null);
  const [source, setSource] = useState<'local' | 'remote'>('local');
  const [ready, setReady] = useState(false);
  const stateRef = useRef(state);
  const sourceRef = useRef(source);
  const shopRef = useRef(shopId);
  stateRef.current = state;
  sourceRef.current = source;
  shopRef.current = shopId;

  useEffect(() => {
    if (workspace.mode === 'loading') return;
    let cancel = false;
    const load = async () => {
      if (workspace.mode !== 'remote' || !workspace.organisation || !workspace.activeShop) {
        const local = loadLocal(organisationId, shopId);
        if (cancel) return;
        saveLocal(shopId, local);
        setState(local);
        setSource('local');
        setNotice(workspace.mode === 'offline' ? migrationNotice() : practiceNotice());
        setReady(true);
        return;
      }
      try {
        const remote = await loadRemote(workspace.organisation.id, workspace.activeShop.id);
        if (cancel) return;
        setState(remote);
        setSource('remote');
        setNotice(null);
      } catch (err) {
        if (cancel) return;
        const local = loadLocal(workspace.organisation.id, workspace.activeShop.id);
        saveLocal(workspace.activeShop.id, local);
        setState(local);
        setSource('local');
        setNotice(schemaMissing(asSchemaError(err)) ? migrationNotice() : `${errorText(err)} Listings stay on this browser.`);
      }
      if (!cancel) setReady(true);
    };
    void load();
    return () => {
      cancel = true;
    };
  }, [workspace.mode, workspace.organisation, workspace.activeShop, organisationId, shopId]);

  const revertOrNotice = useCallback((previous: WorkflowState, next: WorkflowState, err: unknown): string | null => {
    if (schemaMissing(asSchemaError(err))) {
      saveLocal(shopRef.current, next);
      sourceRef.current = 'local';
      setSource('local');
      setNotice(migrationNotice());
      return null;
    }
    stateRef.current = previous;
    setState(previous);
    return errorText(err);
  }, []);

  const persistListing = useCallback(async (listing: NonNullable<WorkflowState['listings'][number]>, next: WorkflowState) => {
    const previous = stateRef.current;
    stateRef.current = next;
    setState(next);
    if (sourceRef.current !== 'remote') {
      saveLocal(shopRef.current, next);
      return null;
    }
    try {
      await saveRemoteListing(listing);
      return null;
    } catch (err) {
      return revertOrNotice(previous, next, err);
    }
  }, [revertOrNotice]);

  const create = useCallback(async (input: { title: string; priceGbp: number; brand: string }) => {
    const creator = user?.email?.split('@')[0] || 'Volunteer';
    const result = createDraft(stateRef.current, {
      id: crypto.randomUUID(),
      organisationId,
      shopId,
      title: input.title,
      priceGbp: input.priceGbp,
      brand: input.brand,
      createdByName: creator,
      now: new Date().toISOString(),
    });
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    if (error) return { ok: false as const, error };
    return { ok: true as const, id: result.listing.id };
  }, [organisationId, persistListing, shopId, user?.email]);

  const saveDetails = useCallback(async (id: string, details: ListingDetails) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => applyDetails(listing, details, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [persistListing]);

  const saveTracking = useCallback(async (id: string, tracking: InternalTracking) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => applyTracking(listing, tracking, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [persistListing]);

  const setMarketplaces = useCallback(async (id: string, selected: MarketplaceId[]) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => setTargetMarketplaces(listing, selected, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [persistListing]);

  const retryExport = useCallback(async (id: string, marketplace: MarketplaceId) => {
    const listing = stateRef.current.listings.find((row) => row.id === id);
    if (!listing) return { ok: false as const, error: 'Listing not found.' };
    let attempt;
    try {
      attempt = await attemptExport(listing, marketplace);
    } catch (err) {
      attempt = {
        status: 'failed' as const,
        failureReason: `${errorText(err)} Nothing was published and nothing was scraped.`,
        externalId: null,
      };
    }
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (current) => applyExportResult(current, marketplace, attempt, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const, listing: result.listing };
  }, [persistListing]);

  const assignListingStrategy = useCallback(async (id: string, strategyId: string) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => assignStrategy(listing, strategyId, stateRef.current.strategies, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [persistListing]);

  const sellListing = useCallback(async (id: string) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => markSold(listing, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [persistListing]);

  const approve = useCallback(async (id: string, strategyId: string) => {
    const result = approveAndAdvance(stateRef.current, id, strategyId, new Date().toISOString());
    if (!result.ok) return result;
    const listing = result.state.listings.find((row) => row.id === id);
    if (!listing) return { ok: false as const, error: 'Listing not found.' };
    const error = await persistListing(listing, result.state);
    if (error) return { ok: false as const, error };
    return { ok: true as const, nextId: result.nextId };
  }, [persistListing]);

  const saveStrategyRow = useCallback(async (strategy: SellingStrategy) => {
    const result = saveStrategy(stateRef.current, strategy);
    if (!result.ok) return result;
    const previous = stateRef.current;
    stateRef.current = result.state;
    setState(result.state);
    if (sourceRef.current !== 'remote') {
      saveLocal(shopRef.current, result.state);
      return { ok: true as const };
    }
    try {
      await saveRemoteStrategy(strategy);
      return { ok: true as const };
    } catch (err) {
      const error = revertOrNotice(previous, result.state, err);
      return error ? { ok: false as const, error } : { ok: true as const };
    }
  }, [revertOrNotice]);

  const deleteStrategy = useCallback(async (id: string) => {
    const result = removeStrategy(stateRef.current, id);
    if (!result.ok) return result;
    const previous = stateRef.current;
    stateRef.current = result.state;
    setState(result.state);
    if (sourceRef.current !== 'remote') {
      saveLocal(shopRef.current, result.state);
      return { ok: true as const };
    }
    try {
      await deleteRemoteStrategy(id);
      const touched = result.state.listings.filter((row) => previous.listings.find((item) => item.id === row.id)?.strategyId === id);
      for (const listing of touched) {
        await saveRemoteListing(listing);
      }
      return { ok: true as const };
    } catch (err) {
      const error = revertOrNotice(previous, result.state, err);
      return error ? { ok: false as const, error } : { ok: true as const };
    }
  }, [revertOrNotice]);

  return {
    ready,
    notice,
    source,
    organisationId,
    shopId,
    listings: state.listings,
    strategies: state.strategies,
    recent: recentListings(state.listings),
    queue: qcQueue(state.listings),
    attention: needsAttention(state.listings),
    createDraft: create,
    saveDetails,
    saveTracking,
    setMarketplaces,
    retryExport,
    assignStrategy: assignListingStrategy,
    markSold: sellListing,
    approve,
    saveStrategy: saveStrategyRow,
    deleteStrategy,
  };
}
