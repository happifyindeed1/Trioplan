import { MAX_SAVED_PLANS, STORAGE_KEY } from '../constants/config';
import type { AgentRunResult, DeterministicIssue, EventPlan } from '../types/planner';
import { isPlainObject } from './guards';

export { MAX_SAVED_PLANS, STORAGE_KEY };

const ID_RADIX = 36;
const RANDOM_ID_START = 2;
const RANDOM_ID_END = 8;

/** Persisted TrioPlan run entry stored in localStorage. */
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
  if (!isPlainObject(value)) return false;
  return (
    Array.isArray(value.schedule) &&
    Array.isArray(value.budgetSplit) &&
    Array.isArray(value.checklist)
  );
}

function isAuditShape(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  return Array.isArray(value.issuesFound) && typeof value.riskScore === 'number';
}

function isSavedRun(value: unknown): value is SavedRun {
  if (!isPlainObject(value)) return false;
  if (typeof value.id !== 'string' || typeof value.savedAt !== 'string') return false;
  if (!isPlainObject(value.result)) return false;

  const r = value.result;
  if (
    !isPlainObject(r.input) ||
    typeof r.input.eventType !== 'string' ||
    typeof r.input.date !== 'string' ||
    typeof r.input.budget !== 'number' ||
    typeof r.input.guests !== 'number'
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

/**
 * Loads saved runs (newest first). Never throws; returns [] on any error.
 *
 * @returns Validated array of saved runs capped at `MAX_SAVED_PLANS`.
 */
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
  return `run-${Date.now().toString(ID_RADIX)}-${Math.random()
    .toString(ID_RADIX)
    .slice(RANDOM_ID_START, RANDOM_ID_END)}`;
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

/**
 * Saves a run (inserts, or replaces when `id` matches). Returns the stored entry or null.
 *
 * @param result Completed agent run result to persist.
 * @param id Optional existing saved run ID to overwrite.
 * @returns Stored {@link SavedRun} entry, or null if persistence failed.
 */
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

/**
 * Updates a checklist item's completed flag within a saved run.
 *
 * @param id Identifier of the saved run.
 * @param itemId Identifier of the checklist item to update.
 * @param completed New completion state.
 * @returns True if the run was found and persisted successfully.
 */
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

/**
 * Updates a saved run's finalPlan and deterministicIssuesFinal after inline user edits.
 *
 * @param id Identifier of the saved run.
 * @param finalPlan Updated final event plan.
 * @param deterministicIssuesFinal Re-computed deterministic validation issues.
 * @returns True if the run was found and persisted successfully.
 */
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

/**
 * Removes a saved run by id and returns the updated list.
 *
 * @param id Identifier of the saved run to remove.
 * @returns Updated saved runs array.
 */
export function deleteRun(id: string): SavedRun[] {
  const next = loadSavedRuns().filter((r) => r.id !== id);
  persist(next);
  return next;
}
