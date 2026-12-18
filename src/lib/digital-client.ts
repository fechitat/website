export type DigitalScope = 'editorial' | 'activities' | 'institutional' | 'clubs' | 'references';
export type DigitalFailure = 'disabled' | 'unavailable' | 'invalid-credentials' | 'contract-error';
export type DigitalResult<T> = { status: 'available'; data: T } | { status: 'unavailable'; data: T; stale: true }
  | { status: DigitalFailure; data?: undefined };

type Parser<T> = (value: unknown) => T;
interface RequestOptions<T> {
  scope: DigitalScope;
  path: `/v1/${string}`;
  parse: Parser<T>;
  notFound?: { data: T };
}
interface CacheEntry { data: unknown; checkedAt: number; retryAfter: number }
interface ClientOptions { origin?: string; token?: string; scopes?: string; fetcher?: typeof fetch; now?: () => number }
export const DIGITAL_FRESH_MS = 60_000;
export const DIGITAL_STALE_MS = 10 * 60_000;
const CACHE_LIMIT = 256;
const RETRY_MS = 15_000;

export const slugPattern = /^[a-z0-9][a-z0-9-]{0,119}$/;
export const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** Valida una URL pública HTTPS sin credenciales; no descarga el destino.
 * @param value Valor del contrato público.
 * @returns URL segura para mostrar o undefined.
 */
export function publicHttps(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value) || /[\s\\\p{Cc}]/u.test(value) || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password && /\.[a-z]{2,63}$/i.test(url.hostname)
      && !/\.(?:local|localhost|internal|lan)$/i.test(url.hostname)) return url.href;
  } catch { /* No es una URL válida. */ }
}

/** Crea un consumidor exclusivamente de servidor, con revalidación y caducidad acotada.
 * @param options Origen, credencial privada, capacidades y dependencias de prueba.
 * @returns Consumidor y comprobación de capacidades habilitadas.
 */
export function createDigitalClient({ origin, token, scopes, fetcher = fetch, now = Date.now }: ClientOptions) {
  const enabled = new Set(scopes?.split(',').map((s) => s.trim()).filter(Boolean));
  const cache = new Map<string, CacheEntry>();
  const pending = new Map<string, Promise<DigitalResult<unknown>>>();
  let base: URL | undefined;
  if (origin) {
    try {
      const url = new URL(origin);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (!url.username && !url.password && !url.search && !url.hash && url.pathname === '/'
        && (url.protocol === 'https:' || (local && url.protocol === 'http:'))) base = url;
    } catch { /* La configuración inválida nunca llega al transporte. */ }
  }

  async function request<T>({ scope, path, parse, notFound }: RequestOptions<T>): Promise<DigitalResult<T>> {
    if (!enabled.has(scope)) return { status: 'disabled' };
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return { status: 'invalid-credentials' };
    if (!base || !/^\/v1\/[a-z]/.test(path)) return { status: 'contract-error' };
    const url = new URL(path, base);
    if (url.origin !== base.origin || !url.pathname.startsWith('/v1/')) return { status: 'contract-error' };
    const key = `${scope}:${url.pathname}${url.search}`;
    const time = now();
    for (const [k, item] of cache) if (time - item.checkedAt >= DIGITAL_STALE_MS) cache.delete(k);
    const cached = cache.get(key);
    const readCache = (): T => cached?.data as T; // Los datos se guardan solo tras validar este contrato.
    if (cached && time - cached.checkedAt < DIGITAL_FRESH_MS) return { status: 'available', data: readCache() };
    if (cached && time < cached.retryAfter) return { status: 'unavailable', data: readCache(), stale: true };
    const inFlight = pending.get(key);
    if (inFlight) return inFlight as Promise<DigitalResult<T>>;

    function failure(status: DigitalFailure): DigitalResult<T> {
      if (status !== 'unavailable') {
        // Una revocación afecta todas las consultas de la capacidad, no solo esta URL.
        if (status === 'invalid-credentials') for (const k of cache.keys()) {
          if (k.startsWith(`${scope}:`)) cache.delete(k);
        }
        else cache.delete(key);
      }
      if (status === 'unavailable' && cached && cache.get(key) === cached && now() - cached.checkedAt < DIGITAL_STALE_MS) {
        cached.retryAfter = now() + RETRY_MS;
        return { status, data: readCache(), stale: true };
      }
      return { status };
    }

    const load = async (): Promise<DigitalResult<T>> => {
      let response: Response;
      try {
        response = await fetcher(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(3500) });
      } catch { return failure('unavailable'); }
      if (response.status === 401 || response.status === 403) return failure('invalid-credentials');
      if (response.status >= 500 || response.status === 429) return failure('unavailable');
      let data: T;
      if (response.status === 404) {
        if (notFound) {
          cache.delete(key);
          return { status: 'available', data: notFound.data };
        }
        return failure('contract-error');
      }
      if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return failure('contract-error');
      try { data = parse(await response.json()); }
      catch { return failure('contract-error'); }
      cache.delete(key);
      cache.set(key, { data, checkedAt: now(), retryAfter: 0 });
      if (cache.size > CACHE_LIMIT) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      return { status: 'available', data };
    };
    const promise = load().finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  }

  return { request, isEnabled: (scope: DigitalScope): boolean => enabled.has(scope) };
}
