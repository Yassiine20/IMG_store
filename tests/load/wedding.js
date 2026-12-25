// k6 owns the open arrival schedule. Only the local worker knows the invitation.
import http from 'k6/http';
import exec from 'k6/execution';
const groups = JSON.parse(__ENV.GROUPS);
export const options = {
  scenarios: Object.fromEntries(
    groups.map(({ n, start, seconds }, i) => [
      'g' + i,
      {
        executor: 'constant-arrival-rate',
        rate: n,
        timeUnit: seconds + 's',
        duration: seconds * 1000 - 1 + 'ms',
        startTime: start + 's',
        preAllocatedVUs: Math.min(n, Math.ceil((n * 90) / seconds) + 2),
        maxVUs: n,
        gracefulStop: '18m',
      },
    ])
  ),
  thresholds: { dropped_iterations: ['count==0'], http_req_failed: ['rate==0'] },
  maxRedirects: 0,
};
export default function () {
  const group = groups[Number(exec.scenario.name.slice(1))];
  if (exec.scenario.iterationInTest >= group.n) return;
  const id = group.offset + exec.scenario.iterationInTest;
  const response = http.post('http://127.0.0.1:' + __ENV.PORT + '/' + id, null, {
    headers: { Authorization: __ENV.KEY },
    timeout: '18m',
  });
  if (response.status !== 204) exec.test.abort('Local workload delivery failed');
}
