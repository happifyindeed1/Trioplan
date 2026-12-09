// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentRunResult, DevilsAdvocateReport, EventPlan } from '../types/planner';
import { exportFileName, planToJson, planToMarkdown } from '../utils/exportPlan';
import {
  MAX_SAVED_PLANS,
  STORAGE_KEY,
  deleteRun,
  loadSavedRuns,
  saveRun,
  updateChecklistItem,
} from '../utils/storage';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  quota = Infinity;
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  setItem(k: string, v: string) {
    if (v.length > this.quota) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
}

const audit: DevilsAdvocateReport = {
  approved: true,
  riskScore: 22,
  verdict: 'Solid.',
  issuesFound: [],
  strengths: [],
};

const plan: EventPlan = {
  summary: 'A | tricky summary',
  schedule: [
    { id: 's1', startTime: '09:00', endTime: '10:00', title: 'Opening', owner: 'Ana', location: 'Hall', notes: 'Welcome' },
  ],
  budgetSplit: [
    { id: 'b1', category: 'Venue', item: 'Hall', estimatedCost: 60000, priority: 'essential', rationale: 'Needed' },
    { id: 'b2', category: 'Food', item: 'Lunch', estimatedCost: 40000, priority: 'flexible', rationale: 'Guests' },
  ],
  checklist: [
    { id: 'c1', task: 'Book hall', phase: 'pre-event', owner: 'Ana', dueOffset: 'T-30d', completed: false },
    { id: 'c2', task: 'Welcome guests', phase: 'day-of', owner: 'Bo', dueOffset: 'T-0', completed: true },
  ],
};

function makeResult(name = 'Tech Fest'): AgentRunResult {
  return {
    input: { eventType: name, date: '2027-01-15', budget: 120000, guests: 50, currency: 'INR' },
    mastermind: { eventSummary: '', strategyNotes: '', budgetGuidelines: [], tasks: [] },
    draft1: plan,
    audit1: audit,
    deterministicIssuesDraft1: [],
    finalPlan: plan,
    finalAudit: audit,
    deterministicIssuesFinal: [],
    revisionsUsed: 1,
    logs: [
      {
        id: 'l1',
        timestamp: '2027-01-01T10:00:00.000Z',
        agent: 'Mastermind',
        stage: 'strategy',
        status: 'passed',
        summary: 'Blueprint ready',
        payload: { huge: 'blob' },
      },
    ],
    changesMade: ['Trimmed catering'],
  };
}

describe('exportPlan', () => {
  it('formats markdown with metrics, escaped pipes, totals, checkbox state and sanitized newlines', () => {
    const r = makeResult();
    r.input.notes = 'Line 1\nLine 2';
    r.finalPlan = {
      ...plan,
      checklist: [
        { id: 'c1', task: 'Book hall\nConfirm keys', phase: 'pre-event', owner: 'Ana', dueOffset: 'T-30d', completed: false },
        { id: 'c2', task: 'Welcome guests', phase: 'day-of', owner: 'Bo', dueOffset: 'T-0', completed: true },
      ],
    };

    const md = planToMarkdown(r);
    expect(md).toContain('# Tech Fest - Verified Event Plan');
    expect(md).toContain('- **Allocated:** INR 100,000');
    expect(md).toContain('- **Remaining:** INR 20,000');
    expect(md).toContain('- **Cost per Guest:** INR 2,000');
    expect(md).toContain('- **Utilization:** 83%');
    expect(md).toContain('- **Notes:** Line 1 Line 2');
    expect(md).toContain('## Schedule');
    expect(md).toContain('| 09:00 - 10:00 | Opening | Ana | Hall | Welcome |');
    expect(md).toContain('## Budget Split');
    expect(md).toContain('**INR 100,000**');
    expect(md).toContain('- [ ] Book hall Confirm keys (Ana, T-30d)');
    expect(md).toContain('- [x] Welcome guests (Bo, T-0)');
    expect(md).toContain('- Trimmed catering');
  });

  it('produces round-trippable JSON and a safe filename', () => {
    const r = makeResult('AI Workshop: Day #1!');
    expect(JSON.parse(planToJson(r)).input.eventType).toBe('AI Workshop: Day #1!');
    expect(exportFileName(r, 'md')).toBe('trioplan-ai-workshop-day-1-2027-01-15.md');
  });
});

describe('storage', () => {
  let store: MemoryStorage;
  beforeEach(() => {
    store = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true });
  });

  it('saves and loads a run, newest first', () => {
    saveRun(makeResult('A'));
    saveRun(makeResult('B'));
    const runs = loadSavedRuns();
    expect(runs.map((r) => r.result.input.eventType)).toEqual(['B', 'A']);
  });

  it('keeps only the latest 10', () => {
    for (let i = 0; i < 13; i++) saveRun(makeResult(`E${i}`));
    const runs = loadSavedRuns();
    expect(runs).toHaveLength(MAX_SAVED_PLANS);
    expect(runs[0].result.input.eventType).toBe('E12');
  });

  it('persists checklist toggles and cleanly removes key when deleting last run', () => {
    const entry = saveRun(makeResult())!;
    expect(updateChecklistItem(entry.id, 'c1', true)).toBe(true);
    expect(loadSavedRuns()[0].result.finalPlan.checklist[0].completed).toBe(true);
    expect(deleteRun(entry.id)).toHaveLength(0);
    expect(loadSavedRuns()).toHaveLength(0);
    expect(store.getItem(STORAGE_KEY)).toBeNull();
  });

  it('strips payload from stored logs while preserving metadata', () => {
    const original = makeResult();
    const entry = saveRun(original)!;
    expect(original.logs[0].payload).toEqual({ huge: 'blob' });
    expect(entry.result.logs[0].payload).toBeUndefined();
    expect(entry.result.logs[0].summary).toBe('Blueprint ready');
    expect(loadSavedRuns()[0].result.logs[0].payload).toBeUndefined();
  });

  it('handles corrupt JSON and skips partial saved entries', () => {
    store.setItem(STORAGE_KEY, '{not json');
    expect(loadSavedRuns()).toEqual([]);

    const valid = { id: 'ok', savedAt: '2027-01-01T00:00:00.000Z', result: makeResult('Valid') };
    const missingAudit1 = {
      id: 'bad1',
      savedAt: '2027-01-01T00:00:00.000Z',
      result: { input: valid.result.input, finalPlan: plan },
    };
    const missingDraft1 = {
      id: 'bad2',
      savedAt: '2027-01-01T00:00:00.000Z',
      result: { ...valid.result, draft1: null },
    };
    store.setItem(STORAGE_KEY, JSON.stringify([missingAudit1, valid, missingDraft1]));
    const loaded = loadSavedRuns();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('ok');
  });

  it('preserves existing saved runs when a new save hits quota limit', () => {
    saveRun(makeResult('Existing'));
    const existingRaw = store.getItem(STORAGE_KEY)!;
    store.quota = existingRaw.length;
    expect(saveRun(makeResult('TooBigEventNameExceedingQuota'))).toBeNull();
    expect(store.getItem(STORAGE_KEY)).toBe(existingRaw);
    expect(loadSavedRuns().map((r) => r.result.input.eventType)).toEqual(['Existing']);
  });
});
