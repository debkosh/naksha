/*
 * Same-origin relay for sync servers that don't allow CORS (memd). Only allowlisted hosts and
 * only their /sync paths, so this can't be used as an open proxy. Bodies and the bearer token
 * pass through untouched; for an encrypted bucket they are sealed already.
 */
interface Env { SYNC_HOSTS?: string }
type Ctx = { request: Request; params: { path?: string | string[] }; env: Env };

const DEFAULT_HOSTS = ['memd.debkosh.com'];

export const onRequest = async ({ request, params, env }: Ctx): Promise<Response> => {
  const parts = Array.isArray(params.path) ? params.path : (params.path ?? '').split('/');
  const [host, ...rest] = parts;
  const allowed = env.SYNC_HOSTS ? env.SYNC_HOSTS.split(',').map((s) => s.trim()) : DEFAULT_HOSTS;
  if (!host || !allowed.includes(host)) return new Response('host not allowed', { status: 403 });
  if (rest[0] !== 'sync') return new Response('only /sync is relayed', { status: 403 });
  if (!['GET', 'POST'].includes(request.method)) return new Response('method not allowed', { status: 405 });
  const url = new URL(request.url);
  const target = `https://${host}/${rest.map(encodeURIComponent).join('/')}${url.search}`;
  const headers = new Headers();
  for (const h of ['authorization', 'content-type', 'accept']) { const v = request.headers.get(h); if (v) headers.set(h, v); }
  const resp = await fetch(target, { method: request.method, headers, body: request.method === 'POST' ? await request.arrayBuffer() : undefined, redirect: 'manual' });
  const out = new Headers({ 'content-type': resp.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' });
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: out });
};
