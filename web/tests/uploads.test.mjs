import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  configFile: false,
  envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://example.invalid') },
});
after(() => server.close());
const load = (name) => server.ssrLoadModule('/web/src/features/uploads/' + name + '.ts');
const { runQueue } = await load('uploadQueue');
const { Failure, settings } = await load('api');
const config = {
  maxImageBytes: 25000000,
  maxVideoBytes: 500000000,
  maxBatchSize: 5,
  maxConcurrentUploads: 2,
  acceptedContentTypes: ['image/jpeg', 'video/mp4'],
  uploadsOpen: true,
  uploadDeadline: '2099-01-01T00:00:00Z',
  presignTtlSeconds: 900,
};
const items = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: String(i),
    file: { name: String(i), type: i ? 'image/jpeg' : 'video/mp4', size: i ? 5 : 500000000 },
  }));
const forms = (batch) =>
  batch.map(({ id }, index) => ({
    status: 'authorized',
    index,
    uploadId: id,
    upload: { expiresAt: config.uploadDeadline },
  }));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (const [guests, count] of [
  [5, 5],
  [20, 5],
  [50, 10],
  [100, 5],
]) {
  test(guests + ' simultaneous guest queues', async () => {
    await Promise.all(
      Array.from({ length: guests }, async () => {
        let active = 0,
          signing = 0;
        const done = [];
        await runQueue(items(count), config, {
          checksum: async () => 'digest',
          async authorize(batch) {
            assert.ok(batch.length <= config.maxBatchSize);
            assert.equal(++signing, 1);
            await wait(1);
            signing--;
            return forms(batch);
          },
          async transfer(file) {
            assert.ok(++active <= config.maxConcurrentUploads);
            await wait(file.name === '0' ? 40 : 1);
            active--;
          },
          update(id, value) {
            if (value.state === 'Uploaded') done.push(id);
          },
        });
        assert.equal(new Set(done).size, count);
        assert.ok(done.indexOf('2') < done.indexOf('0'));
      })
    );
  });
}

test('partial failure, expired form, throttling and interrupted transfer', async () => {
  const final = {},
    calls = {},
    sends = {};
  await runQueue(items(4), config, {
    checksum: async () => 'digest',
    async authorize(batch) {
      return forms(batch).map((result) => {
        const id = result.uploadId;
        calls[id] = (calls[id] || 0) + 1;
        if (id === '1') return { status: 'rejected', error: { message: 'Invalid' } };
        if (id === '2' && calls[id] === 1) result.upload.expiresAt = '2000-01-01T00:00:00Z';
        return result;
      });
    },
    async transfer(file) {
      const id = file.name;
      sends[id] = (sends[id] || 0) + 1;
      if (sends[id] === 1 && ['0', '3'].includes(id)) throw new Failure('retry', id === '0' ? 429 : 0);
    },
    update(id, value) {
      final[id] = value.state;
    },
  });
  assert.deepEqual(final, { 0: 'Uploaded', 1: 'Failed', 2: 'Uploaded', 3: 'Uploaded' });
  assert.deepEqual(sends, { 0: 2, 2: 1, 3: 2 });
  assert.equal(calls[2], 2);
});

test('public settings refresh without rebuild, including 429 recovery', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (!calls++) return new Response(null, { status: 429, headers: { 'Retry-After': '0' } });
    return Response.json({ ...config, maxBatchSize: calls });
  });
  assert.equal((await settings()).maxBatchSize, 2);
  assert.equal((await settings()).maxBatchSize, 3);
});

test('invitation survives reload and can be cleared', async () => {
  const { readInvite, rememberInvite, forgetInvite } = await load('invitation');
  const token = 'b'.repeat(43);
  globalThis.location = { hash: '#invite=' + token, pathname: '/', search: '' };
  globalThis.history = {
    replaceState() {
      location.hash = '';
    },
  };
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => store.get(k),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  assert.equal(readInvite(), token);
  assert.equal(location.hash, '');
  assert.ok(!readInvite());
  rememberInvite(token);
  assert.equal(readInvite(), token);
  forgetInvite();
  assert.ok(!readInvite());
});

test('guest limits count Unicode code points and encoded metadata bytes', async () => {
  const { guestError } = await load('validation');
  const name = '💛'.repeat(80);
  const message = '💛'.repeat(200);
  assert.equal(guestError(name, message, items(2)), undefined);
  assert.ok(guestError(name + 'a', message, items(1)));
  assert.ok(guestError(name, message + 'a', items(1)));
  assert.ok(guestError(name, message, [{ file: { name: 'é'.repeat(125) + '.jpg' } }]));
  assert.equal(guestError('آية', 'Félicitations!\nمبروك 💛', items(1)), undefined);
});

test('Tunisia timestamps and countdown boundaries', async () => {
  const { localTime, utcTime, remaining } = await server.ssrLoadModule('/web/src/shared/schedule.ts');
  assert.equal(localTime('2027-02-03T23:15:00Z'), '2027-02-04T00:15:00');
  assert.equal(utcTime('2027-06-04T00:15'), '2027-06-03T23:15:00.000Z');
  assert.equal(remaining('1970-01-02T00:01:00Z', 0), '1d 00:01:00');
  assert.equal(remaining('1970-01-01T00:00:00Z', 1000), '00:00:00');
});

test('guest previews and organizer totals retain distinct decimal precision', async () => {
  const { formatFileSize, formatStorageSize } = await server.ssrLoadModule('/web/src/shared/formatting.ts');
  assert.equal(formatFileSize(999), '999 B');
  assert.equal(formatFileSize(1001), '1 KB');
  assert.equal(formatStorageSize(1001), '2 KB');
  assert.equal(formatFileSize(12500000), '12.5 MB');
  assert.equal(formatStorageSize(1230000000), '1.23 GB');
});
test('HTTP transport merges cancellation, disables caching and encodes JSON', async (t) => {
  const { jsonRequest } = await server.ssrLoadModule('/web/src/shared/http.ts');
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://example.invalid/fixture');
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers.get('Authorization'), 'Bearer fixture');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.body, '{"test":true}');
    controller.abort();
    assert.ok(opts.signal.aborted);
    opts.signal.throwIfAborted();
  });
  await assert.rejects(
    jsonRequest('/fixture', {
      token: 'fixture',
      body: { test: true },
      timeoutMs: 5000,
      signal: controller.signal,
    }),
    { name: 'AbortError' }
  );
});
test('organizer diagnostics keep codes without exposing server messages', async (t) => {
  const { request } = await server.ssrLoadModule('/web/src/features/admin/api.ts');
  const { SignInError } = await server.ssrLoadModule('/web/src/features/admin/auth/errors.ts');
  for (const [status, code, label] of [
    [401, 'ORGANIZER_CONTEXT_REJECTED', 'CLAIMS'],
    [401, null, '401'],
    [403, null, '403'],
    [429, null, '429'],
    [503, null, '503'],
  ]) {
    const mock = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ code, error: 'private fixture' }, { status })
    );
    await assert.rejects(
      request(async () => 'fixture', 'me'),
      (error) => {
        assert.ok(error instanceof SignInError);
        assert.equal(error.status, status);
        assert.ok(error.message.includes('(ADMIN-' + label + ')'));
        assert.doesNotMatch(error.message, /private fixture/);
        return true;
      }
    );
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.restore();
  }
});

test('guest errors preserve nested codes and avoid retrying closed collections', async (t) => {
  const { verifyInvite } = await load('api');
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'COLLECTION_CLOSED', message: 'private fixture' } }, { status: 410 })
  );
  await assert.rejects(verifyInvite('fixture'), { status: 410, code: 'COLLECTION_CLOSED' });
  assert.equal(mock.mock.callCount(), 1);
});
test('legacy invitation conflicts distinguish an inactive rehearsal from a wrong QR', async (t) => {
  const { request, InvitationConflict } = await server.ssrLoadModule('/web/src/features/admin/api.ts');
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'Rehearsal is not active' }, { status: 409 })
  );
  await assert.rejects(
    request(async () => 'fixture', 'invitation'),
    (err) => err instanceof InvitationConflict && err.message.includes('another event is active')
  );
});

test('Guest refreshes vary from 48 to 72 seconds while admin refreshes stay fixed', async (t) => {
  const { nextGuestPollMs, ADMIN_POLL_MS } = await server.ssrLoadModule('/web/src/shared/constants.ts');
  const random = t.mock.method(Math, 'random', () => 0);
  assert.equal(nextGuestPollMs(), 48000);
  random.mock.mockImplementation(() => 0.5);
  assert.equal(nextGuestPollMs(), 60000);
  random.mock.mockImplementation(() => 0.999999);
  assert.equal(nextGuestPollMs(), 72000);
  assert.equal(ADMIN_POLL_MS, 60000);
});
