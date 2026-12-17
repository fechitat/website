import { CORE_API_ORIGIN } from 'astro:env/server';
import { getCoreClubs, parseClubPage, type CoreClub } from './core-clubs.ts';
import { digital, digitalData } from './digital.ts';

/** Consulta el directorio existente con la credencial de Website si se autorizó la capacidad.
 * @returns Clubes públicos ordenados por nombre.
 * @throws Error si no hay una respuesta pública utilizable.
 */
export async function getClubDirectory(): Promise<CoreClub[]> {
  if (!digital.isEnabled('clubs')) return getCoreClubs(CORE_API_ORIGIN);
  const clubs: CoreClub[] = [];
  let after: string | null = null;
  for (let page = 0; page < 50; page++) {
    const path = after ? `/v1/clubs?after=${after}` as const : '/v1/clubs';
    const result = digitalData(await digital.request({ scope: 'clubs', path, parse: parseClubPage }));
    clubs.push(...result.data);
    if (result.next === null) return clubs.sort((a, b) => a.name.localeCompare(b.name, 'es-CL'));
    if (after !== null && result.next <= after) throw new TypeError('Cursor de clubes inválido.');
    after = result.next;
  }
  throw new TypeError('El directorio supera el límite de páginas.');
}
