import {
  getEditorialPost,
  getEditorialPage,
  getLatestNews,
  getEditorialRelatedPosts,
  getEditorialSitemap,
  usesDigitalEditorial,
  type EditorialFilters,
} from './editorial.ts';

export type PublicBlogPost = Awaited<ReturnType<typeof getEditorialPost>>;

/**
 * Verifica si el contenido editorial proviene de FECHITAT Digital.
 * @returns true siempre (Digital es la única fuente).
 */
export function isDigitalEditorialEnabled(): boolean {
  return true;
}

/**
 * Recupera una página de publicaciones desde Digital.
 * @param page Número de página desde 1.
 * @param perPage Entradas por página.
 * @param filters Filtros opcionales (tipo, categoría, fechas, destacadas).
 * @returns Página de publicaciones, total y categorías disponibles.
 * @throws Error si Digital no responde y no hay caché válida.
 */
export async function getBlogPosts(page = 1, perPage = 12, filters: EditorialFilters = {}): Promise<PublicBlogPost[]> {
  const result = await getEditorialPage(page, filters);
  return result.posts;
}

/**
 * Recupera el inventario editorial completo para sitemap.
 * @returns Todas las publicaciones publicadas.
 * @throws Error si Digital no responde.
 */
export async function getAllBlogPosts(): Promise<PublicBlogPost[]> {
  return getEditorialSitemap();
}

/**
 * Cuenta publicaciones publicadas en Digital.
 * @returns Total de publicaciones.
 * @throws Error si Digital no responde.
 */
export async function getTotalBlogPosts(): Promise<number> {
  const result = await getEditorialPage(1, {});
  return result.total;
}

/**
 * Busca una publicación por slug en Digital.
 * @param slug Slug de la publicación.
 * @returns Publicación o null si no existe.
 * @throws Error si Digital no responde.
 */
export async function getBlogPostBySlug(slug: string): Promise<PublicBlogPost | null> {
  return getEditorialPost(slug);
}

/**
 * Recupera publicaciones destacadas desde Digital.
 * @returns Publicaciones marcadas como destacadas.
 * @throws Error si Digital no responde.
 */
export async function getBlogPostsDestacados(): Promise<PublicBlogPost[]> {
  return getLatestNews();
}

/**
 * Recupera publicaciones relacionadas desde Digital.
 * @param post Publicación de referencia.
 * @returns Publicaciones relacionadas (máx. 3).
 * @throws Error si Digital no responde.
 */
export async function getRelatedPosts(post: PublicBlogPost): Promise<PublicBlogPost[]> {
  return getEditorialRelatedPosts(post);
}

export { usesDigitalEditorial, type EditorialFilters } from './editorial.ts';