import assert from 'node:assert/strict';
import test from 'node:test';
import { convertPublishedBlocks } from '../scripts/preparar-contenido-digital.ts';
import { parseActivity } from '../src/lib/digital-contracts.ts';

test('convierte texto publicado sin perder tildes ni inventar formatos', () => {
  assert.deepEqual(convertPublishedBlocks([
    { _type: 'block', style: 'h3', children: [{ _type: 'span', text: 'Técnica' }] },
    { _type: 'block', children: [{ _type: 'span', text: 'Taekwon-Do', marks: [] }] },
  ]), { type: 'doc', content: [
    { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Técnica' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Taekwon-Do' }] },
  ] });
  assert.throws(() => convertPublishedBlocks([{ _type: 'image' }]), /no compatible/);
  assert.throws(() => convertPublishedBlocks([{ _type: 'block', children: [{ _type: 'span', text: 'Marcas', marks: ['strong'] }] }]), /no transferibles/);
});

test('el contrato público conserva la marca de las fotos y descarta enlaces no HTTPS', () => {
  const photo = { title: 'Foto 001', version: 'archivo-website-foto-v1', url: 'https://cdn.sanity.io/images/demo/archivo.jpg' };
  const activity = parseActivity({ id: '10000000-0000-4000-8000-000000000001', title: 'Torneo', kind: 'championship', state: 'completed',
    start_date: '2026-06-20', end_date: '2026-06-20', time_mode: 'date_only', timezone: 'UTC', updated_at: '2026-06-20T00:00:00Z',
    documents: [photo, { title: 'Enlace inseguro', url: 'javascript:void(0)' }],
  });
  assert.deepEqual(activity.documents, [photo]);
});
