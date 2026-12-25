import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { mockService } from './mock.js';
import { workload, profileProblem, manifest, checkForm, checkTarget, scheduleProblem } from './workload.js';
import { report } from './report.js';

for (const PROFILE of ['photo', 'video'])
  for (const IDLE of [0, 200]) {
    test('Wedding ' + PROFILE + ', ' + IDLE + ' idle', () => {
      const plan = workload({ SCENARIO: 'wedding', MODE: 'full', PROFILE, IDLE });
      assert.equal(plan.bytes, PROFILE === 'photo' ? 10.5e9 : 22.5e9);
      const late = plan.guests.filter((g) => !g.early);
      assert.equal(late.length, 100);
      assert.equal(late.flatMap((g) => g.sizes).length, PROFILE === 'photo' ? 520 : 550);
      const minutes = [0, 0, 0, 0, 0];
      for (const g of late) minutes[Math.floor((g.share - plan.duration + 300) / 60)]++;
      assert.deepEqual(minutes, [10, 15, 20, 25, 30]);
      const early = plan.guests.filter((g) => g.early);
      assert.ok(early.every((g) => g.share < plan.duration - 300));
      assert.equal(early.length, 200);
    });
  }
test('Schedules are bounded and VU ranges never overlap', () => {
  assert.equal(workload({ SCENARIO: 'capacity' }).poll, 60);
  assert.equal(workload({ SCENARIO: 'capacity', POLL: 30 }).poll, 30);
  for (const GUESTS of [25, 50, 100, 150, 200, 300]) {
    const plan = workload({ SCENARIO: 'capacity', GUESTS, IDLE: 200 });
    assert.deepEqual(
      plan.groups.flatMap((g) => Array.from({ length: g.n }, (_, i) => g.offset + i)),
      plan.guests.map((g) => g.id)
    );
    assert.equal(plan.guests.length, GUESTS);
  }
  assert.throws(() => workload({ SCENARIO: 'capacity', GUESTS: 301 }));
  assert.throws(() => workload({ SCENARIO: 'burst', MODE: 'full' }));
  assert.throws(() => workload({ SCENARIO: 'polling', POLL: 1 }));
});
test('Only album targets and matching forms are accepted', () => {
  const account = '111111111111',
    bucket = 'wedding-qr-album-test-' + account + '-uploads';
  const target = { account, table: 'wedding-album-settings', bucket, api: 'abcdefghij' };
  assert.equal(checkTarget(target, account), 'https://abcdefghij.execute-api.eu-west-3.amazonaws.com');
  const copiedUrl = checkTarget(target, account) + '/config%';
  assert.throws(() => checkTarget({ ...target, api: copiedUrl }, account), /PERF_API_ID/);
  for (const patch of [
    { api: 'invalid/' },
    { account: '222222222222' },
    { table: 'other' },
    { bucket: 'other' },
  ])
    assert.throws(() => checkTarget({ ...target, ...patch }, account));
  const item = { id: 'id', checksum: 'abc', key: 'expected' };
  const result = {
    status: 'authorized',
    index: 0,
    uploadId: 'id',
    upload: {
      url: 'https://' + bucket + '.s3.eu-west-3.amazonaws.com/',
      expiresAt: '2030-01-01T00:00:00Z',
      fields: { key: 'expected', 'x-amz-checksum-sha256': 'abc' },
    },
  };
  checkForm(result, item, bucket, 0);
  for (const patch of [{ id: 'new' }, { checksum: 'new' }, { key: 'new' }])
    assert.throws(() => checkForm(result, { ...item, ...patch }, bucket, 0));
  assert.throws(() => checkForm(result, item, 'other', 0));
});
test('Incomplete, repeated, corrupt and unconfirmed objects never pass smoke', () => {
  const plan = workload({ GUESTS: 1, MODE: 'full' });
  const guests = manifest(
    plan,
    'x',
    new Map([
      [5, { checksum: 'a' }],
      [50, { checksum: 'b' }],
    ])
  );
  const files = guests[0].files;
  assert.ok(files.every((f) => f.key.startsWith('originals/testing/')));
  const events = [
    { event: 'begin', stopAt: 400 },
    { event: 'share', time: 100, scheduled: 100, final: true },
    { event: 'finish', started: 1 },
    ...files.map((f) => ({ event: 'state', state: 'Uploaded', file: f.id })),
  ];
  const storage = Object.fromEntries(files.map((f) => [f.id, 'ok']));
  assert.equal(report(plan, guests, events, storage, 1).status, 'inconclusive');
  for (const issue of ['missing', 'repeated', 'mismatch'])
    assert.equal(report(plan, guests, events, { ...storage, [files[0].id]: issue }, 0).status, 'fail');
  assert.equal(report(plan, guests, events, null, 0).status, 'inconclusive');
});

test('Benchmark invitations are separate from normal guest invitations', async (t) => {
  const api = 'https://example.invalid';
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false },
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(api) },
  });
  t.after(() => server.close());
  const { verifyInvite } = await server.ssrLoadModule('/web/src/features/uploads/api.ts');
  const request = t.mock.method(globalThis, 'fetch', mockService(api, 'test-bucket'));
  const verifyTesting = () => verifyInvite('test', undefined, ['testing']);
  assert.equal((await verifyTesting()).event, 'testing');
  await assert.rejects(verifyInvite('test'), /Verification unavailable/);
  for (const event of ['rehearsal', 'wedding']) {
    request.mock.mockImplementation(async () =>
      Response.json({ verified: true, event, uploadDeadline: '2099-01-01T00:00:00Z' })
    );
    await assert.rejects(verifyTesting(), /Verification unavailable/);
    assert.equal((await verifyInvite('test')).event, event);
  }
});

test('Preflight explains the shared album schedule before verifying the invitation', () => {
  const config = {
    serverTime: '2026-12-25T09:00:00Z',
    uploadDeadline: '2026-12-25T09:30:00Z',
    uploadsOpen: true,
  };
  assert.equal(scheduleProblem(config, 1185), undefined);
  assert.match(scheduleProblem({ ...config, uploadDeadline: '2026-12-25T09:10:00Z' }, 1185), /20 minutes/);
  const blocked = { ...config, uploadsOpen: false };
  assert.match(scheduleProblem({ ...blocked, status: 'closed' }, 1185), /closed/);
  assert.match(
    scheduleProblem({ ...blocked, status: 'scheduled', opensAt: '2026-12-25T09:10:00Z' }, 1185),
    /scheduled/
  );
  assert.match(scheduleProblem({ ...blocked, status: 'paused', paused: true }, 1185), /paused/);
  assert.match(scheduleProblem({ ...blocked, status: 'paused', paused: false }, 1185), /suspended/);
});

test('Photos-only album accepts 1 MB JPEGs for each workload, including an extra smoke file', () => {
  const config = {
    photosOnly: true,
    maxImageBytes: 1000000,
    maxVideoBytes: 500000000,
    acceptedContentTypes: ['image/jpeg'],
  };
  for (const [SCENARIO, GUESTS, count] of [
    ['smoke', 5, 25],
    ['smoke', 1, 6],
    ['baseline', 10, 50],
    ['capacity', 100, 500],
    ['wedding', 300, 1500],
  ]) {
    const plan = workload({ SCENARIO, GUESTS, PROFILE: 'photosonly' });
    assert.equal(plan.bytes, count * 1e6);
    assert.equal(profileProblem(plan, config), undefined);
    const files = manifest(plan, 'test', new Map([[1, { checksum: 'digest' }]])).flatMap((g) => g.files);
    assert.equal(files.length, count);
    assert.ok(
      files.every((f) => f.key.endsWith('.jpg') && f.file.type === 'image/jpeg' && f.file.size === 1000000)
    );
  }
  assert.match(
    profileProblem(workload({ SCENARIO: 'baseline' }), config),
    /5 MB.*1 MB.*video.*disabled.*PROFILE=photosonly/
  );
  assert.equal(profileProblem(workload({ SCENARIO: 'polling' }), config), undefined);
  assert.equal(profileProblem(workload({}), { ...config, maxImageBytes: 5000000 }), undefined);
});
