import { describe, expect, it, vi } from 'vitest';
import { handleAgentRequest, MAX_BODY_BYTES, stripCodeFences } from '../../server/agentHandler';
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
});
