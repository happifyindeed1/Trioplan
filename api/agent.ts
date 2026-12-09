import { handleAgentRequest, MAX_BODY_BYTES } from '../server/agentHandler';

export const maxDuration = 30;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

async function readLimitedText(request: Request, maxBytes: number): Promise<{ tooLarge: boolean; text: string }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { tooLarge: true, text: '' };
    }
  }

  if (!request.body) {
    return { tooLarge: false, text: '' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { tooLarge: true, text: '' };
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    tooLarge: false,
    text: new TextDecoder('utf-8').decode(merged),
  };
}

async function handleRequest(request: Request): Promise<Response> {
  if (request.method.toUpperCase() !== 'POST') {
    const result = await handleAgentRequest({
      method: request.method,
      rawBody: '',
    });
    return Response.json(result.body, {
      status: result.status,
      headers: SECURITY_HEADERS,
    });
  }

  const { tooLarge, text } = await readLimitedText(request, MAX_BODY_BYTES);
  if (tooLarge) {
    return Response.json(
      { ok: false, error: 'Request payload exceeds 100KB limit.' },
      { status: 413, headers: SECURITY_HEADERS }
    );
  }

  const result = await handleAgentRequest({
    method: request.method,
    rawBody: text,
  });

  if (result.status >= 500 && !result.body.ok) {
    console.error('[api/agent] Server error:', result.body.error);
  }

  return Response.json(result.body, {
    status: result.status,
    headers: SECURITY_HEADERS,
  });
}

export async function POST(request: Request): Promise<Response> {
  return handleRequest(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleRequest(request);
}

export async function PUT(request: Request): Promise<Response> {
  return handleRequest(request);
}

export async function PATCH(request: Request): Promise<Response> {
  return handleRequest(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handleRequest(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return handleRequest(request);
}

export async function HEAD(request: Request): Promise<Response> {
  return handleRequest(request);
}
