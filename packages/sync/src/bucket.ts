/*
 * A bucket address as memd shows it: either `https://host/sync/<token>` alone, or
 * `https://host/sync` with a bearer token. Both work with synckosh's Client.
 */
export interface Bucket { url: string; token?: string; }

export function parseBucket(address: string, token?: string): Bucket {
  const u = new URL(address.trim());
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) throw new Error('the bucket address must start with https://');
  u.hash = '';
  const url = u.toString().replace(/\/+$/, '');
  return token?.trim() ? { url, token: token.trim() } : { url };
}

/** The address with its token hidden, for showing on screen and in logs. */
export function redact(b: Bucket): string {
  const u = new URL(b.url);
  const parts = u.pathname.split('/');
  if (parts.length > 2 && parts[parts.length - 2] === 'sync') parts[parts.length - 1] = '…';
  return `${u.host}${parts.join('/')}`;
}

/**
 * Browsers can't call a sync server on another origin unless it allows CORS. memd doesn't,
 * so the web app sends those calls through its own origin: /relay/<host>/<path>.
 */
export function relayFetch(origin: string, hosts: string[]): typeof fetch {
  return (input, init) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (hosts.includes(u.host) && u.origin !== origin) return fetch(`${origin}/relay/${u.host}${u.pathname}${u.search}`, init);
    return fetch(input, init);
  };
}
