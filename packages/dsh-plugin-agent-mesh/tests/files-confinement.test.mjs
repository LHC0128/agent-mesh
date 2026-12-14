import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { apply } from '../dist/index.js';

function createFakeWebHost() {
  const exact = new Map();
  const prefixes = new Map();
  const disposers = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const exactRoute = exact.get(url.pathname);
    if (exactRoute) {
      await exactRoute.handler(req, res);
      return;
    }
    for (const [prefix, route] of prefixes) {
      if (url.pathname.startsWith(prefix)) {
        await route.handler(req, res);
        return;
      }
    }
    res.writeHead(404).end('not found');
  });

  const webServer = {
    register(route) {
      const table = route.kind === 'exact' ? exact : prefixes;
      table.set(route.path, route);
      return () => table.delete(route.path);
    },
  };

  const ctx = {
    webServer,
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) cb({ webServer, on: ctx.on });
      return () => {};
    },
  };

  return { server, ctx, disposers };
}

/** A path that exists but must never be browsable: the filesystem root outside the temp dir. */
function outsideRoot() {
  return path.parse(os.tmpdir()).root;
}

test('/api/files confines caller-supplied cwd to allowed roots', async () => {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-files-project-'));
  await fs.writeFile(path.join(project, 'hello.txt'), 'hello\n', 'utf8');
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, { configFile: null });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Legal: a temp-dir project is one of the allowed roots, so listing still works.
    const allowed = await fetch(
      `${baseUrl}/agent-mesh/api/files?cwd=${encodeURIComponent(project)}`,
    );
    assert.equal(allowed.status, 200);
    const allowedBody = await allowed.json();
    assert.ok(
      allowedBody.files.some((file) => file.path === 'hello.txt'),
      JSON.stringify(allowedBody),
    );

    // The service method itself is confined, not only the HTTP route.
    const direct = await service.listProjectFiles(project);
    assert.ok(direct.files.some((file) => file.path === 'hello.txt'));

    // Negative: a cwd outside every allowed root is a 400 with repair guidance, not a scan.
    const outside = outsideRoot();
    const rejected = await fetch(`${baseUrl}/agent-mesh/api/files?cwd=${encodeURIComponent(outside)}`);
    assert.equal(rejected.status, 400);
    const rejectedBody = await rejected.json();
    assert.match(rejectedBody.error, /outside the allowed roots/);
    assert.match(rejectedBody.error, /temp dir/);
    assert.match(rejectedBody.error, /Spawn a session in that project/);

    await assert.rejects(
      () => service.listProjectFiles(outside),
      /outside the allowed roots/,
      'service.listProjectFiles must enforce the same allowlist',
    );

    // Negative: a missing cwd stays a clear 400.
    const missing = await fetch(`${baseUrl}/agent-mesh/api/files`);
    assert.equal(missing.status, 400);
    assert.match((await missing.json()).error, /cwd/);

    // Bound workspace cwd: a DSH conversation bound to an arbitrary project folder (outside temp dir,
    // before its first ACP session spawns) is allowed, while broad roots (filesystem/home root) stay blocked.
    const boundProject = path.join(os.homedir(), `.agent-mesh-test-bound-${Date.now()}`);
    await fs.mkdir(boundProject, { recursive: true });
    try {
      await fs.writeFile(path.join(boundProject, 'bound.txt'), 'ok\n', 'utf8');
      await service.upsertBinding('dsh-bound-1', { adapterId: 'dsh', cwd: boundProject });
      const boundRes = await fetch(
        `${baseUrl}/agent-mesh/api/files?cwd=${encodeURIComponent(boundProject)}`,
      );
      assert.equal(boundRes.status, 200);
      const boundBody = await boundRes.json();
      assert.ok(
        boundBody.files.some((file) => file.path === 'bound.txt'),
        JSON.stringify(boundBody),
      );

      // Even if a binding records a broad root (filesystem root or home directory), it is never allowed.
      await service.upsertBinding('dsh-broad-root', { adapterId: 'dsh', cwd: outside });
      const broadRootRes = await fetch(
        `${baseUrl}/agent-mesh/api/files?cwd=${encodeURIComponent(outside)}`,
      );
      assert.equal(broadRootRes.status, 400);
      await service.upsertBinding('dsh-home-root', { adapterId: 'dsh', cwd: os.homedir() });
      const homeRootRes = await fetch(
        `${baseUrl}/agent-mesh/api/files?cwd=${encodeURIComponent(os.homedir())}`,
      );
      assert.equal(homeRootRes.status, 400);
    } finally {
      await fs.rm(boundProject, { recursive: true, force: true }).catch(() => {});
    }
  } finally {
    for (const dispose of disposers) await dispose();
    await service.dispose().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(project, { recursive: true, force: true }).catch(() => {});
  }
});
