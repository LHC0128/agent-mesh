import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readCatalogEntry } from '@agent-mesh/skill-sync';
import { apply } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAcpServer = path.resolve(here, '..', '..', 'acp-core', 'tests', 'fixtures', 'fake-acp-server.mjs');
const CATALOG_ADAPTER = 'fake-skill-catalog';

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

/**
 * The catalog cache lives under the user's home. Every case points HOME/USERPROFILE/DSH_HOME at
 * a throwaway directory, so a Fake ACP run can never write into the real ~/.dsh cache.
 */
async function withCatalogHome(fn) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-catalog-home-'));
  const saved = {};
  for (const key of ['HOME', 'USERPROFILE', 'DSH_HOME']) saved[key] = process.env[key];
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.DSH_HOME = path.join(home, '.dsh');
  try {
    await fn(home);
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    await fs.rm(home, { recursive: true, force: true });
  }
}

async function createFixture(options = {}) {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-catalog-project-'));
  const { server, ctx, disposers } = createFakeWebHost();
  const service = apply(ctx, {
    configFile: null,
    customSpecs: {
      [CATALOG_ADAPTER]: {
        id: CATALOG_ADAPTER,
        title: 'Fake Skill Catalog Agent',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
        ...(options.env ? { env: options.env } : {}),
      },
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { project, server, service, disposers, baseUrl };
}

async function destroyFixture(fixture) {
  for (const dispose of fixture.disposers) await dispose();
  await fixture.service.dispose();
  await new Promise((resolve) => fixture.server.close(resolve));
  await fs.rm(fixture.project, { recursive: true, force: true });
}

async function waitForCatalog(adapterId, cwd, predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let entry = null;
  while (Date.now() < deadline) {
    entry = await readCatalogEntry(adapterId, cwd);
    if (entry && predicate(entry)) return entry;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return entry;
}

test('a probe report writes the announced commands into the catalog as expected evidence', async () => {
  await withCatalogHome(async () => {
    const fixture = await createFixture();
    try {
      const report = await fixture.service.probeAdapter(CATALOG_ADAPTER, fixture.project);
      assert.equal(report.ok, true, JSON.stringify(report.error));
      const announced = (report.availableCommands ?? []).map((command) => command.name);
      assert.ok(announced.includes('help'), JSON.stringify(announced));
      assert.ok(announced.includes('review'), JSON.stringify(announced));

      const entry = await readCatalogEntry(CATALOG_ADAPTER, fixture.project);
      assert.ok(entry, 'a probe capture must create a catalog entry');
      const help = entry.skills.find((skill) => skill.rawName === 'help');
      assert.ok(help, JSON.stringify(entry.skills));
      assert.equal(help.displayName, 'help');
      assert.equal(help.confidence, 'expected', 'probe evidence is expected, not confirmed');

      const response = await fetch(
        `${fixture.baseUrl}/agent-mesh/api/skills/catalog?adapterId=${CATALOG_ADAPTER}&cwd=${encodeURIComponent(fixture.project)}`,
      );
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.adapterId, CATALOG_ADAPTER);
      assert.equal(body.updatedAt, entry.updatedAt);
      assert.equal(body.advertisesCommands, true);
      assert.ok(body.skills.some((skill) => skill.rawName === 'help'), JSON.stringify(body.skills));
    } finally {
      await destroyFixture(fixture);
    }
  });
});

test('a live session announcement upgrades the entry to confirmed and closing keeps it', async () => {
  await withCatalogHome(async () => {
    const fixture = await createFixture();
    try {
      const view = await fixture.service.spawnSession({
        adapterId: CATALOG_ADAPTER,
        cwd: fixture.project,
        permissionPolicy: 'deny_all',
      });
      const isConfirmed = (entry) =>
        entry.skills.some((skill) => skill.rawName === 'help' && skill.confidence === 'confirmed');
      const entry = await waitForCatalog(CATALOG_ADAPTER, fixture.project, isConfirmed);
      assert.ok(entry && isConfirmed(entry), JSON.stringify(entry));

      await fixture.service.closeSession(view.session.id);
      const afterClose = await readCatalogEntry(CATALOG_ADAPTER, fixture.project);
      assert.ok(
        afterClose && isConfirmed(afterClose),
        'closing the session must keep the cached announcement',
      );
    } finally {
      await destroyFixture(fixture);
    }
  });
});

test('GET without a cache returns an empty list and dsh declares no command announces', async () => {
  await withCatalogHome(async (home) => {
    const methodLog = path.join(home, 'fake-acp-methods.log');
    const fixture = await createFixture({ env: { FAKE_ACP_METHOD_LOG: methodLog } });
    try {
      const response = await fetch(
        `${fixture.baseUrl}/agent-mesh/api/skills/catalog?adapterId=dsh&cwd=${encodeURIComponent(fixture.project)}`,
      );
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.adapterId, 'dsh');
      assert.equal(body.updatedAt, null);
      assert.deepEqual(body.skills, []);
      assert.equal(body.advertisesCommands, false, 'dsh was measured announcing zero commands');
      await assert.rejects(
        () => fs.access(methodLog),
        /ENOENT/,
        'a catalog read must not spawn an agent process',
      );

      const unknown = await fetch(
        `${fixture.baseUrl}/agent-mesh/api/skills/catalog?adapterId=not-a-real-adapter&cwd=${encodeURIComponent(fixture.project)}`,
      );
      assert.equal(unknown.status, 200);
      assert.equal(
        (await unknown.json()).advertisesCommands,
        true,
        'an adapter that was never measured defaults to true',
      );

      const missing = await fetch(`${fixture.baseUrl}/agent-mesh/api/skills/catalog?adapterId=dsh`);
      assert.equal(missing.status, 400);
      assert.match((await missing.json()).error, /cwd/);
    } finally {
      await destroyFixture(fixture);
    }
  });
});

test('POST refresh delegates to the catalog engine and returns the catalog payload', async () => {
  await withCatalogHome(async () => {
    const fixture = await createFixture();
    try {
      const skillDir = path.join(fixture.project, '.agents', 'skills', 'scanned-skill');
      await fs.mkdir(skillDir, { recursive: true });
      await fs.writeFile(
        path.join(skillDir, 'SKILL.md'),
        ['---', 'name: scanned-skill', 'description: Scanned by the catalog engine', '---', '', '# scanned-skill', ''].join('\n'),
        'utf8',
      );
      const response = await fetch(`${fixture.baseUrl}/agent-mesh/api/skills/catalog/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ adapterId: 'dsh', cwd: fixture.project }),
      });
      const rawBody = await response.text();
      assert.equal(response.status, 200, rawBody);
      const body = JSON.parse(rawBody);
      assert.equal(body.adapterId, 'dsh');
      assert.equal(body.advertisesCommands, false);
      assert.ok(Array.isArray(body.skills));
      assert.equal(typeof body.updatedAt, 'string', JSON.stringify(body));

      const missing = await fetch(`${fixture.baseUrl}/agent-mesh/api/skills/catalog/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ adapterId: 'dsh' }),
      });
      assert.equal(missing.status, 400);
    } finally {
      await destroyFixture(fixture);
    }
  });
});

test('POST refresh with probe:true captures native commands and inputHints', async () => {
  await withCatalogHome(async () => {
    const fixture = await createFixture({ env: { FAKE_ACP_COMMAND_HINTS: '1' } });
    try {
      const response = await fetch(`${fixture.baseUrl}/agent-mesh/api/skills/catalog/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ adapterId: CATALOG_ADAPTER, cwd: fixture.project, probe: true }),
      });
      assert.equal(response.status, 200);
      const body = await response.json();
      const help = body.skills.find((s) => s.rawName === 'help');
      const dollar = body.skills.find((s) => s.rawName === '$fake-skill');
      assert.equal(help?.inputHint, '[topic]');
      assert.equal(dollar?.kind, 'skill');
    } finally {
      await destroyFixture(fixture);
    }
  });
});
