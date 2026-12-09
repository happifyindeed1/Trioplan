import { buildAgentPrompt } from '../src/agents/prompts';
import type { AgentAction } from '../src/types/planner';
import { validateEventInput } from '../src/validators/inputValidator';

export const MAX_BODY_BYTES = 100 * 1024;
export const GEMINI_TIMEOUT_MS = 25_000;
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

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

export interface AgentHttpResponse {
  status: number;
  body:
    | { ok: true; data: unknown }
    | { ok: false; error: string; details?: Record<string, string> };
}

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

/**
 * Core framework-agnostic HTTP handler for POST /api/agent.
 * Shared by both Vercel Serverless Functions (api/agent.ts) and Vite dev middleware.
 */
export async function handleAgentRequest(
  req: AgentHttpRequest,
  env: AgentHandlerEnv = {},
  fetcher: typeof fetch = fetch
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
    rawPayload
  );

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const upstreamResponse = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      signal: controller.signal,
      body: JSON.stringify({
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
        },
      }),
    });

    const rawUpstreamText = await upstreamResponse.text();
    let upstreamJson: GeminiResponsePayload | null = null;
    try {
      upstreamJson = JSON.parse(rawUpstreamText) as GeminiResponsePayload;
    } catch {
      upstreamJson = null;
    }

    if (!upstreamResponse.ok) {
      const status =
        upstreamResponse.status === 429
          ? 429
          : upstreamResponse.status >= 500
            ? 502
            : 502;
      const upstreamHint = upstreamJson?.error?.message
        ? redactSecret(upstreamJson.error.message, apiKey)
        : `Upstream status ${upstreamResponse.status}`;
      return {
        status,
        body: {
          ok: false,
          error:
            status === 429
              ? 'AI service rate limit exceeded. Please retry shortly.'
              : `AI service error: ${upstreamHint}`,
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
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        status: 504,
        body: { ok: false, error: 'AI service request timed out after 25 seconds.' },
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
