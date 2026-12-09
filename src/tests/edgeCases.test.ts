// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { DevilsAdvocateReport, EventInput, EventPlan } from '../types/planner';
import { generateIcsContent } from '../utils/exportIcs';
import { loadSavedRuns, STORAGE_KEY } from '../utils/storage';
import { validatePlan } from '../validators/planValidator';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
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
    this.data.set(k, v);
  }
}

const baseInput: EventInput = {
  eventType: 'Developer Summit',
  date: '2027-04-18',
  budget: 10000,
  guests: 100,
  currency: 'USD',
};

function makeCleanPlan(): EventPlan {
  return {
    summary: 'Clean summit schedule and budget.',
    schedule: [
      {
        id: 's1',
        startTime: '09:00',
        endTime: '10:00',
        title: 'Keynote Session',
        owner: 'Host',
        location: 'Hall A',
        notes: 'Opening remarks',
      },
      {
        id: 's2',
        startTime: '10:00',
        endTime: '11:00',
        title: 'Architecture Panel',
        owner: 'Panelists',
        location: 'Hall A',
        notes: 'Back-to-back session',
      },
    ],
    budgetSplit: [
      {
        id: 'b1',
        category: 'Venue',
        item: 'Hall Rental',
        estimatedCost: 7000,
        priority: 'essential',
        rationale: 'Main space',
      },
      {
        id: 'b2',
        category: 'Catering',
        item: 'Lunch',
        estimatedCost: 3000,
        priority: 'flexible',
        rationale: 'Meals for 100 guests',
      },
    ],
    checklist: [
      { id: 'c1', task: 'Sign venue contract', phase: 'pre-event', owner: 'Ops', dueOffset: 'T-14d', completed: false },
      { id: 'c2', task: 'Test stage mics', phase: 'day-of', owner: 'AV', dueOffset: '08:00', completed: false },
      { id: 'c3', task: 'Send recap notes', phase: 'post-event', owner: 'Ops', dueOffset: 'T+1d', completed: false },
    ],
  };
}

describe('edgeCases: validator, ICS export, and storage recovery', () => {
  it('allows exact budget equality (total === budget) and flags 1-unit overflow as critical', () => {
    const exactPlan = makeCleanPlan();
    expect(validatePlan(exactPlan, baseInput)).toEqual([]);

    const oneOverPlan = makeCleanPlan();
    oneOverPlan.budgetSplit[1].estimatedCost = 3001; // 10001 vs 10000 budget
    const issues = validatePlan(oneOverPlan, baseInput);
    const overflow = issues.find((i) => i.id === 'budget_overflow');
    expect(overflow).toBeDefined();
    expect(overflow?.severity).toBe('critical');
    expect(overflow?.message).toContain('by 1 USD');
  });

  it('flags negative and NaN costs as critical invalid_cost', () => {
    const plan = makeCleanPlan();
    plan.budgetSplit[0].estimatedCost = -250;
    plan.budgetSplit[1].estimatedCost = Number.NaN;

    const issues = validatePlan(plan, baseInput);
    const invalidCost = issues.find((i) => i.id === 'invalid_cost');
    expect(invalidCost).toBeDefined();
    expect(invalidCost?.severity).toBe('critical');
  });

  it('allows back-to-back non-overlapping sessions and boundary 180m vs >180m continuous blocks', () => {
    const exact180Plan = makeCleanPlan();
    exact180Plan.schedule = [
      { id: 's1', startTime: '09:00', endTime: '10:00', title: 'Slot 1', owner: 'A', location: 'Room', notes: '' },
      { id: 's2', startTime: '10:00', endTime: '12:00', title: 'Slot 2', owner: 'A', location: 'Room', notes: '' },
    ];
    expect(validatePlan(exact180Plan, baseInput)).toEqual([]);

    const over180Plan = makeCleanPlan();
    over180Plan.schedule = [
      { id: 's1', startTime: '09:00', endTime: '10:00', title: 'Slot 1', owner: 'A', location: 'Room', notes: '' },
      { id: 's2', startTime: '10:00', endTime: '12:01', title: 'Slot 2', owner: 'A', location: 'Room', notes: '' },
    ];
    const issues = validatePlan(over180Plan, baseInput);
    const longBlock = issues.find((i) => i.id === 'long_block_no_buffer');
    expect(longBlock).toBeDefined();
    expect(longBlock?.severity).toBe('warning');
  });

  it('escapes commas, semicolons, backslashes, and newlines and formats multi-session .ics timestamps', () => {
    const plan = makeCleanPlan();
    plan.schedule = [
      {
        id: 's1',
        startTime: '08:15',
        endTime: '09:00',
        title: 'Arrival, Badges; Check-in',
        owner: 'Desk\\Team',
        location: 'Lobby, East Wing; Floor 1',
        notes: 'Bring badges\nVerify IDs',
      },
      {
        id: 's2',
        startTime: '09:00',
        endTime: '10:30',
        title: 'Main Keynote',
        owner: 'CEO',
        location: 'Auditorium',
        notes: 'Slides ready',
      },
      {
        id: 's3',
        startTime: '11:00',
        endTime: '12:15',
        title: 'Workshop',
        owner: 'Lead',
        location: 'Lab B',
        notes: 'Laptops required',
      },
    ];

    const ics = generateIcsContent(plan, baseInput);
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('DTSTART:20270418T081500');
    expect(unfolded).toContain('DTEND:20270418T090000');
    expect(unfolded).toContain('DTSTART:20270418T090000');
    expect(unfolded).toContain('DTEND:20270418T103000');
    expect(unfolded).toContain('DTSTART:20270418T110000');
    expect(unfolded).toContain('DTEND:20270418T121500');
    expect(unfolded).toContain('SUMMARY:Arrival\\, Badges\\; Check-in');
    expect(unfolded).toContain('LOCATION:Lobby\\, East Wing\\; Floor 1');
    expect(unfolded).toContain('Owner: Desk\\\\Team\\nNotes: Bring badges\\nVerify IDs');
  });

  describe('corrupted localStorage recovery', () => {
    let store: MemoryStorage;

    beforeEach(() => {
      store = new MemoryStorage();
      Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true });
    });

    it('returns empty array on invalid JSON, non-array payloads, and filters corrupt run entries', () => {
      store.setItem(STORAGE_KEY, '<<<corrupt>>>');
      expect(loadSavedRuns()).toEqual([]);

      store.setItem(STORAGE_KEY, JSON.stringify({ unexpected: true }));
      expect(loadSavedRuns()).toEqual([]);

      const audit: DevilsAdvocateReport = {
        approved: true,
        riskScore: 12,
        verdict: 'OK',
        issuesFound: [],
        strengths: [],
      };
      const validPlan = makeCleanPlan();
      const validEntry = {
        id: 'valid-1',
        savedAt: '2027-01-01T00:00:00.000Z',
        result: {
          input: baseInput,
          mastermind: { eventSummary: '', strategyNotes: '', budgetGuidelines: [], tasks: [] },
          draft1: validPlan,
          audit1: audit,
          deterministicIssuesDraft1: [],
          finalPlan: validPlan,
          finalAudit: audit,
          deterministicIssuesFinal: [],
          revisionsUsed: 0,
          logs: [],
          changesMade: [],
        },
      };
      store.setItem(STORAGE_KEY, JSON.stringify([null, { id: 123 }, validEntry]));
      const recovered = loadSavedRuns();
      expect(recovered).toHaveLength(1);
      expect(recovered[0].id).toBe('valid-1');
    });
  });
});
