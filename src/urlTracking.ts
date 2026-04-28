/**
 * Preserva query string (UTMs, fbclid, etc.) na SPA e serializa para a API.
 */

export function parseLocationSearch(search: string): Record<string, string> {
  const out: Record<string, string> = {};
  const q = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(q);
  params.forEach((value, key) => {
    if (value !== '') out[key] = value;
  });
  return out;
}

export function serializeQueryParams(params: Record<string, string>): string {
  const usp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v != null && v !== '') usp.set(k, v);
  });
  return usp.toString();
}

/** Preserva UTMs ao redirecionar após pagamento confirmado. */
export function appendQueryParamsToUrl(
  baseUrl: string,
  params: Record<string, string>
): string {
  try {
    const u = new URL(baseUrl);
    Object.entries(params).forEach(([k, v]) => {
      if (v) u.searchParams.set(k, v);
    });
    return u.href;
  } catch {
    return baseUrl;
  }
}
