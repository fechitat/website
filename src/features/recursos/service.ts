import { getPublicDocuments } from '../../lib/activities';
import { documentToResource, type CatalogDocument, type CatalogResource } from './catalogo.ts';
import { LOCAL_RESOURCES } from './recursos.ts';

let cache: { data: CatalogResource[]; timestamp: number } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos de caché en memoria para respuestas inmediatas

export function clearCatalogCache(): void {
  cache = null;
}

/**
 * Consolida guías, herramientas y documentos desde Digital.
 * Utiliza caché en memoria para responder de forma instantánea fuera de tests.
 * @returns Recursos públicos combinando recursos locales y documentos de Digital.
 * @throws Error si falla la fuente; nunca devuelve un catálogo parcial como válido.
 */
export async function loadCatalogResources(): Promise<CatalogResource[]> {
  const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.ASTRO_TEST);
  const now = Date.now();
  if (!isTest && cache && (now - cache.timestamp < CACHE_TTL_MS)) {
    return cache.data;
  }

  const documents = await getPublicDocuments().catch((cause: unknown) => {
    console.error('No se pudieron cargar los documentos desde Digital.', cause instanceof Error ? cause.name : 'Error');
    return null;
  });
  if (!documents) throw new Error('No se pudo obtener el catálogo de documentos desde Digital.');

  const resources = new Map([
    ...LOCAL_RESOURCES,
    ...documents.map(documentToResource),
  ].map((resource) => [resource.id, resource]));

  const finalResources = [...resources.values()].filter((resource) =>
    resource.id !== 'sonkal-itf' &&
    !resource.href.startsWith('/blog') &&
    resource.format !== 'articulo' &&
    resource.category.id !== 'noticias'
  );

  cache = { data: finalResources, timestamp: now };
  return finalResources;
}