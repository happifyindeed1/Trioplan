import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import handler, {
  GEMINI_ATTEMPT_TIMEOUT_MS,
  GEMINI_MAX_OUTPUT_TOKENS,
  GEMINI_TOTAL_TIMEOUT_MS,
  handleAgentRequest,
  MAX_BODY_BYTES,
  maxDuration,
  RETRY_BACKOFF_MS,
  type VercelNodeRequest,
  type VercelNodeResponse,
} from '../../api/agent';

interface MockResponseState {
  statusCode: number;
  headers: Record<string, string>;
  bodyText: string;
  writableEnded: boolean;
}

function createMockResponse(): { res: VercelNodeResponse; state: MockResponseState } {
  const state: MockResponseState = {
    statusCode: 200,
    headers: {},
    bodyText: '',
    writableEnded: false,
  };

  const res = {
    get statusCode() {
      return state.statusCode;
    },
    set statusCode(code: number) {
      state.statusCode = code;
    },
    get writableEnded() {
      return state.writableEnded;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      state.headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return this;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        state.bodyText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      }
      state.writableEnded = true;
      return this;
    },
  } as unknown as VercelNodeResponse;

  return { res, state };
}

describe('api/agent default Vercel handler', () => {
  it('compiles with zero runtime imports or require calls', () => {
    const source = readFileSync(resolve(process.cwd(), 'api/agent.ts'), 'utf8');
    const result = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        isolatedModules: true,
      },
    });

    const js = result.outputText;
    expect(js).not.toMatch(/^\s*import\s+/m);
    expect(js).not.toMatch(/^\s*export\s+\{[^}]*\}\s+from\s+/m);
    expect(js).not.toMatch(/\brequire\s*\(/);
  });

  it('returns 405 JSON with security headers for non-POST requests', async () => {
    const req = {
      method: 'GET',
      headers: {},
    } as unknown as VercelNodeRequest;
    const { res, state } = createMockResponse();

    await handler(req, res);

    expect(state.statusCode).toBe(405);
    expect(state.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(state.headers['x-content-type-options']).toBe('nosniff');
    expect(state.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(state.bodyText)).toEqual({
      ok: false,
      error: 'Method not allowed. Use POST.',
    });
  });

  it('handles pre-parsed Vercel req.body objects', async () => {
    const req = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: {
        action: 'unknown',
        input: {
          eventType: 'Design Workshop',
          date: '2026-07-15',
          budget: 15000,
          guests: 30,
          currency: 'USD',
        },
      },
    } as unknown as VercelNodeRequest;
    const { res, state } = createMockResponse();

    await handler(req, res);

    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.bodyText)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Invalid action'),
    });
  });

  it('returns 400 JSON when Vercel req.body getter throws on invalid JSON', async () => {
    const req = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    } as Record<string, unknown>;
    Object.defineProperty(req, 'body', {
      get() {
        throw new Error('Invalid JSON');
      },
    });
    const { res, state } = createMockResponse();

    await handler(req as unknown as VercelNodeRequest, res);

    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.bodyText)).toEqual({
      ok: false,
      error: 'Invalid JSON request body.',
    });
  });

  it('returns 413 JSON when Content-Length exceeds 100KB', async () => {
    const resume = vi.fn();
    const req = {
      method: 'POST',
      headers: { 'content-length': String(MAX_BODY_BYTES + 1) },
      resume,
    } as unknown as VercelNodeRequest;
    const { res, state } = createMockResponse();

    await handler(req, res);

    expect(resume).toHaveBeenCalledTimes(1);
    expect(state.statusCode).toBe(413);
    expect(JSON.parse(state.bodyText)).toEqual({
      ok: false,
      error: 'Request payload exceeds 100KB limit.',
    });
  });

  it('reads streamed IncomingMessage bodies when req.body is not pre-parsed', async () => {
    const emitter = new EventEmitter() as EventEmitter & {
      method: string;
      headers: Record<string, string>;
      readableEnded: boolean;
    };
    emitter.method = 'POST';
    emitter.headers = {};
    emitter.readableEnded = false;

    const { res, state } = createMockResponse();
    const promise = handler(emitter as unknown as VercelNodeRequest, res);

    emitter.emit('data', Buffer.from('{"action":"invalid"}', 'utf8'));
    emitter.emit('end');
    await promise;

    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.bodyText)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Invalid action'),
    });
  });

  it('returns 500 JSON via top-level try/catch when reading the request stream errors', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const emitter = new EventEmitter() as EventEmitter & {
        method: string;
        headers: Record<string, string>;
        readableEnded: boolean;
      };
      emitter.method = 'POST';
      emitter.headers = {};
      emitter.readableEnded = false;

      const { res, state } = createMockResponse();
      const promise = handler(emitter as unknown as VercelNodeRequest, res);

      emitter.emit('error', new Error('Socket reset'));
      await promise;

      expect(state.statusCode).toBe(500);
      expect(JSON.parse(state.bodyText)).toEqual({
        ok: false,
        error: 'Internal server error handling agent request.',
      });
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('configures 60s maxDuration, 25s attempt timeout, 55s total timeout, and 4096 maxOutputTokens', () => {
    expect(maxDuration).toBe(60);
    expect(GEMINI_ATTEMPT_TIMEOUT_MS).toBe(25_000);
    expect(GEMINI_TOTAL_TIMEOUT_MS).toBe(55_000);
    expect(GEMINI_MAX_OUTPUT_TOKENS).toBe(4096);
  });

  it('sends maxOutputTokens: 4096 and concise revision guidance to Gemini', async () => {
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
                    text: '{"plan":{"schedule":[],"budgetSplit":[],"checklist":[],"summary":"ok"},"changesMade":["Tightened budget"]}',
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
        rawBody: JSON.stringify({
          action: 'revise',
          input: {
            eventType: 'Design Workshop',
            date: '2026-07-15',
            budget: 15000,
            guests: 30,
            currency: 'USD',
          },
          payload: {
            previousPlan: { schedule: [], budgetSplit: [], checklist: [], summary: 's' },
            deterministicIssues: [],
          },
        }),
      },
      { apiKey: 'test-key-123456' },
      mockFetch
    );

    expect(res.status).toBe(200);
    const parsedRequest = JSON.parse(sentBody) as {
      generationConfig?: { maxOutputTokens?: number };
      systemInstruction?: { parts?: Array<{ text?: string }> };
      contents?: Array<{ parts?: Array<{ text?: string }> }>;
    };
    expect(parsedRequest.generationConfig?.maxOutputTokens).toBe(4096);
    expect(parsedRequest.systemInstruction?.parts?.[0]?.text).toContain('concise (1 short sentence each)');
    expect(parsedRequest.contents?.[0]?.parts?.[0]?.text).toContain('concise (1 short sentence each)');
  });

  it('falls back to the next model on AbortError timeout and returns 504 only if all models time out', async () => {
    const calledUrls: string[] = [];
    const sleepSpy = vi.fn(async () => undefined);

    const fallbackFetch = vi.fn(async (url: string | URL | Request) => {
      calledUrls.push(String(url));
      if (calledUrls.length === 1) {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '{"eventSummary":"Recovered","strategyNotes":"Fast","budgetGuidelines":[],"tasks":[]}',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const validBody = JSON.stringify({
      action: 'mastermind',
      input: {
        eventType: 'Design Workshop',
        date: '2026-07-15',
        budget: 15000,
        guests: 30,
        currency: 'USD',
      },
    });

    const okRes = await handleAgentRequest(
      { method: 'POST', rawBody: validBody },
      { apiKey: 'test-key-123456', model: 'gemini-3.8-flash' },
      fallbackFetch,
      { sleep: sleepSpy }
    );

    expect(okRes.status).toBe(200);
    expect(sleepSpy).toHaveBeenCalledTimes(1);
    expect(sleepSpy).toHaveBeenCalledWith(RETRY_BACKOFF_MS);
    expect(calledUrls).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
    ]);

    const allTimeoutFetch = vi.fn(async () => {
      const abortErr = new Error('Timed out');
      abortErr.name = 'AbortError';
      throw abortErr;
    });

    const timeoutRes = await handleAgentRequest(
      { method: 'POST', rawBody: validBody },
      { apiKey: 'test-key-123456', model: 'gemini-3.8-flash' },
      allTimeoutFetch,
      { sleep: vi.fn(async () => undefined) }
    );

    expect(timeoutRes.status).toBe(504);
    expect(allTimeoutFetch).toHaveBeenCalledTimes(3);
  });
});
