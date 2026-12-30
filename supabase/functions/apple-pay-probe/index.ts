const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-budsjette-probe-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const fields = ['amount', 'merchant', 'date'] as const;

function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });
  }

  const expectedToken = Deno.env.get('APPLE_PAY_PROBE_TOKEN');
  const suppliedToken = request.headers.get('x-budsjette-probe-token') ?? '';
  if (!expectedToken || !constantTimeEqual(suppliedToken, expectedToken)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
  }

  let rawBody: string;
  let payload: unknown;
  try {
    rawBody = await request.text();
  } catch {
    return Response.json({ error: 'Expected a JSON object' }, { status: 400, headers: corsHeaders });
  }
  if (new TextEncoder().encode(rawBody).byteLength > 8_192) {
    return Response.json({ error: 'Payload too large' }, { status: 413, headers: corsHeaders });
  }
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: 'Expected a JSON object' }, { status: 400, headers: corsHeaders });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return Response.json({ error: 'Expected a JSON object' }, { status: 400, headers: corsHeaders });
  }

  const source = payload as Record<string, unknown>;
  const received = Object.fromEntries(
    fields.map((field) => {
      const value = source[field];
      const valid = typeof value === 'string' || typeof value === 'number';
      return [field, valid ? { available: true, type: typeof value, value } : { available: false }];
    }),
  );

  // This probe intentionally has no database client and emits no transaction values to logs.
  return Response.json({ ok: true, stored: false, received }, { headers: corsHeaders });
});
