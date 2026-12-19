import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, schemaMissing } from '../charity/api';
import { useCharityWorkspace } from '../charity/useCharityWorkspace';
import { useAuth } from '../context/AuthContext';
import { delistOfficial, syncSoldOrders } from './channelClient.ts';
import { appendDelists, matchChannelSales, planDelists, type SoldOn } from './delist.ts';
import { attemptExport } from './exportAdapter.ts';
import { loadLocal, saveLocal } from './localStore.ts';
import { writeAuditLog } from './auditLog.ts';
import { recordAudit } from './parityStore.ts';
import { deleteRemoteStrategy, loadRemote, saveRemoteListing, saveRemoteStrategy } from './remote.ts';
import { runDueReprices, setFloorPrice } from './reprice.ts';
import { supabaseFunctionUrl } from '../lib/supabaseFunctions';
import { onComponentSold } from '../outfits/bundles.ts';
import { loadBundles, saveBundles } from '../outfits/store.ts';
import { edgeFunctionAuthHeaders, supabase } from '../supabaseClient';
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
  type WorkflowListing,
  type WorkflowState,
} from './workflow.ts';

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
  const [tablesMissing, setTablesMissing] = useState(false);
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
        setTablesMissing(workspace.schemaUnavailable);
        setNotice(workspace.schemaUnavailable ? migrationNotice() : practiceNotice());
        setReady(true);
        return;
      }
      try {
        const remote = await loadRemote(workspace.organisation.id, workspace.activeShop.id);
        if (cancel) return;
        setState(remote);
        setSource('remote');
        setTablesMissing(false);
        setNotice(null);
      } catch (err) {
        if (cancel) return;
        const local = loadLocal(workspace.organisation.id, workspace.activeShop.id);
        saveLocal(workspace.activeShop.id, local);
        setState(local);
        setSource('local');
        const missing = schemaMissing(asSchemaError(err));
        setTablesMissing(missing);
        setNotice(missing ? migrationNotice() : `${errorText(err)} Listings stay on this browser.`);
      }
      if (!cancel) setReady(true);
    };
    void load();
    return () => {
      cancel = true;
    };
  }, [workspace.mode, workspace.organisation, workspace.activeShop, workspace.schemaUnavailable, organisationId, shopId]);

  const revertOrNotice = useCallback((previous: WorkflowState, next: WorkflowState, err: unknown): string | null => {
    if (schemaMissing(asSchemaError(err))) {
      saveLocal(shopRef.current, next);
      sourceRef.current = 'local';
      setSource('local');
      setTablesMissing(true);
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
    const before = stateRef.current.listings.find((row) => row.id === id);
    const result = withListing(stateRef.current, id, (listing) => applyDetails(listing, details, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    if (error) return { ok: false as const, error };
    const previous = before;
    if (previous && previous.priceGbp !== result.listing.priceGbp) {
      recordAudit({
        id: crypto.randomUUID(),
        at,
        actor: user?.email ?? 'This browser',
        action: 'price_change',
        subject: result.listing.title,
        detail: `Price set to £${result.listing.priceGbp.toFixed(2)}.`,
        shopId,
      });
    }
    return { ok: true as const };
  }, [persistListing, shopId, user?.email]);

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
    if (!error) {
      recordAudit({
        id: crypto.randomUUID(),
        at,
        actor: user?.email ?? 'This browser',
        action: 'export',
        subject: result.listing.title,
        detail: `${marketplace} is ${attempt.status}.`,
        shopId,
      });
    }
    return error ? { ok: false as const, error } : { ok: true as const, listing: result.listing };
  }, [persistListing, shopId, user?.email]);

  const assignListingStrategy = useCallback(async (id: string, strategyId: string) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => assignStrategy(listing, strategyId, stateRef.current.strategies, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [persistListing]);

  const audit = useCallback((action: 'approve' | 'price_change' | 'export' | 'delist' | 'role_change', subject: string, detail: string) => {
    recordAudit({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      actor: user?.email ?? 'This browser',
      action,
      subject,
      detail,
      shopId,
    });
    if (sourceRef.current === 'remote') {
      void writeAuditLog({
        organisationId,
        shopId,
        action,
        subject,
        detail,
      });
    }
  }, [organisationId, shopId, user?.email]);

  const finishDelist = useCallback(async (listing: WorkflowListing, soldOn: SoldOn, at: string, state: WorkflowState) => {
    const records = [];
    for (const target of planDelists(listing, soldOn)) {
      records.push(await delistOfficial(listing, target.marketplace, target.externalId, at));
    }
    const nextListing = appendDelists(listing, records);
    const nextState = { ...state, listings: state.listings.map((row) => (row.id === nextListing.id ? nextListing : row)) };
    for (const record of records) audit('delist', nextListing.title, record.detail);
    const error = await persistListing(nextListing, nextState);
    if (error) return { ok: false as const, error };
    const failed = records.filter((row) => row.status !== 'delisted').length;
    return { ok: true as const, failed, listing: nextListing };
  }, [audit, persistListing]);

  const sellListing = useCallback(async (id: string, soldOn: SoldOn = 'marginn') => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => markSold(listing, at));
    if (!result.ok) return result;
    const flagged = onComponentSold(loadBundles(), id, at);
    saveBundles(flagged.bundles);
    return finishDelist(result.listing, soldOn, at, result.state);
  }, [finishDelist]);

  const retryDelist = useCallback(async (id: string, marketplace: MarketplaceId) => {
    const listing = stateRef.current.listings.find((row) => row.id === id);
    if (!listing) return { ok: false as const, error: 'Listing not found.' };
    const at = new Date().toISOString();
    const externalId = listing.exports.find((row) => row.marketplace === marketplace)?.externalId ?? null;
    const record = await delistOfficial(listing, marketplace, externalId, at);
    const nextListing = appendDelists(listing, [record]);
    const nextState = { ...stateRef.current, listings: stateRef.current.listings.map((row) => (row.id === id ? nextListing : row)) };
    audit('delist', listing.title, record.detail);
    const error = await persistListing(nextListing, nextState);
    return error ? { ok: false as const, error } : { ok: true as const, record };
  }, [audit, persistListing]);

  const runReprices = useCallback(async () => {
    const now = new Date().toISOString();
    let run = runDueReprices(stateRef.current.listings, stateRef.current.strategies, now);
    let note = 'Checked in this browser.';
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        const headers = await edgeFunctionAuthHeaders();
        const response = await fetch(supabaseFunctionUrl('listing-reprice-relist'), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            listings: stateRef.current.listings,
            strategies: stateRef.current.strategies,
            now,
          }),
        });
        if (response.ok) {
          const body = await response.json() as { listings?: WorkflowListing[]; events?: typeof run.events; checked?: number; changed?: number };
          if (Array.isArray(body.listings) && Array.isArray(body.events)) {
            run = {
              listings: body.listings,
              events: body.events,
              checked: body.checked ?? run.checked,
              changed: body.changed ?? body.events.length,
            };
            note = 'Checked with the listing-reprice-relist function.';
          }
        } else {
          note = 'The reprice function was not reached. This check ran in the browser.';
        }
      }
    } catch {
      note = 'The reprice function was not reached. This check ran in the browser.';
    }
    const next = { ...stateRef.current, listings: run.listings };
    const previous = stateRef.current;
    stateRef.current = next;
    setState(next);
    if (sourceRef.current !== 'remote') saveLocal(shopRef.current, next);
    else {
      try {
        for (const event of run.events) {
          const listing = next.listings.find((row) => row.id === event.listingId);
          if (listing) await saveRemoteListing(listing);
          audit('price_change', event.title, event.detail);
        }
      } catch (err) {
        const error = revertOrNotice(previous, next, err);
        if (error) return { ok: false as const, error };
      }
    }
    if (sourceRef.current !== 'remote') {
      for (const event of run.events) audit('price_change', event.title, event.detail);
    }
    return { ok: true as const, ...run, note };
  }, [audit, revertOrNotice]);

  const saveFloor = useCallback(async (id: string, floor: number | null) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => setFloorPrice(listing, floor, at));
    if (!result.ok) return result;
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [persistListing]);

  const markManual = useCallback(async (id: string, marketplace: MarketplaceId) => {
    const at = new Date().toISOString();
    const result = withListing(stateRef.current, id, (listing) => applyExportResult(listing, marketplace, {
      status: 'exported',
      externalId: 'manual',
      failureReason: null,
    }, at));
    if (!result.ok) return result;
    audit('export', result.listing.title, `Marked as listed by hand on ${marketplace}.`);
    const error = await persistListing(result.listing, result.state);
    return error ? { ok: false as const, error } : { ok: true as const };
  }, [audit, persistListing]);

  const syncSales = useCallback(async () => {
    const report = await syncSoldOrders();
    const matches = matchChannelSales(stateRef.current.listings, report.sales);
    let failed = 0;
    for (const match of matches) {
      const sold = await sellListing(match.listingId, match.marketplace);
      if (!sold.ok) return sold;
      failed += sold.failed;
    }
    return { ok: true as const, note: report.note, matched: matches.length, failed };
  }, [sellListing]);

  const approve = useCallback(async (id: string, strategyId: string) => {
    const result = approveAndAdvance(stateRef.current, id, strategyId, new Date().toISOString());
    if (!result.ok) return result;
    const listing = result.state.listings.find((row) => row.id === id);
    if (!listing) return { ok: false as const, error: 'Listing not found.' };
    const error = await persistListing(listing, result.state);
    if (error) return { ok: false as const, error };
    audit('approve', listing.title, 'Approved and marked active.');
    return { ok: true as const, nextId: result.nextId };
  }, [audit, persistListing]);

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
    tablesMissing,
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
    retryDelist,
    runReprices,
    saveFloor,
    markManual,
    syncSales,
    approve,
    saveStrategy: saveStrategyRow,
    deleteStrategy,
  };
}
