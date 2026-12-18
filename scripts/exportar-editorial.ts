#!/usr/bin/env bun
import { writeFile } from 'node:fs/promises';
import { getAllBlogPosts, isWordPressBlogEnabled } from '../src/lib/blog.ts';
import { publicHttps } from '../src/lib/digital-client.ts';
import { editorialHref } from '../src/lib/editorial-content.ts';
import { urlFor } from '../src/lib/sanity.ts';
import { getComisionesTrabajo, getDirectorioOficial } from '../src/lib/sanityQueries.ts';

interface Mark { type: string; attrs?: { href: string } }
interface Node { type: string; text?: string; attrs?: Record<string, string | number>; marks?: Mark[]; content?: Node[] }
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
}

/** Convierte el formato publicado de Sanity sin truncar ni descartar bloques silenciosamente.
 * @param value Contenido Portable Text de origen.
 * @returns Documento Tiptap compatible con Digital.
 * @throws Error cuando la entrada necesita conversión manual.
 */
function convert(value: unknown): Node {
  if (!Array.isArray(value) || !value.length) throw new Error('No se encontró un cuerpo estructurado.');
  const nodes: Node[] = [];
  let list: Node | undefined;
  const tags = { strong: 'bold', em: 'italic', code: 'code', 'strike-through': 'strike', underline: 'underline' } as const;
  for (const raw of value) {
    const block = record(raw);
    if (block._type === 'image') {
      list = undefined;
      if (block.caption) throw new Error('Revisa el pie de una imagen.');
      const src = publicHttps(urlFor(raw).width(1400).auto('format').url());
      if (!src) throw new Error('Imagen sin URL pública.');
      nodes.push({ type: 'image', attrs: { src, alt: typeof block.alt === 'string' ? block.alt : '' } });
      continue;
    }
    if (block._type !== 'block' || !Array.isArray(block.children)) throw new Error('Tipo de bloque no soportado.');
    const marks = Array.isArray(block.markDefs) ? block.markDefs.map(record) : [];
    const spans: Node[] = [];
    for (const rawSpan of block.children) {
      const span = record(rawSpan);
      if (span._type !== 'span' || typeof span.text !== 'string') throw new Error('Contenido en línea no soportado.');
      const applied = (Array.isArray(span.marks) ? span.marks : []).map((mark): Mark => {
        if (typeof mark === 'string' && Object.hasOwn(tags, mark)) return { type: tags[mark as keyof typeof tags] };
        const def = marks.find((candidate) => candidate._key === mark);
        const href = def?._type === 'link' && editorialHref(def.href);
        if (!href) throw new Error('Marca o enlace no convertible.');
        return { type: 'link', attrs: { href } };
      });
      span.text.split('\n').forEach((part, i) => {
        if (i > 0) spans.push({ type: 'hardBreak' });
        if (part) spans.push({ type: 'text', text: part, ...(applied.length ? { marks: applied } : {}) });
      });
    }
    const paragraph: Node = { type: 'paragraph', content: spans };
    if (block.listItem) {
      if (typeof block.level === 'number' && block.level > 1) throw new Error('Revisa una lista anidada.');
      const type = block.listItem === 'number' ? 'orderedList' : block.listItem === 'bullet' ? 'bulletList' : null;
      if (!type) throw new Error('Tipo de lista no soportado.');
      if (list?.type !== type) { list = { type, content: [] }; nodes.push(list); }
      list.content?.push({ type: 'listItem', content: [paragraph] });
      continue;
    }
    list = undefined;
    switch (block.style ?? 'normal') {
      case 'normal': nodes.push(paragraph); break;
      case 'h2': case 'h3': case 'h4': nodes.push({ type: 'heading', attrs: { level: Number(String(block.style).slice(1)) }, content: spans }); break;
      case 'blockquote': nodes.push({ type: 'blockquote', content: [paragraph] }); break;
      default: throw new Error('Estilo de bloque no soportado.');
    }
  }
  return { type: 'doc', content: nodes };
}

const path = process.argv[2];
if (!path || process.argv.slice(3).some((argument) => argument !== '--grupos')) {
  throw new Error('Uso: bun scripts/exportar-editorial.ts <archivo-privado.json> [--grupos]');
}
const source = isWordPressBlogEnabled() ? 'wordpress' : 'sanity';
const posts = await getAllBlogPosts();
const frequencies = new Map<string, number>();
for (const post of posts) frequencies.set(post.slug?.current, (frequencies.get(post.slug?.current) ?? 0) + 1);
const ready = [];
const review = [];
for (const post of posts) {
  const slug = post.slug?.current ?? '';
  const base = {
    slug, title: post.titulo, excerpt: post.extracto ?? null, published_at: post.fecha ?? null,
    cover_image: publicHttps(post.imagenUrl) ?? null, cover_alt: post.imagenAlt ?? null,
    type: post.categorias.includes('noticias') ? 'news' : 'blog', category: post.categorias[0] ?? null,
    author_name: post.autor ?? null, featured: post.destacado, seo_keywords: post.palabrasClave ?? [],
  };
  try {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120 || frequencies.get(slug) !== 1) throw new Error('Slug inválido o duplicado.');
    if (!base.published_at || !Number.isFinite(Date.parse(base.published_at)) || Date.parse(base.published_at) > Date.now()) throw new Error('Fecha de origen no verificable.');
    if (post.imagenUrl && !base.cover_image) throw new Error('Portada sin URL pública válida.');
    if (source === 'wordpress') throw new Error('Convierte y revisa el HTML original antes de importarlo.');
    ready.push({ ...base, content: convert(post.contenido) });
  } catch (cause) {
    review.push({ ...base, reason: cause instanceof Error ? cause.message : 'Conversión pendiente.',
      original: post.contenidoHtml ?? post.contenido ?? null });
  }
}

// Las fichas de Sanity no identifican inequívocamente personas de Digital ni certifican la vigencia.
const groups = process.argv.includes('--grupos') ? await (async () => {
  const [board, commissions] = await Promise.all([getDirectorioOficial(), getComisionesTrabajo()]);
  return [...(board ? [board] : []), ...commissions].map((group) => ({ name: group.name,
    members: group.members.map((member) => ({ name: member.person?.name, role: member.role,
      source_id: member.person?._id, digital_person_id: null, start_date: null, authorized: false })) }));
})() : [];

await writeFile(path, `${JSON.stringify({ source, ready, review, groups }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
process.stdout.write(`${ready.length} publicaciones convertidas; ${review.length} requieren revisión; ${groups.length} grupos para conciliación manual. Sin escrituras en Digital.\n`);
