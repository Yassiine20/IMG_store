function routeMetrics(calls) {
  let failed = false;
  const routes = {};
  const seconds = {};
  for (const route of new Set(calls.map((c) => c.route))) {
    const list = calls.filter((e) => e.route === route);
    const durations = list.map((c) => c.ms).sort((a, b) => a - b);
    const pct = (q) => durations[Math.ceil(durations.length * q) - 1];
    const bins = {};
    for (const call of list) {
      const s = Math.floor(call.start / 1000);
      const bin = (bins[s] ??= { count: 0, throttled: 0 });
      bin.count++;
      if (call.status === 429) bin.throttled++;
    }
    seconds[route] = bins;
    const errors = list.filter((c) => c.status >= 500).length;
    const throttled = list.filter((c) => c.status === 429).length;
    routes[route] = {
      calls: list.length,
      peak: Math.max(...Object.values(bins).map((b) => b.count)),
      throttled,
      errors,
      median: pct(0.5),
      p95: pct(0.95),
      p99: pct(0.99),
    };
    if (errors || pct(0.5) >= 300 || pct(0.95) >= 1000 || pct(0.99) >= 2000) failed = true;
  }
  return { routes, seconds, failed };
}

export function report(plan, guests, events, storage, exit) {
  const where = (name) => events.filter((e) => e.event === name);
  const begin = where('begin')[0];
  const finish = where('finish')[0];
  const share = where('share');
  const final = share.filter((e) => e.final);
  const late = share.filter((e) => Math.abs(e.time - e.scheduled) > 1000);
  const calls = where('api').filter((e) => e.id !== undefined);
  const { routes, seconds, failed: routeFailed } = routeMetrics(calls);
  // Score the rush independently so two-hour averages cannot hide latency spikes.
  const rush =
    plan.scenario === 'wedding' && begin
      ? routeMetrics(calls.filter((e) => e.start >= begin.stopAt - 300000 && e.start < begin.stopAt))
      : undefined;
  let invalid = exit !== 0 || !finish || finish.started !== plan.count || late.length > 0;
  let failed =
    routeFailed ||
    Boolean(rush?.failed) ||
    where('pollFailure').length > 0 ||
    where('guestFailure').length > 0;
  const expected = plan.guests.filter((g) => g.sizes.length);
  if (share.length !== expected.length) failed = true;
  const states = where('state');
  const done = new Set(states.filter((e) => e.state === 'Uploaded').map((e) => e.file));
  const incomplete = [];
  const files = guests.flatMap((g) => g.files);
  let good = 0;
  for (const guest of guests) {
    let verified = 0;
    for (const item of guest.files) {
      const result = storage?.[item.id];
      if (plan.full && !result) invalid = true;
      if (plan.full && ((done.has(item.id) && result !== 'ok') || ['mismatch', 'repeated'].includes(result)))
        failed = true;
      if (done.has(item.id) && (!plan.full || result === 'ok')) verified++;
    }
    if (verified !== guest.files.length) incomplete.push(guest.id);
    good += verified;
  }
  const finalGuests = guests.filter((g) => !g.early);
  const finalFiles = finalGuests.flatMap((g) => g.files);
  const missingFinal = finalFiles.filter(
    (f) => !done.has(f.id) || (plan.full && storage?.[f.id] !== 'ok')
  ).length;
  const incompleteFinal = finalGuests.filter((g) => incomplete.includes(g.id)).length;
  if (
    missingFinal > finalFiles.length * 0.005 ||
    incompleteFinal > finalGuests.length * 0.01 ||
    files.length - good > files.length * 0.005 ||
    incomplete.length > guests.length * 0.01
  )
    failed = true;
  if (states.some((e) => e.state === 'Failed') && calls.some((c) => c.status === 429)) failed = true;
  const minutes = [0, 0, 0, 0, 0];
  if (['capacity', 'wedding'].includes(plan.scenario)) {
    for (const e of final) {
      const minute = Math.floor((e.time - begin.stopAt + 300000) / 60000);
      if (minute >= 0 && minute < 5) minutes[minute]++;
    }
    if (minutes.some((n, i) => n !== plan.groups.slice(-5)[i].n)) invalid = true;
  }
  const apiCalls = where('api');
  return {
    status: invalid ? 'inconclusive' : failed ? 'fail' : 'candidate',
    mode: plan.full ? 'full' : 'authorization only',
    shares: share.length,
    finalShares: final.length,
    minutes,
    lateStarts: late.length,
    intendedFiles: files.length,
    successful: good,
    incomplete,
    missingFinal,
    incompleteFinal,
    retries: states.filter((e) => e.state === 'Retrying').length,
    peakTransfers: finish?.peak,
    lastTransferOffsetMs: where('end').at(-1)?.time - begin?.stopAt || null,
    routes,
    rushRoutes: rush?.routes,
    seconds,
    requestIds: apiCalls.filter((e) => e.requestId).length,
  };
}
