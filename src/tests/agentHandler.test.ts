import { describe, expect, it, vi } from 'vitest';
import {
  buildModelFallbackChain,
  handleAgentRequest,
  MAX_BODY_BYTES,
  RETRY_BACKOFF_MS,
  stripCodeFences,
} from '../../server/agentHandler';
import type { EventInput } from '../types/planner';

const validInput: EventInput = {
  eventType: 'Design Workshop',
  date: '2026-07-15',
  budget: 15000,
  guests: 30,
  currency: 'USD',
};

describe('agentHandler', () => {
  it('strips accidental markdown code fences cleanly', () => {
    const fenced = '```json\n{"eventSummary":"ok"}\n```';
    expect(stripCodeFences(fenced)).toBe('{"eventSummary":"ok"}');
  });

  it('rejects non-POST methods with 405', async () => {
    const res = await handleAgentRequest(
      { method: 'GET', rawBody: '' },
      { apiKey: 'test-key-123456' }
    );
    expect(res.status).toBe(405);
    expect(res.body.ok).toBe(false);
  });

  it('rejects payloads exceeding 100KB with 413', async () => {
    const oversized = JSON.stringify({
      action: 'mastermind',
      input: validInput,
      payload: { pad: 'a'.repeat(MAX_BODY_BYTES + 10) },
    });
    const res = await handleAgentRequest(
      { method: 'POST', rawBody: oversized },
      { apiKey: 'test-key-123456' }
    );
    expect(res.status).toBe(413);
    expect(res.body.ok).toBe(false);
  });

  it('rejects invalid action and invalid input with 400', async () => {
    const badAction = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'unknown', input: validInput }),
      },
      { apiKey: 'test-key-123456' }
    );
    expect(badAction.status).toBe(400);

    const badInput = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({
          action: 'mastermind',
          input: { ...validInput, guests: 0 },
        }),
      },
      { apiKey: 'test-key-123456' }
    );
    expect(badInput.status).toBe(400);
  });

  it('returns 500 without leaking details when GEMINI_API_KEY is missing', async () => {
    const original = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const res = await handleAgentRequest({
        method: 'POST',
        rawBody: JSON.stringify({ action: 'mastermind', input: validInput }),
      });
      expect(res.status).toBe(500);
      expect(res.body.ok).toBe(false);
    } finally {
      if (original !== undefined) {
        process.env.GEMINI_API_KEY = original;
      }
    }
  });

  it('sends x-goog-api-key header (never query param) and parses fenced JSON response', async () => {
    const secretKey = 'AIzaSuperSecretTestKey999';
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};

    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '```json\n{"eventSummary":"Done","strategyNotes":"Good","budgetGuidelines":[],"tasks":[]}\n```',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const res = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'mastermind', input: validInput }),
      },
      { apiKey: secretKey, model: 'gemini-2.5-flash' },
      mockFetch
    );

    expect(capturedUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
    );
    expect(capturedUrl).not.toContain(secretKey);
    expect(capturedHeaders['x-goog-api-key']).toBe(secretKey);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      data: {
        eventSummary: 'Done',
        strategyNotes: 'Good',
        budgetGuidelines: [],
        tasks: [],
      },
    });
  });

  it('redacts API key if an upstream error echoes it', async () => {
    const secretKey = 'AIzaSuperSecretLeakCheck';
    const mockFetch = vi.fn(async () => {
      throw new Error(`Connection failed with key ${secretKey}`);
    });

    const res = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'mastermind', input: validInput }),
      },
      { apiKey: secretKey },
      mockFetch
    );

    expect(res.status).toBe(502);
    expect(res.body.ok).toBe(false);
    if (!res.body.ok) {
      expect(res.body.error).not.toContain(secretKey);
      expect(res.body.error).toContain('[REDACTED]');
    }
  });

  it('retries with 500ms backoff on HTTP 503 and succeeds via the fallback model', async () => {
    const calledUrls: string[] = [];
    const sleepSpy = vi.fn(async () => undefined);

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      calledUrls.push(target);

      if (calledUrls.length === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      eventSummary: 'Fallback worked',
                      strategyNotes: 'Recovered smoothly',
                      budgetGuidelines: [],
                      tasks: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const res = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'mastermind', input: validInput }),
      },
      { apiKey: 'test-key-123456', model: 'gemini-3.8-flash' },
      mockFetch,
      { sleep: sleepSpy }
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      data: {
        eventSummary: 'Fallback worked',
        strategyNotes: 'Recovered smoothly',
        budgetGuidelines: [],
        tasks: [],
      },
    });
    expect(sleepSpy).toHaveBeenCalledTimes(1);
    expect(sleepSpy).toHaveBeenCalledWith(RETRY_BACKOFF_MS);
    expect(calledUrls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
    ]);
  });

  it('falls back through 429 then 503 to the third model with 500ms backoff each hop', async () => {
    const calledUrls: string[] = [];
    const sleepSpy = vi.fn(async () => undefined);

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      calledUrls.push(String(url));
      if (calledUrls.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), { status: 429 });
      }
      if (calledUrls.length === 2) {
        return new Response(JSON.stringify({ error: { message: 'Overloaded' } }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"eventSummary":"Third tier","strategyNotes":"OK","budgetGuidelines":[],"tasks":[]}' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const res = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'mastermind', input: validInput }),
      },
      { apiKey: 'test-key-123456', model: 'gemini-3.8-flash' },
      mockFetch,
      { sleep: sleepSpy }
    );

    expect(res.status).toBe(200);
    expect(sleepSpy).toHaveBeenCalledTimes(2);
    expect(sleepSpy).toHaveBeenNthCalledWith(1, 500);
    expect(sleepSpy).toHaveBeenNthCalledWith(2, 500);
    expect(calledUrls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    ]);
  });

  it('deduplicates fallback chain and caps custom primary model at max 2 fallback hops', async () => {
    expect(buildModelFallbackChain('gemini-3.8-flash')).toEqual([
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
    ]);
    expect(buildModelFallbackChain('gemini-2.5-pro')).toEqual([
      'gemini-2.5-pro',
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
    ]);

    const calledUrls: string[] = [];
    const sleepSpy = vi.fn(async () => undefined);
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      calledUrls.push(String(url));
      return new Response(JSON.stringify({ error: { message: 'Busy' } }), { status: 503 });
    });

    const res = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'mastermind', input: validInput }),
      },
      { apiKey: 'test-key-123456', model: 'gemini-2.5-pro' },
      mockFetch,
      { sleep: sleepSpy }
    );

    expect(res.status).toBe(503);
    expect(res.body.ok).toBe(false);
    expect(sleepSpy).toHaveBeenCalledTimes(2);
    expect(calledUrls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
    ]);
  });

  it('does not retry or fall back on non-retryable upstream 400 errors', async () => {
    const sleepSpy = vi.fn(async () => undefined);
    const mockFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ error: { message: 'Bad request schema' } }), { status: 400 });
    });

    const res = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'mastermind', input: validInput }),
      },
      { apiKey: 'test-key-123456', model: 'gemini-3.8-flash' },
      mockFetch,
      { sleep: sleepSpy }
    );

    expect(res.status).toBe(502);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(sleepSpy).not.toHaveBeenCalled();
  });

  it('sanitizes payload.chaosScenario server-side and rejects invalid scenarios with 400', async () => {
    let sentBody = '';
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sentBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"plan":{"schedule":[],"budgetSplit":[],"checklist":[],"summary":"ok"},"changesMade":[]}' }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const okRes = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({
          action: 'revise',
          input: validInput,
          payload: {
            previousPlan: { schedule: [], budgetSplit: [], checklist: [], summary: 's' },
            deterministicIssues: [],
            chaosScenario: '  <script>Rainstorm forces indoor move</script>  ',
          },
        }),
      },
      { apiKey: 'test-key-123456' },
      mockFetch
    );

    expect(okRes.status).toBe(200);
    expect(sentBody).toContain('scriptRainstorm forces indoor move/script');
    expect(sentBody).not.toContain('<script>');

    const badRes = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({
          action: 'revise',
          input: validInput,
          payload: {
            chaosScenario: 'x'.repeat(501),
          },
        }),
      },
      { apiKey: 'test-key-123456' },
      mockFetch
    );

    expect(badRes.status).toBe(400);
    expect(badRes.body.ok).toBe(false);
  });

  it('forwards sanitized chaosScenario and verification calibration to devils_advocate prompts', async () => {
    let sentBody = '';
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sentBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '{"approved":true,"riskScore":20,"verdict":"Mitigated.","issuesFound":[],"strengths":["Covered"]}',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const res = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({
          action: 'devils_advocate',
          input: validInput,
          payload: {
            plan: { schedule: [], budgetSplit: [], checklist: [], summary: 'ok' },
            deterministicIssues: [],
            chaosScenario: '  Cut budget by 20%  ',
            isVerification: true,
            round: 2,
          },
        }),
      },
      { apiKey: 'test-key-123456' },
      mockFetch
    );

    expect(res.status).toBe(200);
    expect(sentBody).toContain('Cut budget by 20%');
    expect(sentBody).toContain('10-35');
    expect(sentBody).toContain('mitigates');
    expect(sentBody).toContain('Verification / Post-Revision Round (Round 2)');
  });
});
