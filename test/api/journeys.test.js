'use strict';
// Journeys: create, open, rename, guard rails, remove. Settings stay in the test's own folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');

test('journeys', async t => {
  const app = await startServer();
  t.after(() => app.stop());

  await t.test('a fresh install has no journey and no folder', async () => {
    const { status, data } = await app.api('GET', '/api/state');
    assert.equal(status, 200);
    assert.equal(data.folder, null);
    assert.equal(data.journey, null);
    assert.deepEqual((await app.api('GET', '/api/journeys')).data.journeys, []);
  });

  let id;
  await t.test('a new journey opens its folder and is saved in settings.json', async () => {
    const { status, data } = await app.api('POST', '/api/journeys/new', { name: '  Test Trip ', folder: app.trip });
    assert.equal(status, 200);
    assert.equal(data.journey.name, 'Test Trip');
    id = data.journey.id;
    const state = (await app.api('GET', '/api/state')).data;
    assert.equal(state.journey.id, id);
    assert.equal(path.resolve(state.folder), path.resolve(app.trip));
    const settings = JSON.parse(fs.readFileSync(path.join(app.home, 'settings.json'), 'utf8'));
    assert.equal(settings.lastJourney, id);
  });

  await t.test('one folder can belong to one journey only', async () => {
    const r = await app.api('POST', '/api/journeys/new', { name: 'Again', folder: app.trip });
    assert.equal(r.status, 409);
    assert.match(r.data.error, /belongs to the journey "Test Trip"/);
  });

  await t.test('a missing folder or name is refused', async () => {
    assert.equal((await app.api('POST', '/api/journeys/new', { name: 'X', folder: path.join(app.trip, 'nope') })).status, 400);
    assert.equal((await app.api('POST', '/api/journeys/new', { name: ' ', folder: app.trip })).status, 400);
  });

  await t.test('rename', async () => {
    const r = await app.api('POST', '/api/journeys/update', { id, name: 'Island Trip' });
    assert.equal(r.data.journey.name, 'Island Trip');
    assert.equal((await app.api('GET', '/api/journeys')).data.journeys[0].name, 'Island Trip');
  });

  await t.test('removing a journey keeps its folder', async () => {
    assert.equal((await app.api('POST', '/api/journeys/remove', { id })).status, 200);
    assert.deepEqual((await app.api('GET', '/api/journeys')).data.journeys, []);
    assert.ok(fs.existsSync(path.join(app.trip, 'IMG_20260309_081200.jpg')));
    assert.equal((await app.api('POST', '/api/journeys/remove', { id })).status, 404);
  });
});
