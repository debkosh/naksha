/*
 * Shared plans. The browser encrypts a home before uploading (the key stays in the link's
 * #fragment, which never reaches us), so this stores only opaque bytes:
 *   POST /api/share            body = bytes  → { id, token }   (token lets the sharer update it)
 *   PUT  /api/share/<id>       body = bytes, header X-Share-Token  → { id }
 *   GET  /api/share/<id>       → bytes
 * Needs a KV namespace bound as SHARES on the Pages project.
 */
interface KV {
  get(key: string, type: 'arrayBuffer'): Promise<ArrayBuffer | null>;
  getWithMetadata<M>(key: string, type: 'arrayBuffer'): Promise<{ value: ArrayBuffer | null; metadata: M | null }>;
  put(key: string, value: ArrayBuffer, opts?: { metadata?: unknown; expirationTtl?: number }): Promise<void>;
}
interface Env { SHARES?: KV }
type Ctx = { request: Request; params: { id?: string | string[] }; env: Env };

const MAX = 2 * 1024 * 1024; // 2 MB of encrypted home is plenty (the sample is ~40 KB)
const TTL = 60 * 60 * 24 * 400; // a link lives 400 days after its last update
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const rand = (n: number) => { const a = crypto.getRandomValues(new Uint8Array(n)); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
async function sha(s: string) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return btoa(String.fromCharCode(...new Uint8Array(d))); }

export const onRequest = async ({ request, params, env }: Ctx): Promise<Response> => {
  if (!env.SHARES) return json({ error: 'sharing is not set up on this site yet' }, 503);
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  if (id && !/^[A-Za-z0-9_-]{8,32}$/.test(id)) return json({ error: 'bad id' }, 400);

  if (request.method === 'GET' && id) {
    const v = await env.SHARES.get(`s:${id}`, 'arrayBuffer');
    if (!v) return json({ error: 'not found' }, 404);
    return new Response(v, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' } });
  }
  if (request.method !== 'POST' && request.method !== 'PUT') return json({ error: 'method not allowed' }, 405);
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength > MAX) return json({ error: 'empty or too large' }, 413);

  if (request.method === 'POST' && !id) {
    const newId = rand(9), token = rand(24);
    await env.SHARES.put(`s:${newId}`, body, { metadata: { t: await sha(token) }, expirationTtl: TTL });
    return json({ id: newId, token }, 201);
  }
  if (request.method === 'PUT' && id) {
    const cur = await env.SHARES.getWithMetadata<{ t: string }>(`s:${id}`, 'arrayBuffer');
    const token = request.headers.get('x-share-token') ?? '';
    if (!cur.value || !cur.metadata || cur.metadata.t !== (await sha(token))) return json({ error: 'not yours to update' }, 403);
    await env.SHARES.put(`s:${id}`, body, { metadata: cur.metadata, expirationTtl: TTL });
    return json({ id });
  }
  return json({ error: 'bad request' }, 400);
};
