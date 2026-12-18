'use strict';
// The area of a journey's main place (island, town, region): answered from places.json
// when known, without going online; bad coordinates are refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');

test('area of a place', async t => {
  const app = await startServer();
  t.after(() => app.stop());
  const area = { island: 'Lombok', town: 'Senaru', region: 'West Nusa Tenggara', country: 'Indonesia' };
  fs.writeFileSync(path.join(app.home, 'places.json'), JSON.stringify({ 'a:-8.31,116.40': area }));

  await t.test('a known area comes from places.json (about 1 km around)', async () => {
    const { status, data } = await app.api('GET', '/api/area?lat=-8.3102&lon=116.4011');
    assert.equal(status, 200);
    assert.deepEqual(data.area, area);
  });
  await t.test('cached=1 never goes online: unknown is null', async () => {
    const { data } = await app.api('GET', '/api/area?lat=10&lon=20&cached=1');
    assert.equal(data.area, null);
  });
  await t.test('bad coordinates are refused', async () => {
    assert.equal((await app.api('GET', '/api/area?lat=95&lon=20')).status, 400);
  });
});
