import {
  AGENT_API_ENDPOINT,
  AGENT_FETCH_TIMEOUT_MS,
  HTTP_STATUS_GATEWAY_TIMEOUT,
  HTTP_STATUS_REQUEST_TIMEOUT,
  MAX_REVISIONS,
  MAX_TIMEOUT_RETRIES,
  MIN_CHAOS_SCENARIO_LENGTH,
  MS_PER_SECOND,
} from '../constants/config';
import type {
  AgentAction,
  AgentRunResult,
  ChaosRunResult,
  DeterministicIssue,
  DevilsAdvocateReport,
  EventInput,
  EventPlan,
  MastermindOutput,
  ReviseOutput,
  WarRoomLog,
} from '../types/planner';
import { isAbortError, isPlainObject } from '../utils/guards';
import { sanitizeString, validateEventInput } from '../validators/inputValidator';
import { validatePlan } from '../validators/planValidator';

export { AGENT_FETCH_TIMEOUT_MS, MAX_REVISIONS, MAX_TIMEOUT_RETRIES };

/** Optional configuration for client-side agent orchestration. */
export interface AgentRunOptions {
  fetchTimeoutMs?: number;
}

interface AgentApiSuccess {
  ok: true;
  data: unknown;
}

interface AgentApiFailure {
  ok: false;
  error: string;
}

type AgentApiResponse = AgentApiSuccess | AgentApiFailure;

type AgentAttemptResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'retryable'; message: string; cause?: unknown }
  | { kind: 'fatal'; message: string; cause?: unknown };

type ShapeGuard<T> = (value: unknown) => value is T;

function isAgentApiResponse(value: unknown): value is AgentApiResponse {
  if (!isPlainObject(value) || !('ok' in value)) {
    return false;
  }
  if (value.ok === true) {
    return 'data' in value;
  }
  if (value.ok === false) {
    return typeof value.error === 'string';
  }
  return false;
}

function isMastermindOutput(value: unknown): value is MastermindOutput {
  return (
    isPlainObject(value) &&
    Array.isArray(value.tasks) &&
    Array.isArray(value.budgetGuidelines)
  );
}

function isEventPlan(value: unknown): value is EventPlan {
  return (
    isPlainObject(value) &&
    Array.isArray(value.schedule) &&
    Array.isArray(value.budgetSplit) &&
    Array.isArray(value.checklist)
  );
}

function isDevilsAdvocateReport(value: unknown): value is DevilsAdvocateReport {
  return (
    isPlainObject(value) &&
    typeof value.approved === 'boolean' &&
    typeof value.riskScore === 'number' &&
    Array.isArray(value.issuesFound)
  );
}

function isReviseOutput(value: unknown): value is ReviseOutput {
  return isPlainObject(value) && isEventPlan(value.plan);
}

type LogEmitter = (
  agent: WarRoomLog['agent'],
  stage: string,
  status: WarRoomLog['status'],
  summary: string,
  payload?: unknown
) => void;

function createLogFactory(
  logs: WarRoomLog[],
  onLog?: (log: WarRoomLog) => void
): LogEmitter {
  let seq = 0;
  return (agent, stage, status, summary, payload) => {
    seq += 1;
    const entry: WarRoomLog = {
      id: `log-${seq}-${Date.now()}`,
      timestamp: new Date().toISOString(),
      agent,
      stage,
      status,
      summary,
      ...(payload !== undefined ? { payload } : {}),
    };
    logs.push(entry);
    onLog?.(entry);
  };
}

function validateOrThrowInput(input: EventInput): EventInput {
  const validation = validateEventInput(input);
  if (!validation.valid) {
    const details = Object.entries(validation.errors)
      .map(([field, msg]) => `${field}: ${msg}`)
      .join('; ');
    throw new Error(`Invalid event input: ${details}`);
  }
  return validation.data;
}

function emitDevilsAdvocateResult(
  emitLog: LogEmitter,
  stage: string,
  audit: DevilsAdvocateReport
): void {
  emitLog(
    'DevilsAdvocate',
    stage,
    audit.approved ? 'passed' : 'rejected',
    `${audit.approved ? 'Approved' : 'Rejected'} (Risk score: ${audit.riskScore}/100) — ${audit.verdict}`,
    audit
  );
}

async function readTimeoutErrorMessage(response: Response, action: AgentAction): Promise<string> {
  const fallback = `Agent API (${action}) timed out (HTTP ${response.status}). Please retry shortly.`;
  try {
    const parsed: unknown = await response.json();
    if (isAgentApiResponse(parsed) && !parsed.ok && parsed.error) {
      return parsed.error;
    }
  } catch (err) {
    console.warn(`[orchestrator] Non-JSON timeout response for ${action} (HTTP ${response.status}):`, err);
  }
  return fallback;
}

async function executeAgentAttempt<T>(
  action: AgentAction,
  requestBody: string,
  fetcher: typeof fetch,
  timeoutMs: number,
  isValidData: ShapeGuard<T>
): Promise<AgentAttemptResult<T>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetcher(AGENT_API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: requestBody,
    });

    if (
      response.status === HTTP_STATUS_GATEWAY_TIMEOUT ||
      response.status === HTTP_STATUS_REQUEST_TIMEOUT
    ) {
      return {
        kind: 'retryable',
        message: await readTimeoutErrorMessage(response, action),
      };
    }

    let rawParsed: unknown;
    try {
      rawParsed = await response.json();
    } catch (err) {
      return {
        kind: 'fatal',
        message: `Agent API (${action}) returned invalid JSON (HTTP ${response.status}).`,
        cause: err,
      };
    }

    if (!isAgentApiResponse(rawParsed) || !response.ok || !rawParsed.ok) {
      const errorMessage =
        isAgentApiResponse(rawParsed) && !rawParsed.ok && rawParsed.error
          ? rawParsed.error
          : `Agent API (${action}) failed with HTTP ${response.status}.`;
      return {
        kind: /timed?\s*out/i.test(errorMessage) ? 'retryable' : 'fatal',
        message: errorMessage,
      };
    }

    if (!isValidData(rawParsed.data)) {
      return {
        kind: 'retryable',
        message: `Agent API (${action}) returned an unexpected response shape. Please retry shortly.`,
      };
    }

    return { kind: 'ok', data: rawParsed.data };
  } catch (err) {
    if (isAbortError(err)) {
      return {
        kind: 'retryable',
        message: `Agent API (${action}) timed out after ${Math.round(timeoutMs / MS_PER_SECOND)}s. Please retry shortly.`,
        cause: err,
      };
    }
    if (err instanceof Error && /timed?\s*out/i.test(err.message)) {
      return { kind: 'retryable', message: err.message, cause: err };
    }
    return {
      kind: 'fatal',
      message: err instanceof Error ? err.message : `Agent API (${action}) request failed.`,
      cause: err,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function callAgentEndpoint<T>(
  action: AgentAction,
  input: EventInput,
  payload: Record<string, unknown> | undefined,
  fetcher: typeof fetch,
  timeoutMs: number = AGENT_FETCH_TIMEOUT_MS,
  isValidData: ShapeGuard<T>
): Promise<T> {
  const requestBody = JSON.stringify({
    action,
    input,
    ...(payload !== undefined ? { payload } : {}),
  });

  for (let attempt = 0; attempt <= MAX_TIMEOUT_RETRIES; attempt += 1) {
    const outcome = await executeAgentAttempt(action, requestBody, fetcher, timeoutMs, isValidData);
    if (outcome.kind === 'ok') {
      return outcome.data;
    }
    if (outcome.kind === 'retryable' && attempt < MAX_TIMEOUT_RETRIES) {
      continue;
    }
    throw new Error(
      outcome.message,
      outcome.cause !== undefined ? { cause: outcome.cause } : undefined
    );
  }

  throw new Error(`Agent API (${action}) timed out. Please retry shortly.`);
}

function hasCriticalDeterministicIssues(issues: DeterministicIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'critical');
}

function summarizeDeterministic(issues: DeterministicIssue[]): string {
  if (issues.length === 0) {
    return 'Zero deterministic issues detected.';
  }
  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.length - criticalCount;
  return `Detected ${criticalCount} critical and ${warningCount} warning deterministic issue(s).`;
}

/**
 * Orchestrates the 3-agent TrioPlan workflow (Mastermind -> Workhorse -> Validator + Devil's Advocate -> Revisions).
 *
 * @param input Event planning brief from the user.
 * @param onLog Optional callback invoked for each live War Room log entry.
 * @param fetcher Fetch implementation (defaults to global fetch).
 * @param options Optional timeout overrides.
 * @returns Full run result including Draft 1, final verified plan, audits, and logs.
 */
export async function runAgentTrio(
  input: EventInput,
  onLog?: (log: WarRoomLog) => void,
  fetcher: typeof fetch = fetch,
  options: AgentRunOptions = {}
): Promise<AgentRunResult> {
  const fetchTimeoutMs = options.fetchTimeoutMs ?? AGENT_FETCH_TIMEOUT_MS;
  const sanitizedInput = validateOrThrowInput(input);
  const logs: WarRoomLog[] = [];
  const emitLog = createLogFactory(logs, onLog);

  // 1. Mastermind
  emitLog('Mastermind', 'strategy', 'running', 'Decomposing event brief into strategy and budget guidelines.');
  const mastermind = await callAgentEndpoint<MastermindOutput>(
    'mastermind',
    sanitizedInput,
    undefined,
    fetcher,
    fetchTimeoutMs,
    isMastermindOutput
  );
  emitLog(
    'Mastermind',
    'strategy',
    'passed',
    `Blueprint ready with ${mastermind.tasks.length} tasks and ${mastermind.budgetGuidelines.length} budget categories.`,
    mastermind
  );

  // 2. Workhorse Draft 1
  emitLog('Workhorse', 'draft-1', 'running', 'Drafting initial schedule, itemized budget, and 3-phase checklist.');
  const draft1 = await callAgentEndpoint<EventPlan>(
    'workhorse',
    sanitizedInput,
    { mastermind },
    fetcher,
    fetchTimeoutMs,
    isEventPlan
  );
  emitLog(
    'Workhorse',
    'draft-1',
    'passed',
    `Draft 1 complete (${draft1.schedule.length} schedule blocks, ${draft1.budgetSplit.length} budget items, ${draft1.checklist.length} checklist items).`,
    draft1
  );

  // 3. Deterministic Audit on Draft 1
  const deterministicIssuesDraft1 = validatePlan(draft1, sanitizedInput);
  const draft1Critical = hasCriticalDeterministicIssues(deterministicIssuesDraft1);
  emitLog(
    'Validator',
    'audit-1',
    draft1Critical ? 'rejected' : 'passed',
    summarizeDeterministic(deterministicIssuesDraft1),
    deterministicIssuesDraft1
  );

  // 4. Devil's Advocate Audit 1
  emitLog('DevilsAdvocate', 'audit-1', 'running', 'Stress-testing Draft 1 for logistical and budget flaws.');
  const audit1 = await callAgentEndpoint<DevilsAdvocateReport>(
    'devils_advocate',
    sanitizedInput,
    { plan: draft1, deterministicIssues: deterministicIssuesDraft1, round: 1, isVerification: false },
    fetcher,
    fetchTimeoutMs,
    isDevilsAdvocateReport
  );
  emitDevilsAdvocateResult(emitLog, 'audit-1', audit1);

  // 5. Bounded Revision Loop
  let currentPlan: EventPlan = draft1;
  let currentAudit: DevilsAdvocateReport = audit1;
  let currentDeterministicIssues: DeterministicIssue[] = deterministicIssuesDraft1;
  let revisionsUsed = 0;
  const changesMade: string[] = [];

  while (
    revisionsUsed < MAX_REVISIONS &&
    (!currentAudit.approved || hasCriticalDeterministicIssues(currentDeterministicIssues))
  ) {
    revisionsUsed += 1;
    const stage = `revision-${revisionsUsed}`;

    emitLog(
      'Workhorse',
      stage,
      'running',
      `Executing revision ${revisionsUsed}/${MAX_REVISIONS} to resolve flagged issues.`
    );
    const revised = await callAgentEndpoint<ReviseOutput>(
      'revise',
      sanitizedInput,
      {
        previousPlan: currentPlan,
        deterministicIssues: currentDeterministicIssues,
        audit: currentAudit,
      },
      fetcher,
      fetchTimeoutMs,
      isReviseOutput
    );

    currentPlan = revised.plan;
    if (Array.isArray(revised.changesMade)) {
      changesMade.push(...revised.changesMade);
    }

    emitLog(
      'Workhorse',
      stage,
      'fixed',
      `Revision ${revisionsUsed} applied (${revised.changesMade?.length ?? 0} change(s)).`,
      revised
    );

    // Re-run deterministic validator
    currentDeterministicIssues = validatePlan(currentPlan, sanitizedInput);
    const hasCritical = hasCriticalDeterministicIssues(currentDeterministicIssues);
    emitLog(
      'Validator',
      stage,
      hasCritical ? 'rejected' : 'passed',
      summarizeDeterministic(currentDeterministicIssues),
      currentDeterministicIssues
    );

    // Re-run Devil's Advocate verification
    emitLog(
      'DevilsAdvocate',
      stage,
      'running',
      `Re-auditing plan after revision ${revisionsUsed}.`
    );
    currentAudit = await callAgentEndpoint<DevilsAdvocateReport>(
      'devils_advocate',
      sanitizedInput,
      {
        plan: currentPlan,
        deterministicIssues: currentDeterministicIssues,
        round: revisionsUsed + 1,
        isVerification: true,
      },
      fetcher,
      fetchTimeoutMs,
      isDevilsAdvocateReport
    );
    emitDevilsAdvocateResult(emitLog, stage, currentAudit);
  }

  return {
    input: sanitizedInput,
    mastermind,
    draft1,
    audit1,
    deterministicIssuesDraft1,
    finalPlan: currentPlan,
    finalAudit: currentAudit,
    deterministicIssuesFinal: currentDeterministicIssues,
    revisionsUsed,
    logs,
    changesMade,
  };
}

/**
 * Adapts an existing EventPlan to an unexpected Chaos Mode disruption and runs fresh validation + audit.
 *
 * @param input Event planning brief (potentially adjusted for budget/guest chaos).
 * @param currentPlan Verified plan to adapt.
 * @param chaosScenario User-selected or custom disruption scenario.
 * @param onLog Optional callback invoked for each live War Room log entry.
 * @param fetcher Fetch implementation (defaults to global fetch).
 * @param options Optional timeout overrides.
 * @returns Adapted plan, fresh audit, deterministic issues, changesMade, and logs.
 */
export async function runChaosMode(
  input: EventInput,
  currentPlan: EventPlan,
  chaosScenario: string,
  onLog?: (log: WarRoomLog) => void,
  fetcher: typeof fetch = fetch,
  options: AgentRunOptions = {}
): Promise<ChaosRunResult> {
  const fetchTimeoutMs = options.fetchTimeoutMs ?? AGENT_FETCH_TIMEOUT_MS;
  const sanitizedInput = validateOrThrowInput(input);

  const cleanScenario = sanitizeString(chaosScenario);
  if (cleanScenario.length < MIN_CHAOS_SCENARIO_LENGTH) {
    throw new Error(`Chaos scenario must be at least ${MIN_CHAOS_SCENARIO_LENGTH} characters.`);
  }

  const logs: WarRoomLog[] = [];
  const emitLog = createLogFactory(logs, onLog);

  const baselineIssues = validatePlan(currentPlan, sanitizedInput);
  emitLog(
    'Workhorse',
    'chaos-adapt',
    'running',
    `Adapting plan to chaos scenario: "${cleanScenario}".`
  );

  const revised = await callAgentEndpoint<ReviseOutput>(
    'revise',
    sanitizedInput,
    {
      previousPlan: currentPlan,
      deterministicIssues: baselineIssues,
      chaosScenario: cleanScenario,
    },
    fetcher,
    fetchTimeoutMs,
    isReviseOutput
  );

  const changesMade = Array.isArray(revised.changesMade) ? [...revised.changesMade] : [];
  emitLog(
    'Workhorse',
    'chaos-adapt',
    'fixed',
    `Plan adapted with ${changesMade.length} change(s).`,
    revised
  );

  const deterministicIssues = validatePlan(revised.plan, sanitizedInput);
  const hasCritical = hasCriticalDeterministicIssues(deterministicIssues);
  emitLog(
    'Validator',
    'chaos-audit',
    hasCritical ? 'rejected' : 'passed',
    summarizeDeterministic(deterministicIssues),
    deterministicIssues
  );

  emitLog(
    'DevilsAdvocate',
    'chaos-audit',
    'running',
    'Stress-testing adapted plan against chaos constraints.'
  );
  const audit = await callAgentEndpoint<DevilsAdvocateReport>(
    'devils_advocate',
    sanitizedInput,
    {
      plan: revised.plan,
      deterministicIssues,
      chaosScenario: cleanScenario,
      isVerification: true,
    },
    fetcher,
    fetchTimeoutMs,
    isDevilsAdvocateReport
  );
  emitDevilsAdvocateResult(emitLog, 'chaos-audit', audit);

  return {
    plan: revised.plan,
    audit,
    deterministicIssues,
    changesMade,
    logs,
  };
}
