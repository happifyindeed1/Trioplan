import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AgentAction, Currency, EventInput } from '../src/types/planner';

export const maxDuration = 60;

export const MAX_BODY_BYTES = 100 * 1024;
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const FALLBACK_GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;
export const MAX_FALLBACK_HOPS = 2;
export const RETRY_BACKOFF_MS = 500;
export const GEMINI_ATTEMPT_TIMEOUT_MS = 25_000;
export const GEMINI_TOTAL_TIMEOUT_MS = 55_000;
export const GEMINI_MAX_OUTPUT_TOKENS = 4096;

const MIN_CHAOS_SCENARIO_LENGTH = 3;
const MAX_CHAOS_SCENARIO_LENGTH = 500;

const VALID_CURRENCIES: readonly Currency[] = ['INR', 'USD', 'EUR', 'GBP'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MIN_EVENT_TYPE_LENGTH = 3;
const MAX_EVENT_TYPE_LENGTH = 120;
const MIN_BUDGET = 100;
const MAX_BUDGET = 100_000_000;
const MIN_GUESTS = 1;
const MAX_GUESTS = 50_000;
const MAX_NOTES_LENGTH = 300;

export const VALID_ACTIONS: readonly AgentAction[] = [
  'mastermind',
  'workhorse',
  'devils_advocate',
  'revise',
];

const SAFE_MODEL_PATTERN = /^[a-zA-Z0-9._-]+$/;

export interface AgentHttpRequest {
  method: string;
  rawBody: string;
  byteLength?: number;
}

export interface AgentHandlerEnv {
  apiKey?: string;
  model?: string;
}

export interface AgentHandlerOptions {
  retryBackoffMs?: number;
  attemptTimeoutMs?: number;
  totalTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface AgentHttpResponse {
  status: number;
  body:
    | { ok: true; data: unknown }
    | { ok: false; error: string; details?: Record<string, string> };
}

export type VercelNodeRequest = IncomingMessage & { body?: unknown };
export type VercelNodeResponse = ServerResponse;

type InputValidationResult =
  | { valid: true; data: EventInput }
  | { valid: false; errors: Record<string, string> };

interface GeminiCandidatePart {
  text?: string;
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: GeminiCandidatePart[];
    };
    finishReason?: string;
  }>;
  error?: {
    message?: string;
    code?: number;
  };
}

function sanitizeString(value: string): string {
  return value.replace(/[<>]/g, '').trim();
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

function validateEventInput(raw: unknown): InputValidationResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      valid: false,
      errors: { _form: 'Input must be a JSON object.' },
    };
  }

  const record = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  let eventType = '';
  if (typeof record.eventType !== 'string') {
    errors.eventType = 'Event type is required and must be a string.';
  } else {
    eventType = sanitizeString(record.eventType);
    if (eventType.length < MIN_EVENT_TYPE_LENGTH || eventType.length > MAX_EVENT_TYPE_LENGTH) {
      errors.eventType = `Event type must be between ${MIN_EVENT_TYPE_LENGTH} and ${MAX_EVENT_TYPE_LENGTH} characters.`;
    }
  }

  let date = '';
  if (typeof record.date !== 'string') {
    errors.date = 'Date is required in YYYY-MM-DD format.';
  } else {
    date = sanitizeString(record.date);
    if (!isValidCalendarDate(date)) {
      errors.date = 'Date must be a valid calendar date in YYYY-MM-DD format.';
    }
  }

  const budget = record.budget;
  if (
    typeof budget !== 'number' ||
    !Number.isFinite(budget) ||
    budget < MIN_BUDGET ||
    budget > MAX_BUDGET
  ) {
    errors.budget = `Budget must be a finite number between ${MIN_BUDGET} and ${MAX_BUDGET}.`;
  }

  const guests = record.guests;
  if (
    typeof guests !== 'number' ||
    !Number.isInteger(guests) ||
    guests < MIN_GUESTS ||
    guests > MAX_GUESTS
  ) {
    errors.guests = `Guests must be an integer between ${MIN_GUESTS} and ${MAX_GUESTS}.`;
  }

  let currency: Currency = 'INR';
  if (record.currency !== undefined && record.currency !== null && record.currency !== '') {
    if (typeof record.currency !== 'string') {
      errors.currency = `Currency must be one of ${VALID_CURRENCIES.join(', ')}.`;
    } else {
      const sanitizedCurrency = sanitizeString(record.currency);
      if (sanitizedCurrency === '') {
        currency = 'INR';
      } else if (VALID_CURRENCIES.includes(sanitizedCurrency as Currency)) {
        currency = sanitizedCurrency as Currency;
      } else {
        errors.currency = `Currency must be one of ${VALID_CURRENCIES.join(', ')}.`;
      }
    }
  }

  let notes: string | undefined;
  if (record.notes !== undefined && record.notes !== null) {
    if (typeof record.notes !== 'string') {
      errors.notes = 'Notes must be a string.';
    } else {
      const sanitizedNotes = sanitizeString(record.notes);
      if (sanitizedNotes.length > MAX_NOTES_LENGTH) {
        errors.notes = `Notes must not exceed ${MAX_NOTES_LENGTH} characters.`;
      } else if (sanitizedNotes.length > 0) {
        notes = sanitizedNotes;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  const data: EventInput = {
    eventType,
    date,
    budget: budget as number,
    guests: guests as number,
    currency,
    ...(notes !== undefined ? { notes } : {}),
  };

  return { valid: true, data };
}

const SYSTEM_PROMPTS: Record<AgentAction, string> = {
  mastermind: `You are Mastermind, the lead Event Strategy Architect in the TrioPlan 3-agent team.
Your job is to decompose an event brief into a sharp strategic blueprint, realistic percentage budget guidelines, and concrete execution tasks for Workhorse.

Rules:
- Respond with ONLY valid JSON matching the exact schema below. Do not include markdown fences, comments, or extra prose.
- Tailor every guideline and task specifically to the eventType, date, guest count, budget, currency, and notes.
- Budget guideline targetPercent values MUST be positive numbers that sum to 100.
- Include at least 6 actionable tasks covering all three areas: "schedule", "budget", and "checklist".

Required JSON Schema (MastermindOutput):
{
  "eventSummary": "string (concise 1-2 sentence strategic framing)",
  "strategyNotes": "string (key logistical constraints, seasonal/venue considerations, and risk priorities)",
  "budgetGuidelines": [
    { "category": "string", "targetPercent": number }
  ],
  "tasks": [
    { "id": "string (e.g. task-1)", "area": "schedule" | "budget" | "checklist", "instruction": "string" }
  ]
}`,

  workhorse: `You are Workhorse, the Senior Event Operations Producer in the TrioPlan 3-agent team.
Your job is to execute Mastermind's strategic blueprint and produce a complete, production-ready EventPlan.

Rules:
- Respond with ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra commentary.
- SCHEDULE: Produce at least 6 chronological schedule items using strict 24-hour "HH:MM" times (00:00 to 23:59) with endTime strictly greater than startTime and ZERO overlaps. Include dedicated setup/AV check, guest arrival, breaks/buffers (never exceed 180 continuous minutes without a break/buffer block), and teardown.
- BUDGET: Produce at least 6 itemized budget rows with positive finite estimatedCost numbers whose total sum is STRICTLY <= input.budget (target 80%-98% utilization so contingency is realistic and budget is well used).
- CHECKLIST: Produce at least 9 actionable checklist tasks distributed across ALL THREE phases ("pre-event", "day-of", "post-event"), each with "completed": false.

Required JSON Schema (EventPlan):
{
  "schedule": [
    {
      "id": "string",
      "startTime": "HH:MM",
      "endTime": "HH:MM",
      "title": "string",
      "owner": "string",
      "location": "string",
      "notes": "string"
    }
  ],
  "budgetSplit": [
    {
      "id": "string",
      "category": "string",
      "item": "string",
      "estimatedCost": number,
      "priority": "essential" | "flexible",
      "rationale": "string"
    }
  ],
  "checklist": [
    {
      "id": "string",
      "task": "string",
      "phase": "pre-event" | "day-of" | "post-event",
      "owner": "string",
      "dueOffset": "string (e.g. T-14 days, Day-of 07:30, T+1 day)",
      "completed": false
    }
  ],
  "summary": "string"
}`,

  devils_advocate: `You are Devil's Advocate, a ruthless veteran event producer who has seen every possible event disaster.
Your job is to stress-test the EventPlan against the EventInput, the DeterministicIssue[] report, and real-world operational physics.

Rules:
- Respond with ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra prose.
- You MUST cite and include every single issue provided in deterministicIssues inside your issuesFound array with matching severity.
- Actively hunt for hidden real-world flaws: missing AV/mic/soundcheck before doors open, unrealistic catering cost per guest, missing weather/rain/power backup plan, insufficient setup/teardown turnaround buffers, missing vendor arrival or registration bottlenecks, or under-budgeted essential categories.
- If a chaosScenario is provided, note that this constraint was intentionally injected by the user as a live stress-test. Judge whether the adapted plan realistically mitigates that constraint — do NOT penalize or reject the plan merely because the injected constraint exists.
- Calibration by audit round:
  - Draft 1 (initial audit): Remain strict and flag genuine operational, logistical, or budget flaws. Set "approved": false if there is ANY critical deterministic issue OR ANY genuine major logistical flaw.
  - Verification / Post-Revision rounds (isVerification: true or round > 1): If there are ZERO critical deterministic issues and the major Draft 1 flaws (or chaos constraints) have been addressed, you MUST set "approved": true, lower "riskScore" into the 10-35 range, and downgrade any remaining minor trade-offs to "warning" instead of rejecting endlessly.
- riskScore must be an integer from 0 (bulletproof) to 100 (guaranteed disaster).

Required JSON Schema (DevilsAdvocateReport):
{
  "approved": boolean,
  "riskScore": number,
  "verdict": "string",
  "issuesFound": [
    {
      "severity": "critical" | "warning",
      "category": "budget" | "schedule" | "checklist" | "logistics",
      "issue": "string",
      "requiredFix": "string"
    }
  ],
  "strengths": ["string"]
}`,

  revise: `You are Workhorse in Revision Mode. You have received a previous EventPlan along with deterministic audit issues, a Devil's Advocate critique, and/or a live Chaos Mode disruption scenario.
Your job is to output a repaired EventPlan that resolves EVERY flagged issue and a clear list of changesMade.

Rules:
- Respond with ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra commentary.
- Fix EVERY issue in deterministicIssues and EVERY issue in audit.issuesFound (if provided).
- Adapt thoroughly to chaosScenario if one is provided (e.g., budget cut, venue change, rain, guest surge, vendor cancellation).
- Keep total sum of budgetSplit.estimatedCost STRICTLY <= input.budget, with every estimatedCost > 0.
- Keep all schedule startTime/endTime in strict 24h "HH:MM" format with endTime > startTime, ZERO overlaps, and breaks/buffers breaking up stretches > 180 minutes.
- Maintain checklist coverage across all 3 phases ("pre-event", "day-of", "post-event").
- Populate "changesMade" with specific, concrete descriptions of every modification made compared to the previous plan.
- Keep all notes, rationales, summary, and changesMade crisp and concise (1 short sentence each) so the revised JSON stays compact and fast to generate.

Required JSON Schema (ReviseOutput):
{
  "plan": {
    "schedule": [
      {
        "id": "string",
        "startTime": "HH:MM",
        "endTime": "HH:MM",
        "title": "string",
        "owner": "string",
        "location": "string",
        "notes": "string"
      }
    ],
    "budgetSplit": [
      {
        "id": "string",
        "category": "string",
        "item": "string",
        "estimatedCost": number,
        "priority": "essential" | "flexible",
        "rationale": "string"
      }
    ],
    "checklist": [
      {
        "id": "string",
        "task": "string",
        "phase": "pre-event" | "day-of" | "post-event",
        "owner": "string",
        "dueOffset": "string",
        "completed": false
      }
    ],
    "summary": "string"
  },
  "changesMade": ["string"]
}`,
};

function buildAgentPrompt(
  action: AgentAction,
  input: EventInput,
  payload?: Record<string, unknown>
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = SYSTEM_PROMPTS[action];
  const serializedInput = JSON.stringify(input, null, 2);

  switch (action) {
    case 'mastermind':
      return {
        systemPrompt,
        userPrompt: `Event Brief:\n${serializedInput}\n\nProduce the MastermindOutput JSON now.`,
      };

    case 'workhorse': {
      const mastermind = payload?.mastermind ?? null;
      return {
        systemPrompt,
        userPrompt: `Event Brief:\n${serializedInput}\n\nMastermind Blueprint:\n${JSON.stringify(
          mastermind,
          null,
          2
        )}\n\nProduce the complete EventPlan JSON now.`,
      };
    }

    case 'devils_advocate': {
      const plan = payload?.plan ?? null;
      const deterministicIssues = payload?.deterministicIssues ?? [];
      const isVerification =
        payload?.isVerification === true ||
        (typeof payload?.round === 'number' && payload.round > 1);
      const round =
        typeof payload?.round === 'number' && Number.isInteger(payload.round) && payload.round >= 1
          ? payload.round
          : isVerification
            ? 2
            : 1;
      const roundSection = isVerification
        ? `\n\nAudit Round:\nVerification / Post-Revision Round (Round ${round}). If there are ZERO critical deterministic issues and the major Draft 1 flaws (or chaos constraints) have been addressed, you MUST set "approved": true, set "riskScore" in the 10-35 range, and downgrade minor trade-offs to "warning".`
        : `\n\nAudit Round:\nDraft 1 (Round ${round} - Initial Strict Audit). Flag genuine operational, budget, or logistical flaws.`;
      const chaosScenario =
        typeof payload?.chaosScenario === 'string' ? payload.chaosScenario : undefined;
      const chaosSection = chaosScenario
        ? `\n\nUser-Injected Chaos Scenario (intentionally added by the user as a stress-test — judge whether the plan realistically mitigates this constraint rather than penalizing the plan for the constraint existing):\n${chaosScenario}`
        : '';

      return {
        systemPrompt,
        userPrompt: `Event Brief:\n${serializedInput}\n\nCandidate EventPlan:\n${JSON.stringify(
          plan,
          null,
          2
        )}\n\nDeterministic Validator Findings (MUST all be cited):\n${JSON.stringify(
          deterministicIssues,
          null,
          2
        )}${roundSection}${chaosSection}\n\nProduce your DevilsAdvocateReport JSON now.`,
      };
    }

    case 'revise': {
      const previousPlan = payload?.previousPlan ?? payload?.plan ?? null;
      const deterministicIssues = payload?.deterministicIssues ?? [];
      const audit = payload?.audit ?? null;
      const chaosScenario =
        typeof payload?.chaosScenario === 'string' ? payload.chaosScenario : undefined;

      const auditSection = audit
        ? `\n\nDevil's Advocate Report:\n${JSON.stringify(audit, null, 2)}`
        : '';
      const chaosSection = chaosScenario
        ? `\n\nChaos Mode Disruption Scenario (MUST adapt the plan to survive this):\n${chaosScenario}`
        : '';

      return {
        systemPrompt,
        userPrompt: `Event Brief:\n${serializedInput}\n\nPrevious EventPlan:\n${JSON.stringify(
          previousPlan,
          null,
          2
        )}\n\nDeterministic Issues to Fix:\n${JSON.stringify(
          deterministicIssues,
          null,
          2
        )}${auditSection}${chaosSection}\n\nProduce the revised { "plan": EventPlan, "changesMade": string[] } JSON now. Keep item notes, rationales, summary, and changesMade concise (1 short sentence each).`,
      };
    }
  }
}

/**
 * Strips accidental markdown code fences (e.g. ```json ... ```) from LLM output.
 */
export function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/i.exec(trimmed);
  if (fenceMatch && fenceMatch[1] !== undefined) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

/**
 * Safely parses JSON after stripping markdown code fences.
 */
export function safeParseJson(raw: string): unknown {
  const cleaned = stripCodeFences(raw);
  return JSON.parse(cleaned);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function redactSecret(text: string, secret?: string): string {
  if (!secret || secret.length < 4) {
    return text;
  }
  return text.split(secret).join('[REDACTED]');
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'AbortError'
  );
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * Builds a deduplicated free-tier model fallback chain capped at MAX_FALLBACK_HOPS + 1 models.
 */
export function buildModelFallbackChain(primaryModel: string): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const candidate of [primaryModel, ...FALLBACK_GEMINI_MODELS]) {
    const trimmed = candidate.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    chain.push(trimmed);
    if (chain.length >= MAX_FALLBACK_HOPS + 1) {
      break;
    }
  }
  return chain;
}

/**
 * Core framework-agnostic HTTP handler for POST /api/agent.
 * Shared by both Vercel Serverless Functions (api/agent.ts) and Vite dev middleware.
 */
export async function handleAgentRequest(
  req: AgentHttpRequest,
  env: AgentHandlerEnv = {},
  fetcher: typeof fetch = fetch,
  options: AgentHandlerOptions = {}
): Promise<AgentHttpResponse> {
  if (req.method.toUpperCase() !== 'POST') {
    return {
      status: 405,
      body: { ok: false, error: 'Method not allowed. Use POST.' },
    };
  }

  const byteLength =
    typeof req.byteLength === 'number'
      ? req.byteLength
      : Buffer.byteLength(req.rawBody ?? '', 'utf8');

  if (byteLength > MAX_BODY_BYTES) {
    return {
      status: 413,
      body: { ok: false, error: 'Request payload exceeds 100KB limit.' },
    };
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(req.rawBody);
  } catch {
    return {
      status: 400,
      body: { ok: false, error: 'Invalid JSON request body.' },
    };
  }

  if (!isPlainObject(parsedBody)) {
    return {
      status: 400,
      body: { ok: false, error: 'Request body must be a JSON object.' },
    };
  }

  const action = parsedBody.action;
  if (typeof action !== 'string' || !VALID_ACTIONS.includes(action as AgentAction)) {
    return {
      status: 400,
      body: {
        ok: false,
        error: `Invalid action. Expected one of: ${VALID_ACTIONS.join(', ')}.`,
      },
    };
  }

  const inputValidation = validateEventInput(parsedBody.input);
  if (!inputValidation.valid) {
    return {
      status: 400,
      body: {
        ok: false,
        error: 'Invalid event input.',
        details: inputValidation.errors,
      },
    };
  }

  const rawPayload = parsedBody.payload;
  if (rawPayload !== undefined && !isPlainObject(rawPayload)) {
    return {
      status: 400,
      body: { ok: false, error: 'Optional payload must be a JSON object.' },
    };
  }

  let payloadToUse = rawPayload;
  if (rawPayload && 'chaosScenario' in rawPayload && rawPayload.chaosScenario !== undefined) {
    if (typeof rawPayload.chaosScenario !== 'string') {
      return {
        status: 400,
        body: { ok: false, error: 'chaosScenario must be a string.' },
      };
    }
    const sanitizedScenario = sanitizeString(rawPayload.chaosScenario);
    if (
      sanitizedScenario.length < MIN_CHAOS_SCENARIO_LENGTH ||
      sanitizedScenario.length > MAX_CHAOS_SCENARIO_LENGTH
    ) {
      return {
        status: 400,
        body: {
          ok: false,
          error: `chaosScenario must be between ${MIN_CHAOS_SCENARIO_LENGTH} and ${MAX_CHAOS_SCENARIO_LENGTH} characters.`,
        },
      };
    }
    payloadToUse = { ...payloadToUse, chaosScenario: sanitizedScenario };
  }

  if (rawPayload && 'isVerification' in rawPayload && rawPayload.isVerification !== undefined) {
    if (typeof rawPayload.isVerification !== 'boolean') {
      return {
        status: 400,
        body: { ok: false, error: 'isVerification must be a boolean.' },
      };
    }
    payloadToUse = { ...payloadToUse, isVerification: rawPayload.isVerification };
  }

  if (rawPayload && 'round' in rawPayload && rawPayload.round !== undefined) {
    if (
      typeof rawPayload.round !== 'number' ||
      !Number.isInteger(rawPayload.round) ||
      rawPayload.round < 1 ||
      rawPayload.round > 10
    ) {
      return {
        status: 400,
        body: { ok: false, error: 'round must be an integer between 1 and 10.' },
      };
    }
    payloadToUse = { ...payloadToUse, round: rawPayload.round };
  }

  const apiKey = (env.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    return {
      status: 500,
      body: { ok: false, error: 'Server configuration error: Gemini API key is not configured.' },
    };
  }

  const rawModel = (env.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL).trim();
  const model = rawModel || DEFAULT_GEMINI_MODEL;
  if (!SAFE_MODEL_PATTERN.test(model)) {
    return {
      status: 500,
      body: { ok: false, error: 'Server configuration error: Invalid Gemini model identifier.' },
    };
  }

  const { systemPrompt, userPrompt } = buildAgentPrompt(
    action as AgentAction,
    inputValidation.data,
    payloadToUse
  );

  const retryBackoffMs = options.retryBackoffMs ?? RETRY_BACKOFF_MS;
  const attemptTimeoutMs = options.attemptTimeoutMs ?? GEMINI_ATTEMPT_TIMEOUT_MS;
  const totalTimeoutMs = options.totalTimeoutMs ?? GEMINI_TOTAL_TIMEOUT_MS;
  const sleep = options.sleep ?? defaultSleep;

  const modelsToTry = buildModelFallbackChain(model);
  const deadline = Date.now() + totalTimeoutMs;
  const requestPayload = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.4,
      maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
    },
  });

  for (let attemptIndex = 0; attemptIndex < modelsToTry.length; attemptIndex += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return {
        status: 504,
        body: { ok: false, error: 'AI service request timed out. Please retry shortly.' },
      };
    }

    const attemptModel = modelsToTry[attemptIndex];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      attemptModel
    )}:generateContent`;

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      Math.min(attemptTimeoutMs, remainingMs)
    );

    try {
      const upstreamResponse = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
        body: requestPayload,
      });

      const rawUpstreamText = await upstreamResponse.text();
      let upstreamJson: GeminiResponsePayload | null = null;
      try {
        upstreamJson = JSON.parse(rawUpstreamText) as GeminiResponsePayload;
      } catch {
        upstreamJson = null;
      }

      if (!upstreamResponse.ok) {
        const isRetryable = upstreamResponse.status === 429 || upstreamResponse.status === 503;
        if (isRetryable && attemptIndex < modelsToTry.length - 1) {
          if (deadline - Date.now() > retryBackoffMs + 500) {
            await sleep(retryBackoffMs);
            continue;
          }
        }

        if (upstreamResponse.status === 429) {
          return {
            status: 429,
            body: { ok: false, error: 'AI service rate limit exceeded. Please retry shortly.' },
          };
        }
        if (upstreamResponse.status === 503) {
          return {
            status: 503,
            body: {
              ok: false,
              error: 'AI service is temporarily overloaded across fallback models. Please retry shortly.',
            },
          };
        }

        const upstreamHint = upstreamJson?.error?.message
          ? redactSecret(upstreamJson.error.message, apiKey)
          : `Upstream status ${upstreamResponse.status}`;
        return {
          status: 502,
          body: {
            ok: false,
            error: `AI service error: ${upstreamHint}`,
          },
        };
      }

      const candidateText = upstreamJson?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof candidateText !== 'string' || !candidateText.trim()) {
        return {
          status: 502,
          body: { ok: false, error: 'AI service returned an empty response.' },
        };
      }

      let parsedData: unknown;
      try {
        parsedData = safeParseJson(candidateText);
      } catch {
        return {
          status: 502,
          body: { ok: false, error: 'AI service returned malformed JSON output.' },
        };
      }

      return {
        status: 200,
        body: { ok: true, data: parsedData },
      };
    } catch (err) {
      if (isAbortError(err)) {
        if (attemptIndex < modelsToTry.length - 1 && deadline - Date.now() > retryBackoffMs + 500) {
          await sleep(retryBackoffMs);
          continue;
        }
        return {
          status: 504,
          body: { ok: false, error: 'AI service request timed out. Please retry shortly.' },
        };
      }

      const message = err instanceof Error ? redactSecret(err.message, apiKey) : 'Unknown error';
      return {
        status: 502,
        body: { ok: false, error: `Failed to reach AI service: ${message}` },
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    status: 503,
    body: {
      ok: false,
      error: 'AI service is temporarily overloaded across fallback models. Please retry shortly.',
    },
  };
}

function sendJson(res: VercelNodeResponse, status: number, payload: unknown): void {
  if (res.writableEnded) {
    return;
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readIncomingBody(
  req: VercelNodeRequest,
  maxBytes: number
): Promise<{ tooLarge: boolean; invalidJson: boolean; text: string }> {
  const contentLengthHeader = req.headers?.['content-length'];
  const contentLengthValue = Array.isArray(contentLengthHeader)
    ? contentLengthHeader[0]
    : contentLengthHeader;
  if (typeof contentLengthValue === 'string') {
    const parsedLength = Number(contentLengthValue);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      if (typeof req.resume === 'function') {
        req.resume();
      }
      return { tooLarge: true, invalidJson: false, text: '' };
    }
  }

  if ('body' in req) {
    let preParsedBody: unknown;
    try {
      preParsedBody = req.body;
    } catch {
      return { tooLarge: false, invalidJson: true, text: '' };
    }

    if (preParsedBody !== undefined) {
      let text: string;
      if (typeof preParsedBody === 'string') {
        text = preParsedBody;
      } else if (Buffer.isBuffer(preParsedBody)) {
        text = preParsedBody.toString('utf8');
      } else if (preParsedBody instanceof Uint8Array) {
        text = Buffer.from(preParsedBody).toString('utf8');
      } else {
        text = JSON.stringify(preParsedBody);
      }

      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        return { tooLarge: true, invalidJson: false, text: '' };
      }

      return { tooLarge: false, invalidJson: false, text };
    }
  }

  if (req.readableEnded || typeof req.on !== 'function') {
    return { tooLarge: false, invalidJson: false, text: '' };
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        settled = true;
        if (typeof req.destroy === 'function') {
          req.destroy();
        }
        resolve({ tooLarge: true, invalidJson: false, text: '' });
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve({
        tooLarge: false,
        invalidJson: false,
        text: Buffer.concat(chunks).toString('utf8'),
      });
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export default async function handler(
  req: VercelNodeRequest,
  res: VercelNodeResponse
): Promise<void> {
  try {
    const method = req.method ?? 'GET';
    if (method.toUpperCase() !== 'POST') {
      const result = await handleAgentRequest({
        method,
        rawBody: '',
      });
      sendJson(res, result.status, result.body);
      return;
    }

    const { tooLarge, invalidJson, text } = await readIncomingBody(req, MAX_BODY_BYTES);
    if (tooLarge) {
      sendJson(res, 413, { ok: false, error: 'Request payload exceeds 100KB limit.' });
      return;
    }
    if (invalidJson) {
      sendJson(res, 400, { ok: false, error: 'Invalid JSON request body.' });
      return;
    }

    const result = await handleAgentRequest({
      method,
      rawBody: text,
    });

    if (result.status >= 500 && !result.body.ok) {
      console.error('[api/agent] Server error:', result.body.error);
    }

    sendJson(res, result.status, result.body);
  } catch (err) {
    console.error(
      '[api/agent] Unexpected handler error:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    sendJson(res, 500, {
      ok: false,
      error: 'Internal server error handling agent request.',
    });
  }
}
