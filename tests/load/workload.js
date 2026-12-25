import { createHash, randomUUID } from 'node:crypto';

export const digest = (data, encoding = 'hex') => createHash('sha256').update(data).digest(encoding);

export function workload(env) {
  const { SCENARIO = 'smoke', MODE = 'api', PROFILE = 'photo' } = env;
  const full = MODE === 'full';
  const idle = Number(env.IDLE || 0);
  const poll = Number(env.POLL || 60);
  const count = Number(
    env.GUESTS || { smoke: 5, baseline: 50, capacity: 100, burst: 100, polling: 200, wedding: 300 }[SCENARIO]
  );
  const allowed = {
    smoke: [5, 1],
    baseline: [10, 50],
    capacity: [25, 50, 100, 150, 200, 300],
    burst: [25, 50, 100],
    polling: [50, 100, 150, 200, 250, 300],
    wedding: [300],
  };
  if (
    !Object.hasOwn(allowed, SCENARIO) ||
    !allowed[SCENARIO].includes(count) ||
    !['api', 'full'].includes(MODE) ||
    !['photo', 'video', 'photosonly'].includes(PROFILE) ||
    ![30, 60, 90].includes(poll) ||
    ![0, 200].includes(idle) ||
    (idle && !['capacity', 'wedding'].includes(SCENARIO)) ||
    (full && !['wedding', 'smoke'].includes(SCENARIO)) ||
    (env.SYNC && !(SCENARIO === 'burst' && count === 100 && env.SYNC === 'yes'))
  )
    throw Error('Invalid benchmark combination');
  const groups = [];
  const guests = [];
  const wedding = SCENARIO === 'wedding';
  const duration = {
    smoke: 60,
    baseline: count === 10 ? 120 : 300,
    capacity: 300,
    polling: 300,
    burst: 120,
    wedding: 7200,
  }[SCENARIO];
  function group(n, start, seconds, early = false) {
    const offset = guests.length;
    groups.push({ offset, n, start, seconds });
    for (let j = 0; j < n; j++) {
      const id = guests.length;
      const scan = start + (seconds * j) / n;
      const share = SCENARIO === 'burst' ? (env.SYNC ? 30 : scan + 10 + ((id * 19) % 51)) : scan + 25.5;
      const extra = SCENARIO === 'smoke' ? count === 1 : id % (PROFILE === 'photo' ? 5 : 2) === 0;
      const sizes = [];
      if (SCENARIO !== 'polling') {
        if (PROFILE === 'photosonly')
          sizes.push(...Array(SCENARIO === 'smoke' && count === 1 ? 6 : 5).fill(1));
        else {
          sizes.push(5, 5, 5, 5, 5);
          if (extra) sizes.push(PROFILE === 'photo' ? 50 : 100);
        }
      }
      guests.push({ id, scan, share, early, sizes });
    }
  }
  if (wedding)
    for (const start of [0, 1800, 3600, 5400]) group(50, start, start === 5400 ? 1500 : 1800, true);
  if (wedding || SCENARIO === 'capacity') {
    const total = wedding ? 100 : count;
    let previous = 0;
    [10, 25, 45, 70, 100].forEach((percent, i) => {
      const end = Math.round((total * percent) / 100);
      group(end - previous, (wedding ? 6900 : 0) + 60 * i, 60);
      previous = end;
    });
  } else group(count, 0, SCENARIO === 'burst' ? 10 : SCENARIO === 'polling' ? 1 : duration);
  const bytes = guests.reduce((sum, g) => sum + g.sizes.reduce((a, b) => a + b, 0), 0) * 1e6;
  return {
    scenario: SCENARIO,
    profile: PROFILE,
    full,
    idle,
    poll,
    count,
    groups,
    guests,
    bytes,
    duration: duration + 25,
  };
}

// Each fixture size has one file type across all profiles.
export const contentType = (mb) => ([1, 5].includes(mb) ? 'image/jpeg' : 'video/mp4');

export function profileProblem(plan, config) {
  const problems = [];
  for (const mb of new Set(plan.guests.flatMap((g) => g.sizes))) {
    const type = contentType(mb);
    const video = type === 'video/mp4';
    const limit = video ? config.maxVideoBytes : config.maxImageBytes;
    if ((video && config.photosOnly) || !config.acceptedContentTypes.includes(type))
      problems.push(type + ' is disabled');
    else if (mb * 1e6 > limit)
      problems.push(mb + ' MB ' + type + ' exceeds the ' + limit / 1e6 + ' MB limit');
  }
  if (problems.length) {
    const alternative =
      config.maxImageBytes >= 1e6 &&
      config.acceptedContentTypes.includes('image/jpeg') &&
      plan.profile !== 'photosonly'
        ? ' Use --env PROFILE=photosonly for 1 MB JPEGs.'
        : '';
    return problems.join('. ') + '.' + alternative;
  }
}

export function manifest(plan, run, buffers) {
  return plan.guests.map((g) => {
    const senderName = 'Guest ' + g.id + ' ' + run;
    const message = g.id % 2 ? '' : 'Congratulations! 💛';
    const files = g.sizes.map((mb, index) => {
      const id = randomUUID();
      const checksum = buffers.get(mb).checksum;
      const ext = contentType(mb) === 'image/jpeg' ? 'jpg' : 'mp4';
      return {
        id,
        mb,
        checksum,
        key: 'originals/testing/' + digest(id + ':' + checksum) + '.' + ext,
        file: {
          name: g.id + '-' + index + '.' + ext,
          type: contentType(mb),
          size: mb * 1e6,
        },
      };
    });
    return { ...g, senderName, message, files };
  });
}

export function checkTarget(target, account) {
  const bucket = 'wedding-qr-album-test-' + account + '-uploads';
  if (!/^\d{12}$/.test(account)) throw Error('PERF_ACCOUNT must be the 12-digit AWS account ID.');
  if (!/^[a-z0-9]{10}$/.test(target.api))
    throw Error(
      'PERF_API_ID must be the 10-character API ID. Copy only the part between https:// and .execute-api in the config URL.'
    );
  if (target.account !== account || target.bucket !== bucket || target.table !== 'wedding-album-settings')
    throw Error('Unexpected album account, bucket or settings table.');
  return 'https://' + target.api + '.execute-api.eu-west-3.amazonaws.com';
}

export function checkForm(result, item, bucket, index) {
  const form = result.upload;
  if (
    result.status !== 'authorized' ||
    result.uploadId !== item.id ||
    result.index !== index ||
    form?.url !== 'https://' + bucket + '.s3.eu-west-3.amazonaws.com/' ||
    form.fields?.key !== item.key ||
    form.fields['x-amz-checksum-sha256'] !== item.checksum ||
    !Number.isFinite(Date.parse(form.expiresAt))
  )
    throw Error('Unexpected upload form');
}

export function scheduleProblem(config, seconds) {
  if (!config.uploadsOpen) {
    if (config.status === 'closed')
      return 'Album closed at ' + config.uploadDeadline + '. Check /admin → Settings.';
    if (config.status === 'scheduled')
      return 'Album scheduled to open at ' + config.opensAt + '. Check /admin → Settings.';
    if (config.status === 'paused')
      return config.paused
        ? 'Uploads are paused. Check /admin → Settings.'
        : 'Uploads are suspended by the infrastructure configuration. Check uploads_enabled.';
    return 'Uploads are unavailable. Check /admin → Settings.';
  }
  const remaining = Date.parse(config.uploadDeadline) - Date.parse(config.serverTime);
  if (!Number.isFinite(remaining)) return 'Invalid album clock or deadline.';
  if (remaining < seconds * 1000)
    return 'The album needs at least ' + Math.ceil(seconds / 60) + ' minutes remaining for this run.';
}
