import { describe, expect, it, vi } from 'vitest';
import {
  AGENT_FETCH_TIMEOUT_MS,
  MAX_REVISIONS,
  MAX_TIMEOUT_RETRIES,
  runAgentTrio,
  runChaosMode,
} from '../agents/orchestrator';
import type {
  AgentAction,
  DevilsAdvocateReport,
  EventInput,
  EventPlan,
  MastermindOutput,
  ReviseOutput,
  WarRoomLog,
} from '../types/planner';

const validInput: EventInput = {
  eventType: 'Product Launch Night',
  date: '2026-11-20',
  budget: 50000,
  guests: 100,
  currency: 'USD',
  notes: 'Live keynote demo',
};

const mastermindMock: MastermindOutput = {
  eventSummary: 'High-impact launch event for 100 attendees.',
  strategyNotes: 'Prioritize reliable AV and crisp catering flow.',
  budgetGuidelines: [
    { category: 'Venue', targetPercent: 40 },
    { category: 'Catering', targetPercent: 35 },
    { category: 'AV', targetPercent: 25 },
  ],
  tasks: [
    { id: 't1', area: 'schedule', instruction: 'Include AV check before doors.' },
    { id: 't2', area: 'budget', instruction: 'Stay under 50000 USD.' },
    { id: 't3', area: 'checklist', instruction: 'Cover pre, day-of, and post-event.' },
  ],
};

function makePlan(cost: number, summary = 'Initial draft'): EventPlan {
  return {
    summary,
    schedule: [
      {
        id: 's1',
        startTime: '17:00',
        endTime: '18:00',
        title: 'AV Check & Setup',
        owner: 'AV Lead',
        location: 'Main Stage',
        notes: 'Mic check',
      },
      {
        id: 's2',
        startTime: '18:00',
        endTime: '20:00',
        title: 'Keynote & Product Demo',
        owner: 'CEO',
        location: 'Main Stage',
        notes: 'Live demo',
      },
      {
        id: 's3',
        startTime: '20:00',
        endTime: '20:30',
        title: 'Networking Break',
        owner: 'Host',
        location: 'Lounge',
        notes: 'Refreshments',
      },
    ],
    budgetSplit: [
      {
        id: 'b1',
        category: 'Venue',
        item: 'Space & Catering',
        estimatedCost: cost,
        priority: 'essential',
        rationale: 'All-in package',
      },
    ],
    checklist: [
      {
        id: 'c1',
        task: 'Book venue',
        phase: 'pre-event',
        owner: 'Lead',
        dueOffset: 'T-21 days',
        completed: false,
      },
      {
        id: 'c2',
        task: 'Check microphones',
        phase: 'day-of',
        owner: 'AV',
        dueOffset: '17:00',
        completed: false,
      },
      {
        id: 'c3',
        task: 'Send thank-you emails',
        phase: 'post-event',
        owner: 'Marketing',
        dueOffset: 'T+1 day',
        completed: false,
      },
    ],
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('orchestrator', () => {
  it('runs reject -> revise -> approve loop and returns draft1 != finalPlan with revisionsUsed === 1', async () => {
    const draft1 = makePlan(55000, 'Draft 1 over budget');
    const revisedPlan = makePlan(45000, 'Revised within budget');

    const rejectedAudit: DevilsAdvocateReport = {
      approved: false,
      riskScore: 78,
      verdict: 'Over budget by 5000 USD.',
      issuesFound: [
        {
          severity: 'critical',
          category: 'budget',
          issue: 'Total exceeds 50000 USD',
          requiredFix: 'Reduce venue/catering cost to <= 50000 USD',
        },
      ],
      strengths: ['Includes AV check'],
    };

    const approvedAudit: DevilsAdvocateReport = {
      approved: true,
      riskScore: 15,
      verdict: 'Ready for execution.',
      issuesFound: [],
      strengths: ['Within budget', 'Clean schedule'],
    };

    let auditCalls = 0;
    const auditPayloads: Array<{ round?: number; isVerification?: boolean }> = [];
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as {
        action: AgentAction;
        payload?: { round?: number; isVerification?: boolean };
      };
      switch (parsed.action) {
        case 'mastermind':
          return jsonResponse({ ok: true, data: mastermindMock });
        case 'workhorse':
          return jsonResponse({ ok: true, data: draft1 });
        case 'devils_advocate': {
          auditCalls += 1;
          auditPayloads.push({
            round: parsed.payload?.round,
            isVerification: parsed.payload?.isVerification,
          });
          return jsonResponse({
            ok: true,
            data: auditCalls === 1 ? rejectedAudit : approvedAudit,
          });
        }
        case 'revise': {
          const revisePayload: ReviseOutput = {
            plan: revisedPlan,
            changesMade: ['Reduced Space & Catering from 55000 to 45000 USD'],
          };
          return jsonResponse({ ok: true, data: revisePayload });
        }
      }
    });

    const streamedLogs: WarRoomLog[] = [];
    const result = await runAgentTrio(validInput, (log) => streamedLogs.push(log), mockFetch);

    expect(result.revisionsUsed).toBe(1);
    expect(result.draft1).toEqual(draft1);
    expect(result.finalPlan).toEqual(revisedPlan);
    expect(result.draft1).not.toEqual(result.finalPlan);
    expect(result.deterministicIssuesDraft1.some((i) => i.id === 'budget_overflow')).toBe(true);
    expect(result.deterministicIssuesFinal).toEqual([]);
    expect(result.finalAudit.approved).toBe(true);
    expect(result.changesMade).toEqual(['Reduced Space & Catering from 55000 to 45000 USD']);
    expect(streamedLogs.length).toBeGreaterThan(0);
    expect(result.logs.length).toBe(streamedLogs.length);
    expect(auditPayloads).toEqual([
      { round: 1, isVerification: false },
      { round: 2, isVerification: true },
    ]);
  });

  it('caps revisions strictly at MAX_REVISIONS = 2 even when Devils Advocate keeps rejecting', async () => {
    const plan = makePlan(45000, 'Valid plan');
    const perpetualReject: DevilsAdvocateReport = {
      approved: false,
      riskScore: 65,
      verdict: 'Still not convinced.',
      issuesFound: [
        {
          severity: 'critical',
          category: 'logistics',
          issue: 'Need stronger rain contingency.',
          requiredFix: 'Add tent backup.',
        },
      ],
      strengths: [],
    };

    let reviseCount = 0;
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { action: AgentAction };
      switch (parsed.action) {
        case 'mastermind':
          return jsonResponse({ ok: true, data: mastermindMock });
        case 'workhorse':
          return jsonResponse({ ok: true, data: plan });
        case 'devils_advocate':
          return jsonResponse({ ok: true, data: perpetualReject });
        case 'revise':
          reviseCount += 1;
          return jsonResponse({
            ok: true,
            data: {
              plan: makePlan(45000, `Revision ${reviseCount}`),
              changesMade: [`Revision ${reviseCount} tweak`],
            },
          });
      }
    });

    const result = await runAgentTrio(validInput, undefined, mockFetch);

    expect(MAX_REVISIONS).toBe(2);
    expect(reviseCount).toBe(2);
    expect(result.revisionsUsed).toBe(2);
    expect(result.finalAudit.approved).toBe(false);
    expect(result.changesMade).toEqual(['Revision 1 tweak', 'Revision 2 tweak']);
  });

  it('forces revision if deterministic validator finds a critical issue even when Devils Advocate approves', async () => {
    const badDraft = makePlan(60000, 'Over budget draft');
    const fixedPlan = makePlan(44000, 'Fixed budget');

    const optimisticAudit: DevilsAdvocateReport = {
      approved: true,
      riskScore: 10,
      verdict: 'Looks good to me.',
      issuesFound: [],
      strengths: ['Nice schedule'],
    };

    let reviseCount = 0;
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { action: AgentAction };
      switch (parsed.action) {
        case 'mastermind':
          return jsonResponse({ ok: true, data: mastermindMock });
        case 'workhorse':
          return jsonResponse({ ok: true, data: badDraft });
        case 'devils_advocate':
          return jsonResponse({ ok: true, data: optimisticAudit });
        case 'revise':
          reviseCount += 1;
          return jsonResponse({
            ok: true,
            data: {
              plan: fixedPlan,
              changesMade: ['Cut budget to 44000 USD'],
            },
          });
      }
    });

    const result = await runAgentTrio(validInput, undefined, mockFetch);
    expect(reviseCount).toBe(1);
    expect(result.revisionsUsed).toBe(1);
    expect(result.deterministicIssuesFinal).toEqual([]);
  });

  it('runChaosMode updates plan, runs deterministic validation, and returns changesMade', async () => {
    const baselinePlan = makePlan(45000, 'Original approved plan');
    const chaosAdaptedPlan = makePlan(42000, 'Indoor backup plan');
    const chaosAudit: DevilsAdvocateReport = {
      approved: true,
      riskScore: 22,
      verdict: 'Rain backup holds up.',
      issuesFound: [],
      strengths: ['Indoor contingency secured'],
    };

    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as {
        action: AgentAction;
        payload?: { chaosScenario?: string; isVerification?: boolean };
      };
      if (parsed.action === 'revise') {
        expect(parsed.payload?.chaosScenario).toBe('Heavy rain forces indoor move');
        return jsonResponse({
          ok: true,
          data: {
            plan: chaosAdaptedPlan,
            changesMade: ['Shifted stage to indoor ballroom', 'Added umbrella valet budget'],
          },
        });
      }
      if (parsed.action === 'devils_advocate') {
        expect(parsed.payload?.chaosScenario).toBe('Heavy rain forces indoor move');
        expect(parsed.payload?.isVerification).toBe(true);
        return jsonResponse({ ok: true, data: chaosAudit });
      }
      throw new Error(`Unexpected action ${parsed.action}`);
    });

    const chaosResult = await runChaosMode(
      validInput,
      baselinePlan,
      '  <script>Heavy rain forces indoor move</script>  '.replace(/<\/?script>/g, ''),
      undefined,
      mockFetch
    );

    expect(chaosResult.plan).toEqual(chaosAdaptedPlan);
    expect(chaosResult.changesMade).toEqual([
      'Shifted stage to indoor ballroom',
      'Added umbrella valet budget',
    ]);
    expect(chaosResult.audit.approved).toBe(true);
    expect(chaosResult.deterministicIssues).toEqual([]);
    expect(chaosResult.logs.length).toBe(5);
  });

  it('propagates API errors cleanly without swallowing failures', async () => {
    const failingFetch = vi.fn(async () =>
      jsonResponse({ ok: false, error: 'AI service rate limit exceeded.' }, 429)
    );

    await expect(runAgentTrio(validInput, undefined, failingFetch)).rejects.toThrow(
      'AI service rate limit exceeded.'
    );
  });

  it('rejects invalid EventInput before making any network calls', async () => {
    const spyFetch = vi.fn();
    await expect(
      runAgentTrio(
        { ...validInput, budget: -100 },
        undefined,
        spyFetch as unknown as typeof fetch
      )
    ).rejects.toThrow(/Invalid event input/);
    expect(spyFetch).not.toHaveBeenCalled();
  });

  it('uses >= 55s fetch timeout and performs 1 silent retry when revision-1 returns HTTP 504', async () => {
    expect(AGENT_FETCH_TIMEOUT_MS).toBeGreaterThanOrEqual(55_000);
    expect(MAX_TIMEOUT_RETRIES).toBe(1);

    const draft1 = makePlan(55000, 'Over budget draft');
    const revisedPlan = makePlan(45000, 'Fixed after 504 retry');
    const rejectedAudit: DevilsAdvocateReport = {
      approved: false,
      riskScore: 72,
      verdict: 'Over budget.',
      issuesFound: [
        {
          severity: 'critical',
          category: 'budget',
          issue: 'Exceeds budget',
          requiredFix: 'Trim catering',
        },
      ],
      strengths: [],
    };
    const approvedAudit: DevilsAdvocateReport = {
      approved: true,
      riskScore: 16,
      verdict: 'Approved.',
      issuesFound: [],
      strengths: ['On budget'],
    };

    let auditCalls = 0;
    let reviseCalls = 0;
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.signal).toBeDefined();
      const parsed = JSON.parse(String(init?.body)) as { action: AgentAction };
      switch (parsed.action) {
        case 'mastermind':
          return jsonResponse({ ok: true, data: mastermindMock });
        case 'workhorse':
          return jsonResponse({ ok: true, data: draft1 });
        case 'devils_advocate': {
          auditCalls += 1;
          return jsonResponse({ ok: true, data: auditCalls === 1 ? rejectedAudit : approvedAudit });
        }
        case 'revise': {
          reviseCalls += 1;
          if (reviseCalls === 1) {
            return new Response('FUNCTION_INVOCATION_TIMEOUT', { status: 504 });
          }
          return jsonResponse({
            ok: true,
            data: { plan: revisedPlan, changesMade: ['Trimmed catering to fit budget'] },
          });
        }
      }
    });

    const result = await runAgentTrio(validInput, undefined, mockFetch);

    expect(reviseCalls).toBe(2);
    expect(result.revisionsUsed).toBe(1);
    expect(result.finalPlan).toEqual(revisedPlan);
    expect(result.finalAudit.approved).toBe(true);
    expect(result.logs.filter((l) => l.stage === 'revision-1' && l.agent === 'Workhorse')).toHaveLength(2);
  });

  it('silently retries once on client-side fetch AbortError timeout and fails if retry also times out', async () => {
    let callCount = 0;
    const recoverOnSecondTryFetch = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }
      const parsed = JSON.parse(String(init?.body)) as { action: AgentAction };
      if (parsed.action === 'mastermind') {
        return Promise.resolve(jsonResponse({ ok: true, data: mastermindMock }));
      }
      if (parsed.action === 'workhorse') {
        return Promise.resolve(jsonResponse({ ok: true, data: makePlan(45000) }));
      }
      return Promise.resolve(
        jsonResponse({
          ok: true,
          data: { approved: true, riskScore: 12, verdict: 'OK', issuesFound: [], strengths: [] },
        })
      );
    });

    const recovered = await runAgentTrio(validInput, undefined, recoverOnSecondTryFetch, {
      fetchTimeoutMs: 20,
    });
    expect(recovered.finalAudit.approved).toBe(true);
    expect(callCount).toBe(4); // 1 aborted mastermind + 1 retried mastermind + 1 workhorse + 1 audit

    let mastermindAttempts = 0;
    const alwaysHangFetch = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      mastermindAttempts += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    });

    await expect(
      runAgentTrio(validInput, undefined, alwaysHangFetch, { fetchTimeoutMs: 20 })
    ).rejects.toThrow(/timed out/i);
    expect(mastermindAttempts).toBe(2);
  });

  it('retries once on malformed AI response shape and fails cleanly if retry also has invalid shape', async () => {
    let mastermindCalls = 0;
    const recoverFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { action: AgentAction };
      switch (parsed.action) {
        case 'mastermind':
          mastermindCalls += 1;
          if (mastermindCalls === 1) {
            return jsonResponse({ ok: true, data: { unexpected: true } });
          }
          return jsonResponse({ ok: true, data: mastermindMock });
        case 'workhorse':
          return jsonResponse({ ok: true, data: makePlan(45000) });
        case 'devils_advocate':
          return jsonResponse({
            ok: true,
            data: { approved: true, riskScore: 14, verdict: 'OK', issuesFound: [], strengths: [] },
          });
        default:
          throw new Error(`Unexpected action ${parsed.action}`);
      }
    });

    const recovered = await runAgentTrio(validInput, undefined, recoverFetch);
    expect(mastermindCalls).toBe(2);
    expect(recovered.finalAudit.approved).toBe(true);

    const alwaysMalformedFetch = vi.fn(async () =>
      jsonResponse({ ok: true, data: { unexpected: true } })
    );

    await expect(runAgentTrio(validInput, undefined, alwaysMalformedFetch)).rejects.toThrow(
      /unexpected response shape/i
    );
    expect(alwaysMalformedFetch).toHaveBeenCalledTimes(2);
  });
});
