import type { AgentRunResult, DeterministicIssue, EventPlan } from '../types/planner';

export const STORAGE_KEY = 'trioplan.savedPlans.v1';
export const MAX_SAVED_PLANS = 10;

export interface SavedRun {
  id: string;
  savedAt: string;
  result: AgentRunResult;
}

function getStore(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function isPlanShape(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const plan = value as Record<string, unknown>;
  return (
    Array.isArray(plan.schedule) &&
    Array.isArray(plan.budgetSplit) &&
    Array.isArray(plan.checklist)
  );
}

function isAuditShape(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const audit = value as Record<string, unknown>;
  return Array.isArray(audit.issuesFound) && typeof audit.riskScore === 'number';
}

function isSavedRun(value: unknown): value is SavedRun {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || typeof v.savedAt !== 'string') return false;
  const r = v.result as Record<string, unknown> | undefined;
  if (typeof r !== 'object' || r === null) return false;

  const input = r.input as Record<string, unknown> | undefined;
  if (
    typeof input !== 'object' ||
    input === null ||
    typeof input.eventType !== 'string' ||
    typeof input.date !== 'string' ||
    typeof input.budget !== 'number' ||
    typeof input.guests !== 'number'
  ) {
    return false;
  }

  return (
    isPlanShape(r.finalPlan) &&
    isPlanShape(r.draft1) &&
    isAuditShape(r.audit1) &&
    isAuditShape(r.finalAudit) &&
    Array.isArray(r.deterministicIssuesDraft1) &&
    Array.isArray(r.deterministicIssuesFinal) &&
    Array.isArray(r.logs) &&
    Array.isArray(r.changesMade) &&
    typeof r.revisionsUsed === 'number'
  );
}

/** Loads saved runs (newest first). Never throws; returns [] on any error. */
export function loadSavedRuns(): SavedRun[] {
  const store = getStore();
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSavedRun).slice(0, MAX_SAVED_PLANS);
  } catch {
    return [];
  }
}

function persist(runs: SavedRun[]): boolean {
  const store = getStore();
  if (!store) return false;
  if (runs.length === 0) {
    try {
      store.removeItem(STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }
  let list = runs.slice(0, MAX_SAVED_PLANS);
  // On quota errors, drop the oldest entries until it fits.
  while (list.length > 0) {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch {
      list = list.slice(0, -1);
    }
  }
  return false;
}

function newId(): string {
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function stripLogPayloads(result: AgentRunResult): AgentRunResult {
  return {
    ...result,
    logs: result.logs.map(({ id, timestamp, agent, stage, status, summary }) => ({
      id,
      timestamp,
      agent,
      stage,
      status,
      summary,
    })),
  };
}

/** Saves a run (inserts, or replaces when `id` matches). Returns the stored entry or null. */
export function saveRun(result: AgentRunResult, id?: string): SavedRun | null {
  const runs = loadSavedRuns();
  const entry: SavedRun = {
    id: id ?? newId(),
    savedAt: new Date().toISOString(),
    result: stripLogPayloads(result),
  };
  const others = runs.filter((r) => r.id !== entry.id);
  const ok = persist([entry, ...others]);
  return ok ? entry : null;
}

/** Updates a checklist item's completed flag within a saved run. */
export function updateChecklistItem(id: string, itemId: string, completed: boolean): boolean {
  const runs = loadSavedRuns();
  const target = runs.find((r) => r.id === id);
  if (!target) return false;
  const next = runs.map((r) =>
    r.id === id
      ? {
          ...r,
          result: {
            ...r.result,
            finalPlan: {
              ...r.result.finalPlan,
              checklist: r.result.finalPlan.checklist.map((c) =>
                c.id === itemId ? { ...c, completed } : c
              ),
            },
          },
        }
      : r
  );
  return persist(next);
}

/** Updates a saved run's finalPlan and deterministicIssuesFinal after inline user edits. */
export function updateSavedFinalPlan(
  id: string,
  finalPlan: EventPlan,
  deterministicIssuesFinal: DeterministicIssue[]
): boolean {
  const runs = loadSavedRuns();
  const target = runs.find((r) => r.id === id);
  if (!target) return false;
  const next = runs.map((r) =>
    r.id === id
      ? {
          ...r,
          result: {
            ...r.result,
            finalPlan,
            deterministicIssuesFinal,
          },
        }
      : r
  );
  return persist(next);
}

export function deleteRun(id: string): SavedRun[] {
  const next = loadSavedRuns().filter((r) => r.id !== id);
  persist(next);
  return next;
}
