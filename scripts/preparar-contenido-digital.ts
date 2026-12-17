import { writeFile } from 'node:fs/promises';
import { sanity } from '../src/lib/sanity.ts';
import { publicHttps } from '../src/lib/digital-client.ts';

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('El origen devolvió un formato inválido.');
  return Object.fromEntries(Object.entries(input));
}

function text(input: unknown): string | null {
  return typeof input === 'string' && input.trim() ? input.trim() : null;
}

function requiredText(input: unknown): string {
  const value = text(input);
  if (!value) throw new Error('Falta un campo obligatorio en Sanity.');
  return value;
}

function date(input: unknown): string {
  const given = requiredText(input);
  if (!/^\d{4}-\d\d-\d\d(T.*Z)?$/.test(given)) throw new Error(`Fecha no normalizada: ${given}`);
  return new Date(given).toISOString();
}

function slug(input: unknown): string {
  const result = requiredText(input).replace(/-+$/, '');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(result) || result.length > 120) throw new Error(`Slug inválido: ${result}`);
  return result;
}

function cdnImage(input: unknown): string | null {
  if (input == null) return null;
  const url = publicHttps(input);
  if (!url || !url.startsWith('https://cdn.sanity.io/images/')) throw new Error('La imagen no tiene una URL pública del CDN de Sanity.');
  return url;
}

/** Convierte el subconjunto de texto enriquecido publicado. Falla si perdería formato o contenido.
 * @param blocks Bloques Portable Text recuperados de las publicaciones.
 * @returns Documento Tiptap listo para validar en Digital.
 * @throws Si hay bloques, marcas o estilos no compatibles.
 */
export function convertPublishedBlocks(blocks: unknown): { type: 'doc'; content: object[] } {
  if (!Array.isArray(blocks) || blocks.length === 0) throw new Error('La publicación no tiene un cuerpo reconocible.');
  const content = blocks.map((input) => {
    const block = record(input);
    if (block._type !== 'block' || block.listItem || !Array.isArray(block.children)) throw new Error('Bloque publicado no compatible.');
    const children = block.children.flatMap((input: unknown) => {
      const child = record(input);
      if (child._type !== 'span' || !Array.isArray(child.marks ?? []) || (Array.isArray(child.marks) && child.marks.length > 0) || typeof child.text !== 'string') {
        throw new Error('Texto con marcas no transferibles automáticamente.');
      }
      return child.text ? [{ type: 'text', text: child.text }] : [];
    });
    if (block.style == null || block.style === 'normal') return { type: 'paragraph', content: children };
    if (block.style === 'h2' || block.style === 'h3' || block.style === 'h4') {
      return { type: 'heading', attrs: { level: Number(block.style.slice(1)) }, content: children };
    }
    throw new Error('Estilo publicado no compatible.');
  });
  return { type: 'doc', content };
}

function post(input: unknown) {
  const row = record(input);
  const category = Array.isArray(row.categories) ? text(row.categories[0]) : null;
  return { title: requiredText(row.title), slug: slug(row.slug), excerpt: text(row.excerpt),
    content: convertPublishedBlocks(row.content), cover_image: cdnImage(row.cover), cover_alt: text(row.coverAlt),
    category, type: category === 'Noticias' ? 'news' : 'blog', author_name: text(row.author),
    published_at: date(row.publishedAt), featured: row.featured === true,
    seo_keywords: Array.isArray(row.keywords) ? row.keywords.flatMap((key) => text(key) ?? []) : [] };
}

function activity(input: unknown) {
  const row = record(input);
  const status = { proximo: 'planned', en_curso: 'planned', finalizado: 'completed', cancelado: 'cancelled', reprogramado: 'rescheduled' };
  const state = typeof row.status === 'string' && Object.hasOwn(status, row.status) ? status[row.status as keyof typeof status] : null;
  if (!state || !['championship', 'course', 'seminar', 'exam', 'meeting'].includes(String(row.type))) {
    throw new Error('Estado o tipo de evento fuera del contrato.');
  }
  const starts = date(row.startDate);
  const ends = row.endDate == null ? null : date(row.endDate);
  const hasTime = requiredText(row.startDate).includes('T');
  const originalSlug = requiredText(row.slug);
  const gallery = Array.isArray(row.gallery) ? row.gallery.map((img) => {
    const media = record(img);
    const url = cdnImage(media.url);
    if (!url) throw new Error('Fotografía publicada sin URL.');
    return { url, alt: text(media.alt) };
  }) : [];
  return { originalSlug, state, gallery, createdAt: date(row.createdAt), data: {
    title: requiredText(row.title), slug: slug(originalSlug), description: text(row.description)?.replace(/\p{Cc}+/gu, ' ') ?? null,
    kind: row.type, city: text(row.city), venue: text(row.venue), address: text(row.address), image_url: cdnImage(row.cover),
    start_date: starts.slice(0, 10), end_date: (ends ?? starts).slice(0, 10), start_time: hasTime ? starts.slice(11, 16) : null,
    end_time: hasTime && ends && requiredText(row.endDate).includes('T') ? ends.slice(11, 16) : null,
    time_mode: hasTime ? 'timed' : 'date_only', timezone: 'UTC',
  } };
}

if (import.meta.filename === process.argv[1] || import.meta.main) {
  const output = process.argv[2];
  if (!output) throw new Error('Indica la ruta de salida del inventario, fuera del repositorio.');
  const source = await sanity.withConfig({ useCdn: false, perspective: 'published' }).fetch<{ posts: unknown[]; activities: unknown[] }>(`{
    "posts": *[_type == "post" && defined(slug.current) && !(_id in path("drafts.**"))]{
      title,"slug":slug.current,excerpt,content,"cover":coverImage.asset->url,"coverAlt":coverImage.alt,
      categories,"author":author->name,publishedAt,featured,"keywords":palabrasClave
    },
    "activities": *[_type == "event" && defined(slug.current) && !(_id in path("drafts.**"))]{
      title,"slug":slug.current,description,type,status,city,venue,address,"cover":coverImage.asset->url,
      startDate,endDate,"createdAt":_createdAt,gallery[]{alt,"url":asset->url}
    }
  }`);
  const posts = source.posts.map(post);
  const activities = source.activities.map(activity);
  if (!posts.length || !activities.length || new Set(posts.map((item) => item.slug)).size !== posts.length
    || new Set(activities.map(({ data }) => data.slug)).size !== activities.length) throw new Error('Inventario incompleto o con enlaces repetidos.');
  await writeFile(output, `${JSON.stringify({ posts, activities }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  process.stdout.write(`${posts.length} publicaciones, ${activities.length} actividades y ${activities.reduce((total, item) => total + item.gallery.length, 0)} fotografías verificadas.\n`);
}
