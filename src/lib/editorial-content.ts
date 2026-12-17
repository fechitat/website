import { publicHttps } from './digital-client.ts';

function escape(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
export function editorialHref(value: unknown): string | undefined {
  if (typeof value === 'string' && /^\/(?!\/)/.test(value) && !/[\s\\\p{Cc}]/u.test(value)) return value;
  return publicHttps(value);
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value)) : {};
}

/** Renderiza el JSON editorial de Tiptap sin ejecutar HTML ni aceptar atributos arbitrarios.
 * @param content Documento Tiptap o arreglo de nodos de Digital.
 * @returns HTML limitado a etiquetas, atributos y URLs permitidos.
 */
export function renderEditorialContent(content: unknown): string {
  let budget = 8000;
  const render = (value: unknown, depth: number): string => {
    if (--budget < 0 || depth > 24) return '';
    if (Array.isArray(value)) return value.slice(0, 8000).map((node) => render(node, depth + 1)).join('');
    const node = record(value);
    const attrs = record(node.attrs);
    if (node.type === 'text') {
      let html = typeof node.text === 'string' ? escape(node.text.slice(0, 100_000)) : '';
      let hasLink = false;
      for (const markValue of Array.isArray(node.marks) ? node.marks.slice(0, 12) : []) {
        const mark = record(markValue);
        switch (mark.type) {
          case 'bold': html = `<strong>${html}</strong>`; break;
          case 'italic': html = `<em>${html}</em>`; break;
          case 'underline': html = `<u>${html}</u>`; break;
          case 'strike': html = `<del>${html}</del>`; break;
          case 'code': html = `<code>${html}</code>`; break;
          case 'link': {
            const href = editorialHref(record(mark.attrs).href);
            if (href && !hasLink) { html = `<a href="${escape(href)}">${html}</a>`; hasLink = true; }
          }
        }
      }
      return html;
    }
    if (node.type === 'hardBreak') return '<br>';
    if (node.type === 'horizontalRule') return '<hr>';
    if (node.type === 'image') {
      const src = publicHttps(attrs.src);
      const alt = typeof attrs.alt === 'string' ? escape(attrs.alt) : '';
      return src ? `<img src="${escape(src)}" alt="${alt}" loading="lazy" decoding="async" class="my-6 w-full rounded-lg">` : '';
    }
    const contents = () => Array.isArray(node.content) ? render(node.content, depth + 1) : '';
    switch (node.type) {
      case 'doc': return contents();
      case 'paragraph': return `<p>${contents()}</p>`;
      case 'heading': {
        const level = attrs.level === 3 || attrs.level === 4 ? attrs.level : 2;
        return `<h${level}>${contents()}</h${level}>`;
      }
      case 'bulletList': return `<ul>${contents()}</ul>`;
      case 'orderedList': return `<ol>${contents()}</ol>`;
      case 'listItem': return `<li>${contents()}</li>`;
      case 'blockquote': return `<blockquote>${contents()}</blockquote>`;
      case 'codeBlock': return `<pre><code>${contents()}</code></pre>`;
      default: return '';
    }
  };
  return render(content, 0);
}
