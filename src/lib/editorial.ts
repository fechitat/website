import * as legacy from './blog.ts';
import type { PublicBlogPost } from './blog.ts';
import { digital, digitalData } from './digital.ts';
import { isCalendarDate, parseCategories, parsePage, parsePost, POST_TYPES, type DigitalPost, type PostType } from './digital-contracts.ts';
import { slugPattern } from './digital-client.ts';
import { renderEditorialContent } from './editorial-content.ts';

export const EDITORIAL_PAGE_SIZE = 12;
const MAX_PAGES = 100;
export interface EditorialFilters { type?: PostType; category?: string; from?: string; to?: string; featured?: 'true' }
export const usesDigitalEditorial = (): boolean => digital.isEnabled('editorial');

export function editorialFilters(params: URLSearchParams): EditorialFilters {
  const type = params.get('type');
  const category = params.get('category');
  const from = params.get('from');
  const to = params.get('to');
  return { type: type && Object.hasOwn(POST_TYPES, type) ? type as PostType : undefined,
    category: category && slugPattern.test(category) ? category : undefined,
    from: isCalendarDate(from) ? from : undefined, to: isCalendarDate(to) ? to : undefined,
    featured: params.get('featured') === 'true' ? 'true' : undefined };
}

export function editorialSearch(filters: EditorialFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params;
}

function presentation(post: DigitalPost, detail = false): PublicBlogPost {
  return { _id: post.id, slug: { current: post.slug }, titulo: post.title, tipo: post.type,
    fecha: post.publishedAt, fechaActualizacion: post.updatedAt, destacado: post.featured,
    autor: post.author, extracto: post.excerpt, categorias: post.category ? [post.category.slug] : [],
    categoriaNombre: post.category?.name, imagenUrl: post.image, imagenAlt: post.alt,
    contenidoHtml: detail ? renderEditorialContent(post.content) : undefined,
    palabrasClave: post.keywords, seoTitulo: post.seoTitle, seoDescripcion: post.seoDescription };
}

async function pageOfPosts(filters: EditorialFilters, limit: number, after?: string) {
  const query = editorialSearch(filters);
  query.set('limit', String(limit));
  if (after) query.set('after', after);
  return digitalData(await digital.request({ scope: 'editorial', path: `/v1/public/posts?${query}`,
    parse: (payload) => {
      const page = parsePage(payload, parsePost);
      if (page.total === undefined || page.data.length > limit || page.total < page.data.length) throw new TypeError('Paginación editorial inválida.');
      return { ...page, total: page.total };
    } }));
}

/** Lee el listado de publicaciones sin mezclar proveedores cuando Digital está habilitado.
 * @param page Página numérica de una URL existente.
 * @param filters Filtros públicos aplicados a todo el listado.
 * @returns Página de publicaciones, total y categorías del proveedor.
 * @throws Error si el contrato falla o Digital no está disponible sin copia vigente.
 */
export async function getEditorialPage(page: number, filters: EditorialFilters = {}) {
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGES) return { posts: [], total: 0, categories: [] };
  if (!usesDigitalEditorial()) {
    const total = await legacy.getTotalBlogPosts();
    const posts = (page - 1) * EDITORIAL_PAGE_SIZE < total ? await legacy.getBlogPosts(page, EDITORIAL_PAGE_SIZE) : [];
    return { posts, total, categories: [] };
  }
  const categoriesPromise = digital.request({ scope: 'editorial', path: '/v1/public/post-categories', parse: parseCategories });
  let result = await pageOfPosts(filters, EDITORIAL_PAGE_SIZE);
  const seen = new Set<string>();
  for (let n = 1; n < page; n++) {
    if (!result.next) return { posts: [], total: result.total, categories: (await categoriesPromise).data ?? [] };
    if (seen.has(result.next)) throw new TypeError('Cursor editorial repetido.');
    seen.add(result.next);
    result = await pageOfPosts(filters, EDITORIAL_PAGE_SIZE, result.next);
  }
  return { posts: result.data.map((post) => presentation(post)), total: Math.min(result.total, MAX_PAGES * EDITORIAL_PAGE_SIZE),
    categories: (await categoriesPromise).data ?? [] };
}

export async function getEditorialPost(slug: string): Promise<PublicBlogPost | null> {
  if (!usesDigitalEditorial()) return legacy.getBlogPostBySlug(slug);
  if (!slugPattern.test(slug)) return null;
  const post = digitalData(await digital.request({ scope: 'editorial', path: `/v1/public/posts/${slug}`,
    parse: (value) => {
      const item = parsePost(value);
      if (item.slug !== slug) throw new TypeError('Identificador editorial no coincide.');
      return item;
    }, notFound: { data: null } }));
  return post ? presentation(post, true) : null;
}

export async function getLatestNews(): Promise<PublicBlogPost[]> {
  if (!usesDigitalEditorial()) return legacy.getBlogPostsDestacados();
  return (await pageOfPosts({ type: 'news' }, 3)).data.map((post) => presentation(post));
}

export async function getEditorialRelatedPosts(post: PublicBlogPost): Promise<PublicBlogPost[]> {
  return getRelatedPosts(post);
}

export async function getRelatedPosts(post: PublicBlogPost): Promise<PublicBlogPost[]> {
  const category = post.categorias[0];
  const posts = usesDigitalEditorial()
    ? (await pageOfPosts(category ? { category } : { type: post.tipo }, 4)).data.map((item) => presentation(item))
    : await legacy.getBlogPosts(1, 6);
  return posts.filter((item) => item.slug.current !== post.slug.current).slice(0, 3);
}

export async function getEditorialSitemap(): Promise<PublicBlogPost[]> {
  if (!usesDigitalEditorial()) return legacy.getAllBlogPosts();
  const posts = new Map<string, PublicBlogPost>();
  let after: string | undefined;
  for (let n = 0; n < MAX_PAGES; n++) {
    const page = await pageOfPosts({}, 50, after);
    for (const post of page.data) {
      if (posts.has(post.slug)) throw new TypeError('Publicación repetida en el sitemap.');
      posts.set(post.slug, presentation(post));
    }
    if (!page.next) return [...posts.values()];
    after = page.next;
  }
  throw new TypeError('El inventario editorial supera el límite del sitemap.');
}
