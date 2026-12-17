import { publicHttps, slugPattern, uuidPattern } from './digital-client.ts';

export const POST_TYPES = { news: 'Noticias', blog: 'Blog', communique: 'Comunicados', article: 'Artículos' } as const;
export type PostType = keyof typeof POST_TYPES;
export const ACTIVITY_TYPES = {
  championship: 'Campeonato', seminar: 'Seminario', course: 'Curso', training: 'Capacitación',
  meeting: 'Reunión', exam: 'Examen', institutional: 'Actividad institucional',
} as const;

function invalid(): never { throw new TypeError('Respuesta pública de Digital inválida.'); }
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : invalid();
}
function text(value: unknown): string { return typeof value === 'string' && value.trim() ? value : invalid(); }
function optional(value: unknown): string | undefined { return typeof value === 'string' && value.trim() ? value : undefined; }
function slug(value: unknown): string { return typeof value === 'string' && slugPattern.test(value) ? value : invalid(); }
function id(value: unknown): string { return typeof value === 'string' && uuidPattern.test(value) ? value : invalid(); }
function list<T>(value: unknown, parser: (item: unknown) => T, max = 500): T[] {
  return Array.isArray(value) && value.length <= max ? value.map(parser) : invalid();
}
function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
}
function timestamp(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? value : invalid();
}
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value;
}
function date(value: unknown): string { return isCalendarDate(value) ? value : invalid(); }
function time(value: unknown): string | undefined {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : undefined;
}

export interface DigitalCategory { slug: string; name: string }
function category(value: unknown): DigitalCategory {
  const row = object(value);
  return { slug: slug(row.slug), name: text(row.name) };
}
export const parseCategories = (value: unknown): DigitalCategory[] => list(value, category);

export interface DigitalPost {
  id: string; slug: string; title: string; publishedAt: string; updatedAt: string; type: PostType;
  featured: boolean; excerpt?: string; content: unknown; category?: DigitalCategory; author?: string;
  image?: string; alt?: string; seoTitle?: string; seoDescription?: string; keywords?: string[];
}
export function parsePost(value: unknown): DigitalPost {
  const row = object(value);
  const type = text(row.type);
  if (!Object.hasOwn(POST_TYPES, type) || typeof row.featured !== 'boolean') return invalid();
  const seo = row.seo == null ? {} : object(row.seo);
  return {
    id: id(row.id), slug: slug(row.slug), title: text(row.title), type: type as PostType,
    publishedAt: timestamp(row.published_at), updatedAt: timestamp(row.updated_at), featured: row.featured,
    excerpt: optional(row.excerpt), content: row.content,
    category: row.category == null ? undefined : category(row.category),
    author: row.author == null ? undefined : optional(object(row.author).name),
    image: publicHttps(row.cover_image), alt: optional(row.cover_alt),
    seoTitle: optional(seo.title), seoDescription: optional(seo.description),
    keywords: Array.isArray(seo.keywords) ? seo.keywords.slice(0, 30).filter((k): k is string => typeof k === 'string') : undefined,
  };
}

export interface DigitalActivity {
  id: string; slug: string; title: string; kind: string; state: 'planned' | 'cancelled' | 'completed' | 'rescheduled';
  startDate: string; endDate: string; startTime?: string; endTime?: string; timezone: string; updatedAt: string;
  timing: 'date_only' | 'all_day' | 'timed'; description?: string; location?: string; venue?: string; address?: string;
  city?: string; country?: string; organizer?: string; image?: string; registration?: string; official?: string;
  itfUrl?: string; itfReference?: string; documents: { title: string; url: string; version?: string }[];
}
export function parseActivity(value: unknown): DigitalActivity {
  const row = object(value);
  const activityId = id(row.id);
  const state = row.state;
  const timing = row.time_mode;
  if (state !== 'planned' && state !== 'cancelled' && state !== 'completed' && state !== 'rescheduled') return invalid();
  if (timing !== 'date_only' && timing !== 'all_day' && timing !== 'timed') return invalid();
  const startDate = date(row.start_date);
  const endDate = date(row.end_date);
  const startTime = time(row.start_time);
  const timezone = text(row.timezone);
  if (endDate < startDate || (timing === 'timed' && !startTime)) return invalid();
  // La zona del calendario se usa al generar enlaces, nunca la del servidor.
  new Intl.DateTimeFormat('es-CL', { timeZone: timezone });
  return {
    id: activityId, slug: row.slug == null ? activityId : slug(row.slug), title: text(row.title), kind: text(row.kind),
    state, timing, startDate, endDate, startTime, endTime: time(row.end_time), timezone,
    updatedAt: timestamp(row.updated_at), description: optional(row.description), location: optional(row.location),
    venue: optional(row.venue), address: optional(row.address), city: optional(row.city), country: optional(row.country),
    organizer: optional(row.organizer), image: publicHttps(row.image_url), registration: publicHttps(row.registration_url),
    official: publicHttps(row.official_url), itfUrl: publicHttps(row.itf_events_url), itfReference: optional(row.itf_reference),
    documents: list(row.documents ?? [], (item) => {
      const doc = object(item);
      const url = publicHttps(doc.url);
      const version = optional(doc.version);
      return url ? { title: text(doc.title), url, ...(version && { version }) } : null;
    }).filter((doc) => doc !== null),
  };
}

export interface PublicInstitutionalMember {
  name: string; role: string; order: number; photo?: string; bio?: string; rank?: string; email?: string;
}
export interface PublicInstitutionalGroup {
  slug: string; name: string; type: string; description?: string; order: number; members: PublicInstitutionalMember[];
}
export function parseGroups(value: unknown): PublicInstitutionalGroup[] {
  return list(value, (item) => {
    const row = object(item);
    return { slug: slug(row.slug), name: text(row.name), type: text(row.type), description: optional(row.description),
      order: count(row.display_order), members: list(row.members, (item) => {
        const member = object(item);
        const email = optional(member.email);
        return { name: text(member.name), role: text(member.role), order: count(member.display_order),
          photo: publicHttps(member.photo_url), bio: optional(member.bio), rank: optional(member.rank),
          email: email && /^[\w.%+-]+@[\w.-]+\.[a-z]{2,63}$/i.test(email) ? email : undefined };
      }).sort((a, b) => a.order - b.order) };
  }).sort((a, b) => a.order - b.order);
}

export interface CursorPage<T> { data: T[]; next: string | null; total?: number }
export function parsePage<T extends { id: string }>(value: unknown, parser: (item: unknown) => T): CursorPage<T> {
  const row = object(value);
  const data = list(row.data, parser, 50);
  const next = row.next === null ? null : id(row.next);
  if ((next && next !== data.at(-1)?.id) || new Set(data.map((item) => item.id)).size !== data.length) return invalid();
  return { data, next, total: row.total === undefined ? undefined : count(row.total) };
}
