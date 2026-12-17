import { ensureBuiltins, sampleWorkflow, type WorkflowState } from './workflow';

const KEY = 'marginn.listing.workflow.v1';

function storageKey(shopId: string): string {
  return `${KEY}:${shopId}`;
}

export function loadLocal(organisationId: string, shopId: string, nowMs = Date.now()): WorkflowState {
  try {
    const raw = sessionStorage.getItem(storageKey(shopId));
    if (!raw) return sampleWorkflow({ organisationId, shopId, nowMs });
    const parsed = JSON.parse(raw) as Partial<WorkflowState>;
    if (!Array.isArray(parsed.listings) || !Array.isArray(parsed.strategies)) {
      return sampleWorkflow({ organisationId, shopId, nowMs });
    }
    return ensureBuiltins({ listings: parsed.listings, strategies: parsed.strategies }, organisationId);
  } catch {
    return sampleWorkflow({ organisationId, shopId, nowMs });
  }
}

export function saveLocal(shopId: string, state: WorkflowState): void {
  sessionStorage.setItem(storageKey(shopId), JSON.stringify(state));
}
