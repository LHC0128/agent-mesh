import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentInstallError } from '@agent-mesh/adapters';
import { AdapterInstallJobs } from '../dist/adapter-install-jobs.js';
import { apiErrorResponse } from '../dist/web-errors.js';
import { buildAdapterRoutes } from '../dist/web-adapter-routes.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const plan = (adapterId) => ({
  adapterId,
  packages: ['pi-acp'],
  npm: '/fake/npm',
  args: ['install', '--global', 'pi-acp'],
  display: 'npm install --global pi-acp',
});

function fakeResponse() {
  const res = { status: 0, body: undefined };
  res.writeHead = (status) => {
    res.status = status;
    return res;
  };
  res.end = (buf) => {
    res.body = JSON.parse(String(buf));
  };
  return res;
}

test('one install at a time: the job reports progress, then its result, and a second start conflicts', async () => {
  const runs = [];
  const jobs = new AdapterInstallJobs(plan, (installPlan, options) => {
    const run = deferred();
    runs.push({ installPlan, options, run });
    return run.promise;
  });

  const started = jobs.start('pi');
  assert.equal(started.state, 'running');
  assert.equal(started.command, 'npm install --global pi-acp');
  assert.throws(() => jobs.start('codex'), (error) => apiErrorResponse(error).status === 409);

  runs[0].options.onOutput('added 12 packages\n');
  assert.equal(jobs.get('pi').output, 'added 12 packages\n');

  runs[0].run.resolve({ ok: true, exitCode: 0, timedOut: false, output: 'added 12 packages\n', durationMs: 5 });
  await runs[0].run.promise;
  await Promise.resolve();
  const done = jobs.get('pi');
  assert.equal(done.state, 'succeeded');
  assert.equal(done.exitCode, 0);
  assert.ok(done.finishedAt);

  // The slot is free again; a failed run keeps npm's own words for the panel.
  jobs.start('codex');
  runs[1].run.resolve({ ok: false, exitCode: 243, timedOut: false, output: 'npm ERR! code EACCES', durationMs: 5 });
  await runs[1].run.promise;
  await Promise.resolve();
  assert.equal(jobs.get('codex').state, 'failed');
  assert.match(jobs.get('codex').output, /EACCES/);
});

test('install planning errors map to 404 / 400, never to a started job', () => {
  const jobs = new AdapterInstallJobs((adapterId) => {
    if (adapterId === 'ghost') throw new AgentInstallError('UNKNOWN_ADAPTER', 'Unknown adapter');
    throw new AgentInstallError('NPM_NOT_FOUND', 'npm was not found');
  }, () => assert.fail('nothing may run when planning fails'));
  assert.throws(() => jobs.start('ghost'), (error) => apiErrorResponse(error).status === 404);
  assert.throws(() => jobs.start('codex'), (error) => apiErrorResponse(error).status === 400);
  assert.equal(jobs.get('codex'), undefined);
});

test('the install routes take only the adapter id from the request', async () => {
  const seen = [];
  const jobs = new AdapterInstallJobs((adapterId) => {
    seen.push(adapterId);
    return plan(adapterId);
  }, () => new Promise(() => {}));
  const routes = buildAdapterRoutes({ rediscoverAdapters: () => [] }, jobs);
  const post = routes.find((route) => route.method === 'POST' && route.path instanceof RegExp);
  const get = routes.find((route) => route.method === 'GET');
  assert.equal(post.method, 'POST');
  assert.ok(post.path.test('/agent-mesh/api/adapters/claude/install'));
  assert.ok(!post.path.test('/agent-mesh/api/adapters/claude/install/extra'));

  const missing = fakeResponse();
  assert.throws(() => get.handler({ res: missing, params: ['claude'] }), (error) => apiErrorResponse(error).status === 404);

  const accepted = fakeResponse();
  await post.handler({ res: accepted, params: ['claude'] });
  assert.equal(accepted.status, 202);
  assert.equal(accepted.body.job.state, 'running');
  assert.deepEqual(seen, ['claude']);

  const status = fakeResponse();
  await get.handler({ res: status, params: ['claude'] });
  assert.equal(status.status, 200);
  assert.equal(status.body.job.command, 'npm install --global pi-acp');
});
