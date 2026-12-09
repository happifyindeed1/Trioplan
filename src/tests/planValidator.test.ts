import { describe, expect, it } from 'vitest';
import type { EventInput, EventPlan } from '../types/planner';
import { computePlanMetrics, parseTimeToMinutes, validatePlan } from '../validators/planValidator';

const baseInput: EventInput = {
  eventType: 'Tech Conference',
  date: '2026-10-10',
  budget: 10000,
  guests: 100,
  currency: 'USD',
};

function makeValidPlan(): EventPlan {
  return {
    summary: 'Clean 1-day conference plan.',
    schedule: [
      {
        id: 's1',
        startTime: '08:00',
        endTime: '09:00',
        title: 'Setup & AV Soundcheck',
        owner: 'Tech Lead',
        location: 'Main Hall',
        notes: 'Test mics and slides',
      },
      {
        id: 's2',
        startTime: '09:00',
        endTime: '10:45',
        title: 'Opening Keynote & Panels',
        owner: 'MC',
        location: 'Main Hall',
        notes: 'Keynote speaker',
      },
      {
        id: 's3',
        startTime: '10:45',
        endTime: '11:15',
        title: 'Coffee & Networking Break',
        owner: 'Catering',
        location: 'Lobby',
        notes: 'Refreshments',
      },
      {
        id: 's4',
        startTime: '11:15',
        endTime: '14:00',
        title: 'Afternoon Workshops',
        owner: 'Facilitators',
        location: 'Breakout Rooms',
        notes: 'Hands-on tracks',
      },
    ],
    budgetSplit: [
      {
        id: 'b1',
        category: 'Venue',
        item: 'Hall Rental',
        estimatedCost: 4000,
        priority: 'essential',
        rationale: 'Primary conference venue',
      },
      {
        id: 'b2',
        category: 'Catering',
        item: 'Coffee & Lunch',
        estimatedCost: 3500,
        priority: 'essential',
        rationale: '35 per guest',
      },
      {
        id: 'b3',
        category: 'AV',
        item: 'Sound & Projection',
        estimatedCost: 1500,
        priority: 'essential',
        rationale: 'Mics and screens',
      },
      {
        id: 'b4',
        category: 'Contingency',
        item: 'Emergency Buffer',
        estimatedCost: 1000,
        priority: 'flexible',
        rationale: '10% reserve',
      },
    ],
    checklist: [
      {
        id: 'c1',
        task: 'Confirm AV vendor',
        phase: 'pre-event',
        owner: 'Producer',
        dueOffset: 'T-14 days',
        completed: false,
      },
      {
        id: 'c2',
        task: 'Run morning mic check',
        phase: 'day-of',
        owner: 'Tech Lead',
        dueOffset: '08:00',
        completed: false,
      },
      {
        id: 'c3',
        task: 'Settle vendor invoices',
        phase: 'post-event',
        owner: 'Finance',
        dueOffset: 'T+2 days',
        completed: false,
      },
    ],
  };
}

describe('planValidator', () => {
  it('parses strict 24h HH:MM times and rejects invalid strings', () => {
    expect(parseTimeToMinutes('00:00')).toBe(0);
    expect(parseTimeToMinutes('09:30')).toBe(570);
    expect(parseTimeToMinutes('23:59')).toBe(1439);

    expect(parseTimeToMinutes('24:00')).toBeNull();
    expect(parseTimeToMinutes('12:60')).toBeNull();
    expect(parseTimeToMinutes('9:30')).toBeNull();
    expect(parseTimeToMinutes('abc')).toBeNull();
  });

  it('passes an exact-budget back-to-back valid plan with zero issues', () => {
    const plan = makeValidPlan();
    const issues = validatePlan(plan, baseInput);
    expect(issues).toEqual([]);
  });

  it('detects budget overflow as critical', () => {
    const plan = makeValidPlan();
    plan.budgetSplit[3].estimatedCost = 1500; // sum becomes 10500 > 10000

    const issues = validatePlan(plan, baseInput);
    const overflow = issues.find((i) => i.id === 'budget_overflow');
    expect(overflow).toBeDefined();
    expect(overflow?.severity).toBe('critical');
    expect(overflow?.category).toBe('budget');
  });

  it('detects invalid/non-positive/NaN item costs as critical', () => {
    const plan = makeValidPlan();
    plan.budgetSplit[0].estimatedCost = 0;
    plan.budgetSplit[1].estimatedCost = Number.NaN;

    const issues = validatePlan(plan, baseInput);
    const invalidCost = issues.find((i) => i.id === 'invalid_cost');
    expect(invalidCost).toBeDefined();
    expect(invalidCost?.severity).toBe('critical');
  });

  it('flags budget underutilization (< 70%) as a warning', () => {
    const plan = makeValidPlan();
    plan.budgetSplit = [
      {
        id: 'b1',
        category: 'Venue',
        item: 'Small Hall',
        estimatedCost: 5000,
        priority: 'essential',
        rationale: '50% used',
      },
    ];

    const issues = validatePlan(plan, baseInput);
    const under = issues.find((i) => i.id === 'budget_underutilized');
    expect(under).toBeDefined();
    expect(under?.severity).toBe('warning');
  });

  it('detects schedule overlap even when schedule items are unsorted or nested', () => {
    const plan = makeValidPlan();
    plan.schedule = [
      {
        id: 's-late',
        startTime: '11:00',
        endTime: '12:00',
        title: 'Session B',
        owner: 'Host',
        location: 'Room 1',
        notes: '',
      },
      {
        id: 's-early',
        startTime: '09:30',
        endTime: '12:30',
        title: 'Long Session A',
        owner: 'Host',
        location: 'Room 1',
        notes: '',
      },
    ];

    const issues = validatePlan(plan, baseInput);
    const overlap = issues.find((i) => i.id === 'schedule_overlap');
    expect(overlap).toBeDefined();
    expect(overlap?.severity).toBe('critical');
    expect(overlap?.category).toBe('schedule');
  });

  it('detects invalid time ordering (14:00 to 13:00) and malformed times', () => {
    const plan = makeValidPlan();
    plan.schedule[1].startTime = '14:00';
    plan.schedule[1].endTime = '13:00';
    plan.schedule[2].startTime = '25:00';

    const issues = validatePlan(plan, baseInput);
    const invalidTime = issues.find((i) => i.id === 'invalid_time_format');
    expect(invalidTime).toBeDefined();
    expect(invalidTime?.severity).toBe('critical');
  });

  it('flags continuous blocks over 180 minutes without a break or buffer', () => {
    const plan = makeValidPlan();
    plan.schedule = [
      {
        id: 's1',
        startTime: '09:00',
        endTime: '11:00',
        title: 'Morning Session',
        owner: 'Host',
        location: 'Hall',
        notes: 'Talks',
      },
      {
        id: 's2',
        startTime: '11:00',
        endTime: '12:30',
        title: 'Deep Dive Lecture',
        owner: 'Host',
        location: 'Hall',
        notes: 'No pause',
      },
    ];

    const issues = validatePlan(plan, baseInput);
    const longBlock = issues.find((i) => i.id === 'long_block_no_buffer');
    expect(longBlock).toBeDefined();
    expect(longBlock?.severity).toBe('warning');
  });

  it('flags missing checklist phases as warning and empty checklist as critical', () => {
    const plan = makeValidPlan();
    plan.checklist = plan.checklist.filter((c) => c.phase !== 'post-event');

    const warningIssues = validatePlan(plan, baseInput);
    const missingPhase = warningIssues.find((i) => i.id === 'checklist_coverage');
    expect(missingPhase?.severity).toBe('warning');
    expect(missingPhase?.message).toContain('post-event');

    plan.checklist = [];
    const criticalIssues = validatePlan(plan, baseInput);
    const emptyChecklist = criticalIssues.find((i) => i.id === 'checklist_coverage');
    expect(emptyChecklist?.severity).toBe('critical');
  });

  it('computes accurate plan metrics', () => {
    const plan = makeValidPlan();
    const metrics = computePlanMetrics(plan, baseInput);

    expect(metrics).toEqual({
      totalAllocated: 10000,
      remainingBudget: 0,
      utilizationPercent: 100,
      costPerGuest: 100,
      totalDurationMinutes: 360, // 08:00 to 14:00
      scheduleCount: 4,
      checklistCount: 3,
    });
  });
});
