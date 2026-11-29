'use strict';
// Starts a real Wanderpost server for a test: its own temporary settings folder
// (WANDERPOST_HOME), a free port and a copy of the fixture trip. Nothing on the
// machine running the tests is touched.
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const FIXTURE_TRIP = path.join(ROOT, 'test', 'fixtures', 'trip');

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer().listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  srv.on('error', reject);
});

/**
 * @param {object} [opts]
 * @param {boolean} [opts.journey]  create the journey "Test Trip" on a copy of the fixture trip
 * @param {object}  [opts.settings] extra settings.json content
 */
async function startServer(opts = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wanderpost-test-'));
  const home = path.join(base, 'home');
  const trip = path.join(base, 'Test Trip');
  fs.mkdirSync(home);
  fs.cpSync(FIXTURE_TRIP, trip, { recursive: true });
  if (opts.settings) fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify(opts.settings, null, 2));
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--no-restart', '--no-browser'], {
    cwd: ROOT,
    // Fixture videos store their time in UTC like cameras do; the trip is in UTC+8.
    env: { ...process.env, WANDERPOST_HOME: home, WANDERPOST_PORT: String(port), TZ: 'Asia/Makassar' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${log}`)), 15000);
    const onData = d => { log += d; if (/is running at/.test(log)) { clearTimeout(timer); resolve(); } };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', d => { log += d; });
    proc.on('exit', code => { clearTimeout(timer); reject(new Error(`server exited (${code}):\n${log}`)); });
  });
  const url = `http://127.0.0.1:${port}`;

  async function api(method, route, body) {
    const res = await fetch(url + route, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }

  let journey = null;
  if (opts.journey) {
    const r = await api('POST', '/api/journeys/new', { name: 'Test Trip', folder: trip });
    if (r.status !== 200) throw new Error(`journey: ${JSON.stringify(r.data)}`);
    journey = r.data.journey;
  }

  async function stop() {
    proc.removeAllListeners('exit');
    if (proc.exitCode === null) {
      proc.kill();
      await new Promise(r => proc.once('exit', r));
    }
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 });
  }

  return { url, port, home, trip, journey, api, stop, log: () => log };
}

module.exports = { startServer, ROOT, FIXTURE_TRIP };
