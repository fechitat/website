import assert from 'node:assert/strict';
import test from 'node:test';
import { createDigitalClient, DIGITAL_FRESH_MS, DIGITAL_STALE_MS } from '../src/lib/digital-client.ts';
import { isCalendarDate, parseActivity, parseGroups, parsePage, parsePost } from '../src/lib/digital-contracts.ts';
import { renderEditorialContent } from '../src/lib/editorial-content.ts';

const token = 'a'.repeat(64);
const id = '10000000-0000-4000-8000-000000000001';
const origin = 'https://digital.example.org';
const parseList = (value: unknown): string[] => {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) throw new TypeError();
  return value;
};
const list = { scope: 'editorial', path: '/v1/public/posts', parse: parseList } as const;

test('revalida, conserva la última copia durante una caída y la vence sin renovarla', async () => {
  let now = 0;
  let isDown = false;
  let requests = 0;
  const client = createDigitalClient({ origin, token, scopes: 'editorial', now: () => now,
    fetcher: async (url, options) => {
      assert.equal(String(url), `${origin}${list.path}`);
      assert.equal(new Headers(options?.headers).get('Authorization'), `Bearer ${token}`);
      assert.equal(options?.redirect, 'manual');
      requests++;
      return isDown ? new Response(null, { status: 503 }) : Response.json(['publicado']);
    } });
  const [a, b] = await Promise.all([client.request(list), client.request(list)]);
  assert.deepEqual(a, b);
  assert.equal(requests, 1);
  isDown = true;
  now = DIGITAL_FRESH_MS - 1;
  assert.equal((await client.request(list)).status, 'available');
  now++;
  assert.deepEqual(await client.request(list), { status: 'unavailable', data: ['publicado'], stale: true });
  assert.deepEqual(await client.request(list), { status: 'unavailable', data: ['publicado'], stale: true });
  assert.equal(requests, 2);
  now = DIGITAL_STALE_MS;
  assert.deepEqual(await client.request(list), { status: 'unavailable' });
});

test('despublicación, revocación, redirección y error de contrato no reactivan una copia previa', async () => {
  let now = 0;
  let status = 200;
  const client = createDigitalClient({ origin, token, scopes: 'editorial', now: () => now,
    fetcher: async () => status === 200 ? Response.json(['publicado']) : new Response(null, { status }) });
  const detail = { ...list, path: '/v1/public/posts/prueba', notFound: { data: [] } } as const;
  await client.request(list);
  await client.request(detail);
  now += DIGITAL_FRESH_MS;
  status = 404;
  assert.deepEqual(await client.request(detail), { status: 'available', data: [] });
  status = 403;
  assert.deepEqual(await client.request(list), { status: 'invalid-credentials' });
  status = 503;
  assert.deepEqual(await client.request(detail), { status: 'unavailable' });
  status = 302;
  assert.deepEqual(await client.request(list), { status: 'contract-error' });
  const disabled = createDigitalClient({ origin });
  assert.deepEqual(await disabled.request(list), { status: 'disabled' });
  const broken = createDigitalClient({ origin: 'https://user:pass@example.org', token, scopes: 'editorial' });
  assert.deepEqual(await broken.request(list), { status: 'contract-error' });
});

test('proyecta los campos autorizados y rechaza fechas, cursores y destinos inválidos', () => {
  const groups = parseGroups([{ slug: 'directiva', name: 'Directiva', type: 'board', display_order: 0, members: [
    { name: 'Público', role: 'Coordinación', display_order: 2, email: 'x@example.org?subject=privado', rut: 'privado' },
    { name: 'Otro', role: 'Integrante', display_order: 1, email: 'publico@example.org', photo_url: 'https://user:pass@example.org/foto' },
  ] }]);
  assert.deepEqual(groups[0].members.map((member) => member.name), ['Otro', 'Público']);
  assert.equal(groups[0].members[0].photo, undefined);
  assert.equal(groups[0].members[0].email, 'publico@example.org');
  assert.equal(groups[0].members[1].email, undefined);
  assert.ok(!JSON.stringify(groups).includes('privado'));
  assert.equal(isCalendarDate('2026-02-29'), false);
  assert.throws(() => parsePage({ data: [], next: id }, parsePost));
  const event = parseActivity({ id, title: 'Actividad', state: 'cancelled', kind: 'meeting', start_date: '2099-02-20',
    end_date: '2099-02-20', time_mode: 'date_only', timezone: 'America/Santiago', updated_at: '2026-01-01T10:00:00Z',
    registration_url: 'javascript:void(0)', documents: [{ title: 'Inválido', url: 'data:text/plain,text' }] });
  assert.equal(event.slug, id);
  assert.equal(event.registration, undefined);
  assert.deepEqual(event.documents, []);
});

test('el render editorial escapa texto y solo conserva nodos, enlaces y marcas admitidos', () => {
  const html = renderEditorialContent({ type: 'doc', content: [{ type: 'html', attrs: { html: '<script>ignorar</script>' } },
    { type: 'paragraph', content: [
      { type: 'text', text: '<script>texto</script>', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'JaVaScRiPt:alert(1)' } }] },
      { type: 'text', text: 'Registro', marks: [{ type: 'link', attrs: { href: 'https://registro.example.org/torneo?id=1&x=2' } }] },
    ] }, { type: 'image', attrs: { src: 'https://assets.example.org/foto.jpg', alt: '" Texto' } },
    { type: 'image', attrs: { src: 'https://user:pass@assets.example.org/privada.jpg' } }] });
  assert.match(html, /<strong>&lt;script&gt;texto&lt;\/script&gt;<\/strong>/);
  assert.match(html, /href="https:\/\/registro.example.org\/torneo\?id=1&amp;x=2"/);
  assert.match(html, /alt="&quot; Texto"/);
  assert.doesNotMatch(html, /<script>|javascript:|user:pass|ignorar/i);
});
