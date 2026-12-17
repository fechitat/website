import { CORE_API_ORIGIN, CORE_WEBSITE_SCOPES, CORE_WEBSITE_TOKEN } from 'astro:env/server';
import { createDigitalClient, type DigitalResult } from './digital-client.ts';

export const digital = createDigitalClient({ origin: CORE_API_ORIGIN, scopes: CORE_WEBSITE_SCOPES, token: CORE_WEBSITE_TOKEN });

/** Conserva los fallos operativos fuera de los datos renderizables.
 * @param result Resultado de una capacidad habilitada.
 * @returns Datos válidos, incluida una copia reciente en caso de caída.
 * @throws Error no sensible con el estado operativo si no hay datos utilizables.
 */
export function digitalData<T>(result: DigitalResult<T>): T {
  if (result.status === 'available' || ('stale' in result && result.stale)) return result.data;
  throw new Error(`Digital: ${result.status}`);
}
