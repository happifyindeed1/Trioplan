import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import handler, {
  MAX_BODY_BYTES,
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
});
