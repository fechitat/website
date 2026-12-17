import { publicHttps, uuidPattern } from './digital-client.ts';

export interface CoreClub {
  id: string;
  name: string;
  city: string | null;
  region: string | null;
  logoUrl?: string;
}

const defaultOrigin = 'https://fechitat-core-api-b7a507fd7c5e.herokuapp.com';
export function parseClubPage(payload: unknown): { data: CoreClub[]; next: string | null } {
  if (!payload || typeof payload !== 'object' || !('data' in payload) || !('next' in payload)
    || !Array.isArray(payload.data) || payload.data.length > 100) throw new Error('Página inválida de Core.');
  const ids = new Set<string>();
  const data = (payload.data as unknown[]).map((item): CoreClub => {
    if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string' || !uuidPattern.test(item.id)
      || !('name' in item) || typeof item.name !== 'string' || !item.name.trim()
      || !('city' in item) || (item.city !== null && typeof item.city !== 'string')
      || !('region' in item) || (item.region !== null && typeof item.region !== 'string') || ids.has(item.id)) {
      throw new Error('Club inválido o repetido en Core.');
    }
    ids.add(item.id);
    const logoUrl = 'logo_url' in item ? publicHttps(item.logo_url) : undefined;
    return { id: item.id, name: item.name, city: item.city, region: item.region, ...(logoUrl && { logoUrl }) };
  });
  if (payload.next !== null && (typeof payload.next !== 'string' || payload.next !== data.at(-1)?.id)) throw new Error('Cursor inválido de Core.');
  return { data, next: payload.next };
}

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');

/** Lee el directorio vigente sin cargar una copia local.
 * @param origin Origen de la API pública de Core.
 * @param transport Transporte HTTP sustituible en pruebas.
 * @returns Clubes ordenados por nombre.
 * @throws Error si Core no está disponible o devuelve una página inválida.
 */
export async function getCoreClubs(origin = defaultOrigin, transport: typeof fetch = fetch): Promise<CoreClub[]> {
  const url = new URL('/v1/clubs', origin);
  const signal = AbortSignal.timeout(8_000);
  const clubs = new Map<string, CoreClub>();
  let after: string | null = null;
  for (let page = 0; page < 50; page++) {
    if (after) url.searchParams.set('after', after);
    const response = await transport(url, { cache: 'no-store', redirect: 'error', signal });
    if (!response.ok) throw new Error('No se pudo consultar el directorio de Core.');
    const { data, next } = parseClubPage(await response.json());
    for (const club of data) {
      if (clubs.has(club.id)) throw new Error('Club repetido en Core.');
      clubs.set(club.id, club);
    }
    if (next === null) return [...clubs.values()].sort((a, b) => a.name.localeCompare(b.name, 'es-CL'));
    if (after !== null && next <= after) throw new Error('Cursor inválido de Core.');
    after = next;
  }
  throw new Error('El directorio de Core supera el límite de páginas.');
}

export function filterCoreClubs(clubs: CoreClub[], filters: { busqueda: string; ciudad: string; region: string }): CoreClub[] {
  const query = normalize(filters.busqueda);
  return clubs.filter((club) => (!filters.region || (club.region ?? 'Sin región') === filters.region)
    && (!filters.ciudad || club.city === filters.ciudad)
    && (!query || normalize([club.name, club.city, club.region].filter(Boolean).join(' ')).includes(query)));
}
