import type { IncomingMessage, ServerResponse } from 'node:http';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { handleAgentRequest, MAX_BODY_BYTES } from './server/agentHandler';

function readIncomingBody(
  req: IncomingMessage,
  maxBytes: number
): Promise<{ tooLarge: boolean; text: string }> {
  return new Promise((resolve, reject) => {
    const contentLengthHeader = req.headers['content-length'];
    if (typeof contentLengthHeader === 'string') {
      const parsedLength = Number(contentLengthHeader);
      if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
        req.resume();
        resolve({ tooLarge: true, text: '' });
        return;
      }
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        settled = true;
        req.destroy();
        resolve({ tooLarge: true, text: '' });
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve({
        tooLarge: false,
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

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function createTrioplanApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'trioplan-local-agent-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        if (pathname !== '/api/agent') {
          next();
          return;
        }

        const method = req.method ?? 'GET';
        if (method.toUpperCase() !== 'POST') {
          const result = await handleAgentRequest({
            method,
            rawBody: '',
          });
          sendJson(res, result.status, result.body);
          return;
        }

        try {
          const { tooLarge, text } = await readIncomingBody(req, MAX_BODY_BYTES);
          if (tooLarge) {
            sendJson(res, 413, {
              ok: false,
              error: `Request payload exceeds ${Math.round(MAX_BODY_BYTES / 1024)}KB limit.`,
            });
            return;
          }

          const result = await handleAgentRequest(
            { method, rawBody: text },
            {
              apiKey: env.GEMINI_API_KEY || process.env.GEMINI_API_KEY,
              model: env.GEMINI_MODEL || process.env.GEMINI_MODEL,
            }
          );

          if (result.status >= 500 && !result.body.ok) {
            console.error('[vite /api/agent] Server error:', result.body.error);
          }

          sendJson(res, result.status, result.body);
        } catch (err) {
          console.error(
            '[vite /api/agent] Unexpected middleware error:',
            err instanceof Error ? err.message : 'Unknown error'
          );
          sendJson(res, 500, {
            ok: false,
            error: 'Internal server error handling agent request.',
          });
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react(), tailwindcss(), createTrioplanApiPlugin(env)],
  };
});
