// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuditDiffPanel } from '../components/AuditDiffPanel';
import { SavedPlansPanel } from '../components/Header';
import { PlanWorkspace } from '../components/PlanWorkspace';
import { WarRoom } from '../components/WarRoom';
import type { AgentRunResult, DevilsAdvocateReport, EventInput, EventPlan } from '../types/planner';
import { generateIcsContent } from '../utils/exportIcs';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const baseInput: EventInput = {
  eventType: 'College Tech Fest',
  date: '2027-01-15',
  budget: 100000,
  guests: 100,
  currency: 'INR',
};

const baseAudit: DevilsAdvocateReport = {
  approved: true,
  riskScore: 18,
  verdict: 'Well balanced plan.',
  issuesFound: [],
  strengths: ['Clear schedule buffers'],
};

function makePlan(overrides?: Partial<EventPlan>): EventPlan {
  return {
    summary: 'Full-day tech fest with keynote and workshops.',
    schedule: [
      {
        id: 's1',
        startTime: '09:00',
        endTime: '10:00',
        title: 'Opening Keynote',
        owner: 'Ana',
        location: 'Main Auditorium',
        notes: 'Check mic levels',
      },
      {
        id: 's2',
        startTime: '10:15',
        endTime: '11:30',
        title: 'AI Lab',
        owner: 'Bo',
        location: 'Room 201',
        notes: 'Bring power strips',
      },
    ],
    budgetSplit: [
      {
        id: 'b1',
        category: 'Venue',
        item: 'Auditorium Rental',
        estimatedCost: 60000,
        priority: 'essential',
        rationale: 'Main stage capacity',
      },
      {
        id: 'b2',
        category: 'Catering',
        item: 'Lunch Boxes',
        estimatedCost: 30000,
        priority: 'flexible',
        rationale: 'Vegetarian meal for 100 guests',
      },
    ],
    checklist: [
      {
        id: 'c1',
        task: 'Confirm stage AV',
        phase: 'pre-event',
        owner: 'Ana',
        dueOffset: 'T-7 days',
        completed: false,
      },
      {
        id: 'c2',
        task: 'Open registration desk',
        phase: 'day-of',
        owner: 'Bo',
        dueOffset: '08:00',
        completed: false,
      },
      {
        id: 'c3',
        task: 'Send feedback survey',
        phase: 'post-event',
        owner: 'Ana',
        dueOffset: 'T+1 day',
        completed: false,
      },
    ],
    ...overrides,
  };
}

function makeResult(planOverrides?: Partial<EventPlan>): AgentRunResult {
  const finalPlan = makePlan(planOverrides);
  return {
    input: baseInput,
    mastermind: {
      eventSummary: 'Strategic summary',
      strategyNotes: 'Focus on AV and catering',
      budgetGuidelines: [
        { category: 'Venue', targetPercent: 60 },
        { category: 'Catering', targetPercent: 40 },
      ],
      tasks: [],
    },
    draft1: finalPlan,
    audit1: baseAudit,
    deterministicIssuesDraft1: [],
    finalPlan,
    finalAudit: baseAudit,
    deterministicIssuesFinal: [],
    revisionsUsed: 0,
    logs: [],
    changesMade: [],
  };
}

describe('generateIcsContent', () => {
  it('outputs valid VCALENDAR and VEVENT blocks with RFC 5545 timestamps and CRLF', () => {
    const ics = generateIcsContent(makePlan(), baseInput);
    expect(ics).toContain('\r\n');
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(ics).toContain('VERSION:2.0\r\n');
    expect(ics).toContain('PRODID:-//TrioPlan//Event Planner//EN\r\n');
    expect(ics).toContain('BEGIN:VEVENT\r\n');
    expect(ics).toContain('DTSTART:20270115T090000\r\n');
    expect(ics).toContain('DTEND:20270115T100000\r\n');
    expect(ics).toContain('DTSTART:20270115T101500\r\n');
    expect(ics).toContain('DTEND:20270115T113000\r\n');
    expect(ics).toMatch(/DTSTAMP:\d{8}T\d{6}Z\r\n/);
    expect(ics).toContain('SUMMARY:Opening Keynote\r\n');
    expect(ics).toContain('LOCATION:Main Auditorium\r\n');
    expect(ics).toContain('DESCRIPTION:Event: College Tech Fest\\nOwner: Ana\\nNotes: Check mic levels\r\n');
    expect(ics).toMatch(/END:VCALENDAR\r\n$/);
  });

  it('sorts schedule items chronologically, escapes special characters, and skips invalid times', () => {
    const plan = makePlan({
      schedule: [
        {
          id: 'late',
          startTime: '14:00',
          endTime: '15:00',
          title: 'Panel, Q&A; Closing',
          owner: 'Ana\\Lead',
          location: 'Hall A, Floor 2',
          notes: 'Line 1\nLine 2',
        },
        {
          id: 'bad',
          startTime: '16:00',
          endTime: '15:00',
          title: 'Invalid Slot',
          owner: 'X',
          location: 'Nowhere',
          notes: '',
        },
        {
          id: 'early',
          startTime: '08:30',
          endTime: '09:00',
          title: 'Registration',
          owner: 'Bo',
          location: 'Lobby',
          notes: '',
        },
      ],
    });

    const ics = generateIcsContent(plan, baseInput);
    const unfolded = ics.replace(/\r\n /g, '');
    const earlyIndex = unfolded.indexOf('SUMMARY:Registration');
    const lateIndex = unfolded.indexOf('SUMMARY:Panel\\, Q&A\\; Closing');
    expect(earlyIndex).toBeGreaterThan(-1);
    expect(lateIndex).toBeGreaterThan(earlyIndex);
    expect(unfolded).not.toContain('SUMMARY:Invalid Slot');
    expect(unfolded).toContain('LOCATION:Hall A\\, Floor 2');
    expect(unfolded).toContain('Owner: Ana\\\\Lead\\nNotes: Line 1\\nLine 2');
    for (const line of ics.split('\r\n')) {
      expect(new TextEncoder().encode(line).byteLength).toBeLessThanOrEqual(75);
    }
  });
});

describe('App accessibility and form behavior', () => {
  it('renders semantic landmarks and skip link targeting main content', () => {
    render(<App />);
    expect(screen.getByRole('banner')).toBeTruthy();
    const main = screen.getByRole('main');
    expect(main.getAttribute('id')).toBe('main-content');
    expect(screen.getByRole('contentinfo')).toBeTruthy();

    const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skipLink.getAttribute('href')).toBe('#main-content');
  });

  it('populates the form when clicking a quick-fill preset button', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'College Tech Fest' }));

    expect((screen.getByLabelText('Event type') as HTMLInputElement).value).toBe('College Tech Fest');
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((screen.getByLabelText('Budget') as HTMLInputElement).value).toBe('500000');
    expect((screen.getByLabelText('Number of guests') as HTMLInputElement).value).toBe('400');
    expect((screen.getByLabelText(/Notes/i) as HTMLTextAreaElement).value).toContain('Main auditorium');
  });

  it('marks invalid fields with aria-invalid and shows accessible error alerts on empty submit', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate verified plan' }));

    const eventType = screen.getByLabelText('Event type');
    const date = screen.getByLabelText('Date');
    const budget = screen.getByLabelText('Budget');
    const guests = screen.getByLabelText('Number of guests');

    expect(eventType.getAttribute('aria-invalid')).toBe('true');
    expect(date.getAttribute('aria-invalid')).toBe('true');
    expect(budget.getAttribute('aria-invalid')).toBe('true');
    expect(guests.getAttribute('aria-invalid')).toBe('true');

    const alerts = screen.getAllByRole('alert');
    expect(alerts.length).toBeGreaterThanOrEqual(4);
    const describedId = eventType.getAttribute('aria-describedby');
    expect(describedId).toBeTruthy();
    expect(document.getElementById(describedId!)?.textContent).toMatch(/Event type/i);
  });
});

describe('PlanWorkspace tabs, ICS download, budget bar and live re-audit', () => {
  it('supports keyboard arrow, Home, and End navigation across Schedule, Budget, and Checklist tabs', () => {
    render(<PlanWorkspace result={makeResult()} onToggleChecklist={vi.fn()} />);

    const scheduleTab = screen.getByRole('tab', { name: 'Schedule' });
    const budgetTab = screen.getByRole('tab', { name: 'Budget Split' });
    const checklistTab = screen.getByRole('tab', { name: 'Checklist' });

    const schedulePanel = document.getElementById('panel-schedule')!;
    const budgetPanel = document.getElementById('panel-budget')!;
    const checklistPanel = document.getElementById('panel-checklist')!;

    expect(scheduleTab.getAttribute('aria-selected')).toBe('true');
    expect(schedulePanel.hidden).toBe(false);
    expect(budgetPanel.hidden).toBe(true);

    scheduleTab.focus();
    fireEvent.keyDown(scheduleTab, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(budgetTab);
    expect(budgetTab.getAttribute('aria-selected')).toBe('true');
    expect(budgetPanel.hidden).toBe(false);
    expect(schedulePanel.hidden).toBe(true);

    fireEvent.keyDown(budgetTab, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(checklistTab);
    expect(checklistTab.getAttribute('aria-selected')).toBe('true');
    expect(checklistPanel.hidden).toBe(false);

    fireEvent.keyDown(checklistTab, { key: 'Home' });
    expect(document.activeElement).toBe(scheduleTab);
    expect(scheduleTab.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(scheduleTab, { key: 'End' });
    expect(document.activeElement).toBe(checklistTab);
    expect(checklistTab.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(checklistTab, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(budgetTab);
    expect(budgetTab.getAttribute('aria-selected')).toBe('true');
  });

  it('triggers Download Calendar (.ics) with a valid .ics filename and text/calendar blob', () => {
    const createObjectURL = vi.fn(() => 'blob:mock-ics');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true, writable: true });

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    render(<PlanWorkspace result={makeResult()} onToggleChecklist={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download Calendar (.ics)' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const firstArg = (createObjectURL.mock.calls as unknown[][])[0][0];
    expect(firstArg).toBeInstanceOf(Blob);
    expect((firstArg as Blob).type).toContain('text/calendar');
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('renders accessible category breakdown bar and triggers live overflow warning with Devil\'s Advocate fix button', () => {
    const onAskDevilsAdvocate = vi.fn();
    render(
      <PlanWorkspace
        result={makeResult()}
        onToggleChecklist={vi.fn()}
        onAskDevilsAdvocate={onAskDevilsAdvocate}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Budget Split' }));

    const budgetPanel = document.getElementById('panel-budget')!;
    const breakdownImg = within(budgetPanel).getByRole('img', { name: /Category breakdown:/i });
    expect(breakdownImg.getAttribute('aria-label')).toContain('Venue 67%');
    expect(breakdownImg.getAttribute('aria-label')).toContain('Catering 33%');

    const auditoriumInput = screen.getByLabelText('Estimated cost for Auditorium Rental (INR)') as HTMLInputElement;
    expect(auditoriumInput.value).toBe('60000');

    // Increase Auditorium Rental from 60,000 to 90,000 -> total 120,000 vs 100,000 budget (20,000 overflow)
    fireEvent.change(auditoriumInput, { target: { value: '90000' } });

    const alertBanner = within(budgetPanel).getByRole('alert');
    expect(alertBanner.textContent).toContain('Budget overflow:');
    expect(alertBanner.textContent).toContain('120000');

    const fixBtn = within(alertBanner).getByRole('button', { name: "Ask Devil's Advocate to Fix" });
    fireEvent.click(fixBtn);

    expect(onAskDevilsAdvocate).toHaveBeenCalledTimes(1);
    const scenarioArg = onAskDevilsAdvocate.mock.calls[0][0] as string;
    expect(scenarioArg).toContain('INR 120,000');
    expect(scenarioArg).toContain('INR 100,000');
    expect(scenarioArg).toContain('INR 20,000');
  });
});

describe('AuditDiffPanel collapsible changes list', () => {
  it('shows the latest 5 changes by default and toggles all items cleanly when > 5', () => {
    const base = makeResult();
    const sevenChanges = Array.from({ length: 7 }, (_, i) => `Change ${i + 1}`);
    render(<AuditDiffPanel result={{ ...base, changesMade: sevenChanges }} />);

    const list = document.getElementById('changes-made-list')!;
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(within(list).queryByText('Change 1')).toBeNull();
    expect(within(list).queryByText('Change 2')).toBeNull();
    expect(within(list).getByText('Change 3')).toBeTruthy();
    expect(within(list).getByText('Change 7')).toBeTruthy();

    const toggleBtn = screen.getByRole('button', { name: 'Show all 7 changes' });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.getAttribute('aria-controls')).toBe('changes-made-list');

    fireEvent.click(toggleBtn);
    expect(within(list).getAllByRole('listitem')).toHaveLength(7);
    expect(within(list).getByText('Change 1')).toBeTruthy();
    expect(toggleBtn.textContent).toBe('Show fewer');
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(toggleBtn);
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(within(list).queryByText('Change 1')).toBeNull();
    expect(toggleBtn.textContent).toBe('Show all 7 changes');
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
  });

  it('does not render a toggle button when there are 5 or fewer changes', () => {
    const base = makeResult();
    const fiveChanges = ['Change 1', 'Change 2', 'Change 3', 'Change 4', 'Change 5'];
    render(<AuditDiffPanel result={{ ...base, changesMade: fiveChanges }} />);

    const list = document.getElementById('changes-made-list')!;
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /Show all|Show fewer/i })).toBeNull();
  });

  it('toggles aria-expanded on Draft 1 flaws section', () => {
    render(<AuditDiffPanel result={makeResult()} />);
    const toggleBtn = screen.getByRole('button', { name: /Draft 1 flaws caught/i });
    const flawsPanel = document.getElementById('draft-flaws')!;

    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(flawsPanel.hidden).toBe(true);

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(flawsPanel.hidden).toBe(false);
  });
});

describe('WarRoom and Budget table WCAG 2.1 AA semantics', () => {
  it('exposes a single polite live region without aria-busy, toggles aria-expanded, and sets aria-busy on pipeline progress', () => {
    const { container, rerender } = render(<WarRoom logs={[]} running={true} />);
    const liveRegions = container.querySelectorAll('[aria-live="polite"]');
    expect(liveRegions).toHaveLength(1);

    const warRoomLog = document.getElementById('warroom-log')!;
    expect(liveRegions[0]).toBe(warRoomLog);
    expect(warRoomLog.getAttribute('aria-live')).toBe('polite');
    expect(warRoomLog.hasAttribute('aria-busy')).toBe(false);
    expect(warRoomLog.closest('[aria-busy="true"]')).toBeNull();

    const progressList = screen.getByRole('list', { name: 'Agent pipeline progress' });
    expect(progressList.getAttribute('aria-busy')).toBe('true');

    const toggleLogBtn = screen.getByRole('button', { name: 'Collapse log' });
    expect(toggleLogBtn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggleLogBtn);
    expect(toggleLogBtn.getAttribute('aria-expanded')).toBe('false');
    expect(warRoomLog.hidden).toBe(true);

    rerender(<WarRoom logs={[]} running={false} />);
    expect(progressList.getAttribute('aria-busy')).toBe('false');
  });

  it('gives each SavedPlansPanel Open button a distinct aria-label including the plan title', () => {
    const runs = [
      { id: 'r1', savedAt: '2027-01-01T10:00:00.000Z', result: makeResult() },
      {
        id: 'r2',
        savedAt: '2027-01-02T10:00:00.000Z',
        result: { ...makeResult(), input: { ...baseInput, eventType: 'AI Summit' } },
      },
    ];
    render(
      <SavedPlansPanel
        runs={runs}
        activeId="r1"
        running={false}
        onLoad={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const openButtons = screen.getAllByRole('button', { name: /^Open saved plan / });
    expect(openButtons).toHaveLength(2);
    expect(openButtons[0].getAttribute('aria-label')).toBe('Open saved plan College Tech Fest');
    expect(openButtons[1].getAttribute('aria-label')).toBe('Open saved plan AI Summit');
  });

  it('renders semantic caption and scope="col" headers on the Budget Split table', () => {
    render(<PlanWorkspace result={makeResult()} onToggleChecklist={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Budget Split' }));

    const table = screen.getByRole('table', { name: 'Budget split by category and item' });
    const colHeaders = within(table).getAllByRole('columnheader');
    expect(colHeaders).toHaveLength(5);
    for (const th of colHeaders) {
      expect(th.getAttribute('scope')).toBe('col');
    }
  });
});
