import type { Project } from '@debkosh/naksha-core';

/*
 * Homes from a link. Shared homes are plain files served by this site from /shared/:
 *   naksha.debkosh.com/?home=<name>   → /shared/<name>.naksha.json
 *   naksha.debkosh.com/?home=<url>    → any naksha/1 file a browser may fetch
 * They open as shared plans: shown, never saved or synced; a reload fetches the file again.
 */

/** Where a ?home value points: a name in /shared, or an address. */
export function homeAddress(value: string): URL {
  return /^[\w-]+$/.test(value) ? new URL(`/shared/${value}.naksha.json`, location.origin) : new URL(value, location.href);
}

export async function fetchHome(url: URL): Promise<Project> {
  const r = await fetch(url, { cache: 'no-store' });
  // a missing file on this site comes back as the app's own page, not a 404
  const missing = r.status === 404 || (url.origin === location.origin && (r.headers.get('content-type') ?? '').includes('text/html'));
  if (missing) throw new Error(`There is no shared home at ${url.host}${url.pathname}.`);
  if (!r.ok) throw new Error(`Couldn't load ${url.href} (${r.status}).`);
  const home = (await r.json().catch(() => null)) as Project | null;
  if (home?.format !== 'naksha/1') throw new Error(`${url.href} is not a naksha home.`);
  return home;
}

/** A home named by the page's address (?home=…), with a short label for where it came from. */
export async function homeFromAddress(): Promise<{ home: Project; source: string } | null> {
  const v = new URLSearchParams(location.search).get('home');
  if (!v) return null;
  const url = homeAddress(v);
  const home = await fetchHome(url);
  return { home, source: url.origin === location.origin ? `${url.host}${url.pathname.replace(/\.naksha\.json$/, '')}` : url.host };
}

/** The sample home, from the one place it's served. */
export const fetchSample = () => fetchHome(new URL('/shared/sample.naksha.json', location.origin));
