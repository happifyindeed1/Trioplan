import { describe, expect, it, vi } from 'vitest';
import {
  buildAgentPrompts,
  extractJsonPayload,
  handleAgentRequest,
  MAX_BODY_BYTES,
  RETRY_BACKOFF_MS,
  validateRequestMethod,
} from '../../api/agent';
import type { EventInput } from '../types/planner';

const validInput: EventInput = {
  eventType: 'Annual Product Summit',
  date: '2026-09-22',
  budget: 25000,
  guests: 80,
  currency: 'USD',
  notes: 'Keynote stage plus breakout rooms',
};

describe('api/agent handleAgentRequest resilience and security', () => {
  it('rejects non-POST HTTP methods (GET, PUT, DELETE) with HTTP 405 JSON error', async () => {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const quickCheck = validateRequestMethod(method);
      expect(quickCheck?.status).toBe(405);

      const res = await handleAgentRequest(
        { method, rawBody: '' },
        { apiKey: 'test-api-key-1234' }
      );
      expect(res.status).toBe(405);
      expect(res.body).toEqual({
        ok: false,
        error: 'Method not allowed. Use POST.',
      });
    }
  });

  it('rejects malformed JSON, invalid action, non-object payload, and oversized inputs with 400/413', async () => {
    const invalidJson = await handleAgentRequest(
      { method: 'POST', rawBody: '{not valid json' },
      { apiKey: 'test-api-key-1234' }
    );
    expect(invalidJson.status).toBe(400);
    expect(invalidJson.body.ok).toBe(false);

    const invalidPayloadType = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({ action: 'workhorse', input: validInput, payload: ['bad'] }),
      },
      { apiKey: 'test-api-key-1234' }
    );
    expect(invalidPayloadType.status).toBe(400);

    const oversizedEventType = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({
          action: 'mastermind',
          input: { ...validInput, eventType: 'A'.repeat(121) },
        }),
      },
      { apiKey: 'test-api-key-1234' }
    );
    expect(oversizedEventType.status).toBe(400);

    const oversizedNotes = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({
          action: 'mastermind',
          input: { ...validInput, notes: 'N'.repeat(301) },
        }),
      },
      { apiKey: 'test-api-key-1234' }
    );
    expect(oversizedNotes.status).toBe(400);

    const oversizedBody = await handleAgentRequest(
      {
        method: 'POST',
        rawBody: JSON.stringify({
          action: 'mastermind',
          input: validInput,
          payload: { pad: 'z'.repeat(MAX_BODY_BYTES) },
        }),
      },
      { apiKey: 'test-api-key-1234' }
    );
    expect(oversizedBody.status).toBe(413);
  });

  it('falls back to secondary/tertiary Gemini models on 503 and 429', async () => {
    const calledModels: string[] = [];
    const sleepSpy = vi.fn(async () => undefined);
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      calledModels.push(String(url));
      if (calledModels.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'Overloaded' } }), { status: 503 });
      }
      if (calledModels.length === 2) {
        return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), { status: 429 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"eventSummary":"Recovered","strategyNotes":"OK","budgetGuidelines":[],"tasks":[]}' }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const res = await handleAgentRequest(
      { method: 'POST', rawBody: JSON.stringify({ action: 'mastermind', input: validInput }) },
      { apiKey: 'test-api-key-1234', model: 'gemini-3.8-flash' },
      mockFetch,
      { sleep: sleepSpy }
    );

    expect(res.status).toBe(200);
    expect(sleepSpy).toHaveBeenCalledTimes(2);
    expect(sleepSpy).toHaveBeenCalledWith(RETRY_BACKOFF_MS);
    expect(calledModels).toHaveLength(3);
  });

  it('handles AbortError timeouts and malformed/non-JSON model output with structured errors', async () => {
    const abortFetch = vi.fn(async () => {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      throw err;
    });
    const timeoutRes = await handleAgentRequest(
      { method: 'POST', rawBody: JSON.stringify({ action: 'mastermind', input: validInput }) },
      { apiKey: 'test-api-key-1234' },
      abortFetch,
      { sleep: vi.fn(async () => undefined) }
    );
    expect(timeoutRes.status).toBe(504);
    expect(timeoutRes.body).toEqual({
      ok: false,
      error: 'AI service request timed out. Please retry shortly.',
    });

    expect(extractJsonPayload('not-json-at-all')).toEqual({
      ok: false,
      error: 'AI service returned malformed JSON output.',
    });

    const malformedModelFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Sorry, I cannot comply {broken json' }] } }],
        }),
        { status: 200 }
      )
    );
    const badModelRes = await handleAgentRequest(
      { method: 'POST', rawBody: JSON.stringify({ action: 'mastermind', input: validInput }) },
      { apiKey: 'test-api-key-1234' },
      malformedModelFetch
    );
    expect(badModelRes.status).toBe(502);
    expect(badModelRes.body).toEqual({
      ok: false,
      error: 'AI service returned malformed JSON output.',
    });
  });

  it('wraps user brief in XML delimiters and sanitizes stack traces and env var names from errors', async () => {
    const prompts = buildAgentPrompts('revise', validInput, {
      previousPlan: { schedule: [], budgetSplit: [], checklist: [], summary: 's' },
      deterministicIssues: [],
      chaosScenario: 'Power outage in Hall A',
    });
    expect(prompts.userPrompt).toContain('<user_brief>');
    expect(prompts.userPrompt).toContain('</user_brief>');
    expect(prompts.userPrompt).toContain('<chaos_scenario>\nPower outage in Hall A\n</chaos_scenario>');

    const secret = 'AIzaTestSecret9876';
    const leakyFetch = vi.fn(async () => {
      throw new Error(
        `Failure with GEMINI_API_KEY=${secret} via process.env\n    at internalFn (/var/task/api/agent.ts:10:5)`
      );
    });
    const res = await handleAgentRequest(
      { method: 'POST', rawBody: JSON.stringify({ action: 'mastermind', input: validInput }) },
      { apiKey: secret },
      leakyFetch
    );

    expect(res.status).toBe(502);
    expect(res.body.ok).toBe(false);
    if (!res.body.ok) {
      expect(res.body.error).not.toContain(secret);
      expect(res.body.error).not.toContain('GEMINI_API_KEY');
      expect(res.body.error).not.toContain('process.env');
      expect(res.body.error).not.toContain('/var/task/api/agent.ts');
    }
  });
});
