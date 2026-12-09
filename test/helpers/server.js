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
 * @param {object|string} [opts.settings] settings.json content (a string is written as is)
 * @param {object}  [opts.whatsapp] how the fake WhatsApp behaves (see fake-publisher.js)
 * @param {boolean} [opts.createHome] false: leave WANDERPOST_HOME for the server to create
 * @param {string}  [opts.tz] the PC's time zone (default Asia/Makassar, the fixture trip's)
 */
async function startServer(opts = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wanderpost-test-'));
  const home = path.join(base, 'home');
  const trip = path.join(base, 'Test Trip');
  if (opts.createHome !== false) fs.mkdirSync(home);
  fs.cpSync(FIXTURE_TRIP, trip, { recursive: true });
  if (opts.settings !== undefined) {
    fs.writeFileSync(path.join(home, 'settings.json'), typeof opts.settings === 'string' ? opts.settings : JSON.stringify(opts.settings, null, 2));
  }
  // WhatsApp Web is replaced by test/helpers/fake-publisher.js; plan.json says how it behaves.
  const planFile = path.join(base, 'whatsapp-plan.json');
  const postedLog = path.join(base, 'whatsapp-posted.log');
  fs.writeFileSync(planFile, JSON.stringify({ login: 'ready', delayMs: 50, fail: {}, ...(opts.whatsapp || {}) }));
  const port = await freePort();
  const trash = path.join(home, 'trash');
  let proc, log = '';
  // Starts the server process (again, for restart()) and waits until it listens.
  async function launch() {
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--no-restart', '--no-browser'], {
      cwd: ROOT,
      // Fixture videos store their time in UTC like cameras do; the trip is in UTC+8.
      env: {
        ...process.env, WANDERPOST_HOME: home, WANDERPOST_PORT: String(port), TZ: opts.tz || 'Asia/Makassar',
        WANDERPOST_FAKE_PUBLISHER: path.join(__dirname, 'fake-publisher.js'), WANDERPOST_FAKE_PLAN: planFile, WANDERPOST_FAKE_LOG: postedLog,
        WANDERPOST_FAKE_TRASH: trash,   // the Recycle Bin
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let started = false;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`server did not start:\n${log}`)), 15000);
      const onData = d => { log += d; if (!started && /is running at/.test(log.slice(-400))) { started = true; clearTimeout(timer); resolve(); } };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', d => { log += d; });
      proc.on('exit', code => { clearTimeout(timer); if (!started) reject(new Error(`server exited (${code}):\n${log}`)); });
    });
  }
  await launch();
  const url = `http://127.0.0.1:${port}`;

  async function api(method, route, body) {
    const res = await fetch(url + route, {
      method, headers: { 'X-Wanderpost': '1', ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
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

  async function kill() {
    proc.removeAllListeners('exit');
    if (proc.exitCode === null && proc.signalCode === null) {
      proc.kill();
      await new Promise(r => proc.once('exit', r));
    }
  }
  async function stop() {
    await kill();
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 });
  }
  /** Starts the server again with the same settings and journey (after a crash, for example). */
  async function restart() {
    await kill();
    await launch();
  }
  /** Resolves when the server process has ended by itself. */
  const exited = () => new Promise(r => { if (proc.exitCode !== null) r(proc.exitCode); else proc.once('exit', r); });

  const whatsapp = {
    /** Changes how the fake WhatsApp behaves (merged into plan.json). */
    plan: patch => {
      const cur = JSON.parse(fs.readFileSync(planFile, 'utf8'));
      fs.writeFileSync(planFile, JSON.stringify({ ...cur, ...patch, fail: { ...cur.fail, ...(patch.fail || {}) } }));
    },
    /** Labels of the posts that "went out", in order. */
    posted: () => (fs.existsSync(postedLog) ? fs.readFileSync(postedLog, 'utf8').split('\n').filter(Boolean) : []),
  };

  return { url, port, home, trip, trash, journey, api, stop, restart, exited, whatsapp, log: () => log };
}

module.exports = { startServer, ROOT, FIXTURE_TRIP };
