import { digital, digitalData } from './digital.ts';
import { slugPattern, uuidPattern } from './digital-client.ts';
import { ACTIVITY_TYPES, isCalendarDate, parseActivity, parsePage, type DigitalActivity } from './digital-contracts.ts';

export const usesDigitalActivities = (): boolean => digital.isEnabled('activities');

const CHILE_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' });
const DISPLAY_DATE = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', dateStyle: 'long' });
export const activityTypeLabel = (kind: string): string => ACTIVITY_TYPES[kind as keyof typeof ACTIVITY_TYPES] ?? 'Actividad';
export const activityStatusLabel = (state: DigitalActivity['state']): string => ({
  planned: 'Programada', cancelled: 'Cancelada', completed: 'Realizada', rescheduled: 'Reprogramada',
})[state];

export function chileToday(now = new Date()): string {
  const parts = CHILE_DATE.formatToParts(now);
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-');
}
export const activityDateLabel = (date: string): string => DISPLAY_DATE.format(new Date(`${date}T00:00:00Z`));

export interface ActivityFilters {
  kind?: string; from?: string; to?: string; direction?: 'asc' | 'desc'; after?: string;
}
export function activityFilters(params: URLSearchParams): ActivityFilters {
  const kind = params.get('kind');
  const from = params.get('from');
  const to = params.get('to');
  const after = params.get('after');
  return { kind: kind && Object.hasOwn(ACTIVITY_TYPES, kind) ? kind : undefined,
    from: isCalendarDate(from) ? from : undefined, to: isCalendarDate(to) ? to : undefined,
    direction: params.get('periodo') === 'pasadas' ? 'desc' : 'asc',
    after: after && uuidPattern.test(after) ? after : undefined };
}

/** Carga una página cronológica sin incluir actividades privadas ni inferir datos de ITF.
 * @param filters Filtros previamente validados.
 * @param limit Actividades por página (1–50).
 * @returns Página de actividades autorizadas y cursor para continuar.
 * @throws Error si la respuesta publicada no puede utilizarse.
 */
export async function getActivities(filters: ActivityFilters, limit = 18) {
  const query = new URLSearchParams({ limit: String(limit) });
  for (const [name, value] of Object.entries(filters)) if (value) query.set(name, value);
  return digitalData(await digital.request({ scope: 'activities', path: `/v1/public/activities?${query}`,
    parse: (payload) => parsePage(payload, parseActivity) }));
}

export async function getUpcomingActivities(): Promise<DigitalActivity[]> {
  const page = await getActivities({ from: chileToday(), direction: 'asc' }, 12);
  return page.data.filter((item) => item.state === 'planned' || item.state === 'rescheduled').slice(0, 3);
}

export async function getActivity(slug: string): Promise<DigitalActivity | null> {
  if (!slugPattern.test(slug)) return null;
  return digitalData(await digital.request({ scope: 'activities', path: `/v1/public/activities/${slug}`,
    parse: (payload) => {
      const item = parseActivity(payload);
      if (item.slug !== slug && item.id !== slug) throw new TypeError('Identificador de actividad no coincide.');
      return item;
    }, notFound: { data: null } }));
}

export async function getActivitySitemap(): Promise<{ slug: string; updatedAt: string }[]> {
  const entries = new Map<string, string>();
  let after: string | undefined;
  for (let page = 0; page < 100; page++) {
    const { data, next } = await getActivities({ after }, 50);
    for (const item of data) {
      if (entries.has(item.slug)) throw new TypeError('Actividad repetida en sitemap.');
      entries.set(item.slug, item.updatedAt);
    }
    if (!next) return Array.from(entries, ([slug, updatedAt]) => ({ slug, updatedAt }));
    after = next;
  }
  throw new TypeError('El inventario de actividades supera el límite del sitemap.');
}

function compactDate(date: string): string { return date.replaceAll('-', ''); }
export interface DigitalDocument {
  title: string;
  url: string;
  kind: string;
  issuer: string;
  version: string | null;
  validFrom: string | null;
  validUntil: string | null;
}

export async function getPublicDocuments(): Promise<DigitalDocument[]> {
  return digitalData(await digital.request({ scope: 'references', path: `/v1/public/references`, parse: (payload) => {
    const data = payload.data ?? payload;
    if (!Array.isArray(data)) return [];
    return data.map((item) => ({
      title: item.title,
      url: item.url,
      kind: item.kind,
      issuer: item.issuer,
      version: item.version ?? null,
      validFrom: item.valid_from ?? null,
      validUntil: item.valid_until ?? null,
    })).filter((d) => d.url);
  } }));
}

export function activityCalendarUrl(activity: DigitalActivity): string | undefined {
  if (activity.state === 'cancelled' || activity.state === 'completed' || activity.timing === 'date_only') return;
  let start = compactDate(activity.startDate);
  let end = compactDate(activity.endDate);
  if (activity.timing === 'timed') {
    if (!activity.startTime || !activity.endTime) return;
    start += `T${activity.startTime.replace(':', '')}00`;
    end += `T${activity.endTime.replace(':', '')}00`;
  } else {
    const exclusiveEnd = new Date(`${activity.endDate}T00:00:00Z`);
    exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
    end = compactDate(exclusiveEnd.toISOString().slice(0, 10));
  }
  const params = new URLSearchParams({ action: 'TEMPLATE', text: activity.title, dates: `${start}/${end}`, ctz: activity.timezone });
  if (activity.location) params.set('location', activity.location);
  return `https://calendar.google.com/calendar/render?${params}`;
}
