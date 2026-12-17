import assert from 'node:assert/strict';
import test from 'node:test';
import { filterCoreClubs, getCoreClubs } from '../src/lib/core-clubs.ts';

test('el sitio lee altas y ediciones de Core por UUID sin repetir fichas ni exponer contactos', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const second = '10000000-0000-4000-8000-000000000002';
  let name = 'Cóndor';
  let requests = 0;
  const transport: typeof fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/v1/clubs');
    requests++;
    if (!url.searchParams.has('after')) return Response.json({ data: [{ id, name, city: 'Santiago', region: null, email: 'privado' }], next: id });
    assert.equal(url.searchParams.get('after'), id);
    return Response.json({ data: [{ id: second, name: 'Academia', city: null, region: null }], next: null });
  };
  const directory = await getCoreClubs('https://fixture.invalid', transport);
  assert.deepEqual(filterCoreClubs(directory, { ciudad: '', region: '', busqueda: 'condor' }),
    [{ id, name, city: 'Santiago', region: null }]);
  name = 'Cóndor Norte';
  assert.equal((await getCoreClubs('https://fixture.invalid', transport)).find((club) => club.id === id)?.name, name);
  assert.equal(requests, 4);
  await assert.rejects(getCoreClubs('https://fixture.invalid', async () => new Response(null, { status: 503 })));
});
