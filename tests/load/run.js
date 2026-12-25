import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, appendFileSync, unlinkSync } from 'node:fs';
import { once } from 'node:events';
import { parseEnv } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer as vite } from 'vite';
import {
  checkTarget,
  checkForm,
  contentType,
  profileProblem,
  digest,
  manifest,
  scheduleProblem,
  workload,
} from './workload.js';
import { mockService } from './mock.js';
import { report } from './report.js';

const args = process.argv.slice(2);
const inputs = {};
while (args.length) {
  const flag = args.shift(),
    pair = args.shift() || '';
  if (flag !== '--env' || !/^(SCENARIO|GUESTS|PROFILE|IDLE|POLL|SYNC|MODE|LIVE)=[a-z0-9]+$/.test(pair))
    throw Error('Use --env NAME=value');
  const [key, value] = pair.split('=');
  inputs[key] = value;
}
const offline = inputs.LIVE === 'mock';
const plan = workload(inputs);
if (offline) {
  if (plan.scenario !== 'smoke') throw Error('Mock mode only supports smoke');
  plan.duration = 5;
  plan.groups[0].seconds = 2;
  for (const g of plan.guests) {
    g.scan = (g.id * 2) / plan.count;
    g.share = g.scan + 1;
  }
}
const root = 'tests/load/.runs';
const run = randomUUID();
const dir = root + '/' + run;
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const save = (file, obj) => writeFileSync(dir + '/' + file + '.json', JSON.stringify(obj));
const seconds = plan.duration + 1100;
const maxRequests = Math.ceil((plan.count + plan.idle) * (25 + (plan.duration / plan.poll) * 3));
const maxBytes = Math.ceil(plan.bytes * 1.25);
console.table({
  scenario: plan.scenario,
  guests: plan.count,
  mode: plan.full ? 'full' : 'api',
  profile: plan.profile,
  idle: plan.idle,
  pollSeconds: plan.poll,
  scheduledSeconds: plan.duration,
  files: plan.guests.flatMap((g) => g.sizes).length,
  mediaGB: plan.full ? plan.bytes / 1e9 : 0,
  requestLimit: maxRequests,
  uploadLimitGB: plan.full ? maxBytes / 1e9 : 0,
  timeoutSeconds: seconds,
});
if (!offline && inputs.LIVE !== 'yes') {
  console.log('Preview only. No AWS or k6 calls.');
  process.exit(0);
}
process.umask(0o077);
const env = offline
  ? { PERF_ACCOUNT: '000000000000' }
  : parseEnv(readFileSync('tests/load/.env.local', 'utf8'));
if (!offline)
  for (const key of ['PERF_BUDGET_USD', 'PERF_MAX_REQUESTS', 'PERF_MAX_GB', 'PERF_MAX_SECONDS']) {
    if (!Number.isFinite(Number(env[key])) || Number(env[key]) <= 0)
      throw Error('Set ' + key + ' before live testing');
  }
const target = {
  account: env.PERF_ACCOUNT,
  api: offline ? 'mock000000' : env.PERF_API_ID,
  bucket: 'wedding-qr-album-test-' + env.PERF_ACCOUNT + '-uploads',
  table: 'wedding-album-settings',
};
if (!offline && plan.scenario === 'burst') throw Error('Burst tests are disabled on the shared API');
const api = checkTarget(target, env.PERF_ACCOUNT);
const token = offline ? 'a'.repeat(43) : readFileSync(root + '/invite.token', 'utf8').trim();
if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw Error('Expected a fresh rehearsal invitation');
execFileSync('k6', ['version']);
mkdirSync(dir, { mode: 0o700, recursive: true });
if (!offline) {
  const lock = root + '/active.lock';
  writeFileSync(lock, String(process.pid), { flag: 'wx' });
  process.on('exit', () => unlinkSync(lock));
}
save('target', target);
save('plan', plan);
console.log('Run folder', dir);
// Reserve a conservative upper bound before any AWS operation. Shared across runs.
const ledger = root + '/reservations.jsonl';
const reservation = { run, requests: maxRequests, gb: plan.full ? maxBytes / 1e9 : 0, seconds };
const prior = readFileSyncSafe(ledger)
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const total = (key) => prior.reduce((n, p) => n + p[key], reservation[key]);
const cost = 3 + total('requests') * 0.00001 + total('gb') * 0.01;
if (
  !offline &&
  (total('requests') > Number(env.PERF_MAX_REQUESTS) ||
    total('gb') > Number(env.PERF_MAX_GB) ||
    total('seconds') > Number(env.PERF_MAX_SECONDS) ||
    cost > Number(env.PERF_BUDGET_USD))
)
  throw Error('Cumulative rehearsal allowance exceeded');
if (!offline) appendFileSync(ledger, JSON.stringify(reservation) + '\n');
function readFileSyncSafe(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return '';
  }
}
function aws(...args) {
  execFileSync('.venv/bin/python', ['tests/load/aws.py', dir, ...args], {
    stdio: 'inherit',
    timeout: 600000,
  });
}
if (!offline) aws();
const buffers = new Map();
for (const mb of new Set(plan.guests.flatMap((g) => g.sizes))) {
  // Fixed synthetic payloads. Keep one immutable Blob per size for all concurrent guests.
  const data = Buffer.alloc(mb * 1e6, mb);
  buffers.set(mb, {
    checksum: digest(data, 'base64'),
    blob: new Blob([data], { type: contentType(mb) }),
  });
}
const guests = manifest(plan, run, buffers);
save('manifest', guests);
const viteServer = await vite({
  configFile: false,
  envDir: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(api) },
});
const load = (name) => viteServer.ssrLoadModule('/web/src/features/uploads/' + name + '.ts');
const { runQueue } = await load('uploadQueue');
const { settings, authorize, verifyInvite, Failure } = await load('api');
const context = new AsyncLocalStorage();
let child,
  requests = 0,
  bytes = 0,
  active = 0,
  peak = 0,
  origin = 0,
  stopAt = 0;
const timers = new Set();
const pendingPolls = new Set();
let ended = false;
const events = dir + '/events.jsonl';
function record(event, fields = {}) {
  appendFileSync(
    events,
    JSON.stringify({ time: Date.now(), id: context.getStore(), event, ...fields }) + '\n'
  );
}
function stop(reason) {
  record('abort', { reason });
  child?.kill();
  console.error(reason);
  process.exit(1);
}
const fetchOriginal = offline ? mockService(api, target.bucket) : globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const route = url.slice(api.length);
  if (!url.startsWith(api) || !['/config', '/invite/verify', '/uploads'].includes(route))
    stop('Unexpected API destination');
  if (++requests > maxRequests) stop('Request limit exceeded');
  const start = Date.now();
  let response;
  try {
    response = await fetchOriginal(url, { ...options, redirect: 'error' });
    await response.clone().arrayBuffer();
    return response;
  } finally {
    record('api', {
      route,
      start,
      ms: Date.now() - start,
      status: response?.status || 0,
      requestId: response?.headers.get('apigw-requestid') ?? response?.headers.get('x-amzn-requestid'),
    });
    if (response?.status === 429) stop('Shared API throttled');
    if (response?.status >= 500) stop('Shared API server error');
  }
};
const config = await settings();
save('config', config);
const problem = scheduleProblem(config, seconds);
if (problem) stop(problem);
const verifyTestingInvite = () => verifyInvite(token, undefined, ['testing']);
const verification = await verifyTestingInvite().catch((error) => {
  if (error.status === 410)
    stop('The album stopped accepting uploads during verification. Check /admin → Settings.');
  if (error.status === 401) stop('Testing invitation expired or disabled. Check the testing window.');
  throw error;
});
if (Date.parse(verification.uploadDeadline) - Date.parse(config.serverTime) < seconds * 1000)
  stop('Testing invitation expires too soon. Allow at least ' + Math.ceil(seconds / 60) + ' minutes.');
if (config.maxBatchSize !== 5 || config.maxConcurrentUploads !== 2 || config.presignTtlSeconds !== 900)
  stop('Expected batch size 5, concurrency 2 and form lifetime 900 seconds. See config.json.');
const mismatch = profileProblem(plan, config);
if (mismatch) stop(mismatch);
function poll(id, initial = false) {
  const jitter = plan.poll === 30 ? 1 : 0.8 + Math.random() * 0.4;
  const delay = initial ? (id * 7919) % (plan.poll * 1000) : plan.poll * 1000 * jitter;
  if (ended || Date.now() + delay >= stopAt) return;
  const timer = setTimeout(async () => {
    timers.delete(timer);
    const pending = settings();
    pendingPolls.add(pending);
    try {
      const current = await pending;
      if (current.uploadsOpen !== config.uploadsOpen || current.uploadDeadline !== config.uploadDeadline)
        record('change', { open: current.uploadsOpen, deadline: current.uploadDeadline });
    } catch {
      record('pollFailure');
    } finally {
      pendingPolls.delete(pending);
    }
    poll(id);
  }, delay);
  timers.add(timer);
}
async function guest(g) {
  const { id, senderName, message, files } = g;
  if (!files.length) {
    poll(id, true);
    return;
  }
  const expected = origin + g.share * 1000;
  record('scan', { scheduled: origin + g.scan * 1000 });
  await settings();
  await verifyTestingInvite();
  await wait(Math.max(0, expected - Date.now()));
  record('share', { scheduled: expected, final: !g.early });
  const current = await settings();
  await verifyTestingInvite();
  if (!current.uploadsOpen) throw Error('Collection closed');
  await runQueue(files, current, {
    async checksum(file) {
      await wait(file.size / 1e5);
      return buffers.get(file.size / 1e6).checksum;
    },
    async authorize(batch) {
      record('sign', { files: batch.map((f) => f.id) });
      const results = await authorize(batch, token, { senderName, message });
      results.forEach((r, i) => {
        const file = batch[i].id;
        if (r.status === 'rejected') {
          record('rejected', { file });
          return;
        }
        try {
          checkForm(r, batch[i], target.bucket, i);
        } catch {
          stop('Unexpected upload form');
        }
        record('authorized', { file, expires: r.upload.expiresAt });
      });
      return results;
    },
    async transfer(file, form) {
      if (!plan.full) {
        await wait(100);
        return;
      }
      const item = files.find((f) => f.file === file);
      bytes += file.size;
      if (bytes > maxBytes || ++requests > maxRequests) stop('Upload allowance exceeded');
      const body = new FormData();
      for (const [key, value] of Object.entries(form.fields)) body.append(key, value);
      body.append('file', buffers.get(item.mb).blob, file.name);
      peak = Math.max(peak, ++active);
      record('start', { file: item.id, bytes: file.size });
      let response;
      try {
        response = await fetchOriginal(form.url, {
          method: 'POST',
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(900000),
        });
        if (response.status >= 500) stop('Shared storage server error');
        if (!response.ok)
          throw new Failure(
            'Transfer failed',
            (await response.text()).includes('BadDigest') ? 400 : response.status
          );
        await response.arrayBuffer();
      } finally {
        active--;
        record('end', { file: item.id, status: response?.status || 0 });
      }
    },
    update(file, { state }) {
      record('state', { file, state });
    },
  });
  if (!g.early || plan.idle) poll(id);
}
const key = randomUUID();
const seen = new Set();
const server = createServer(async (req, res) => {
  const id = Number(req.url.slice(1));
  if (
    req.method !== 'POST' ||
    req.headers.authorization !== key ||
    req.url !== '/' + id ||
    !guests[id] ||
    seen.has(id)
  ) {
    res.writeHead(403).end();
    return;
  }
  seen.add(id);
  if (!origin) {
    origin = Date.now();
    stopAt = origin + plan.duration * 1000;
    record('begin', { stopAt });
    if (plan.scenario === 'capacity')
      for (let j = 1; j <= plan.idle; j++) context.run(-j, () => poll(j, true));
  }
  await context.run(id, async () => {
    try {
      await guest(guests[id]);
    } catch {
      record('guestFailure');
    }
  });
  res.writeHead(204).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const deadline = setTimeout(() => stop('Run timeout'), seconds * 1000);
const sampling = setInterval(() => {
  const { user, system } = process.cpuUsage();
  record('generator', { rss: process.memoryUsage().rss, user, system, bytes, active });
}, 1000);
child = spawn(
  'k6',
  ['run', '--address=', '--no-usage-report', '--summary-export', dir + '/k6.json', 'tests/load/wedding.js'],
  {
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      GROUPS: JSON.stringify(plan.groups),
      PORT: String(server.address().port),
      KEY: key,
      NO_PROXY: '127.0.0.1',
    },
  }
);
process.once('SIGINT', () => stop('Interrupted'));
const [code] = await once(child, 'exit');
if (code !== 0) stop('Inconclusive run. k6 delivery failed, see k6.json and events.jsonl');
if (!code) await wait(Math.max(0, stopAt - Date.now()));
ended = true;
for (const timer of timers) clearTimeout(timer);
await Promise.allSettled([...pendingPolls]);
clearInterval(sampling);
clearTimeout(deadline);
server.close();
await viteServer.close();
record('finish', { peak, bytes, requests, code, started: seen.size });
if (plan.full) {
  if (offline) save('storage', Object.fromEntries(guests.flatMap((g) => g.files.map((f) => [f.id, 'ok']))));
  else aws('verify');
}
const summary = report(
  plan,
  guests,
  readFileSync(events, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line)),
  plan.full ? read(dir + '/storage.json') : null,
  code
);
summary.offline = offline;
save('summary', summary);
console.log({ ...summary, seconds: 'See summary.json' });
process.exitCode = summary.status === 'candidate' ? 0 : 1;
