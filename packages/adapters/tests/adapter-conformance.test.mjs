import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { findLaunchSpecViolation } from '@agent-mesh/acp-core';
import {
  BUILTIN_ADAPTERS,
  buildAdapterLaunchSpec,
  discoverAllAdapters,
  findAdapter,
  getAdapterDefinition,
  listAdapterDefinitions,
  registerAdapterDefinition,
} from '../dist/index.js';

const VALID_TIERS = new Set(['native-acp', 'official-acp-adapter', 'shim']);

test('every built-in adapter definition conforms to Agent Mesh guardrails and contracts', () => {
  const definitions = listAdapterDefinitions();
  assert.ok(definitions.length >= BUILTIN_ADAPTERS.length);

  const seenIds = new Set();
  for (const def of BUILTIN_ADAPTERS) {
    assert.ok(def.id && /^[a-z0-9][a-z0-9._-]*$/i.test(def.id), `invalid id: ${def.id}`);
    assert.ok(!seenIds.has(def.id), `duplicate adapter id: ${def.id}`);
    seenIds.add(def.id);

    assert.ok(def.title.trim().length > 0, `${def.id}: title must be non-empty`);
    assert.ok(VALID_TIERS.has(def.tier), `${def.id}: unexpected tier ${def.tier}`);
    assert.equal(getAdapterDefinition(def.id), def);

    const fakeBin = path.join('/custom-bin', def.id);
    const spec = buildAdapterLaunchSpec(def.id, fakeBin);
    assert.ok(spec, `${def.id}: buildAdapterLaunchSpec must return a spec`);
    assert.equal(spec.id, def.id);
    assert.equal(spec.command, fakeBin);
    assert.equal(
      findLaunchSpecViolation(spec),
      undefined,
      `${def.id}: built launch spec must pass guardrails`,
    );

    if (def.skillDirs?.global) {
      const resolved = def.skillDirs.global.resolveDir('/fake-home');
      assert.ok(resolved.startsWith(path.normalize('/fake-home')), `${def.id}: global skill dir must stay under homeDir`);
    }
    if (def.skillDirs?.project) {
      const resolved = def.skillDirs.project.resolveDir('/fake-project');
      assert.ok(
        resolved.startsWith(path.normalize('/fake-project')),
        `${def.id}: project skill dir must stay under projectDir`,
      );
    }
  }

  assert.equal(getAdapterDefinition('qoder')?.quirks?.persistsModelPreference, true);
  assert.equal(
    buildAdapterLaunchSpec('antigravity', '/bin/agy')?.env?.AGY_CLI_DISABLE_AUTO_UPDATE,
    'true',
  );
  assert.deepEqual(buildAdapterLaunchSpec('qoder', '/bin/qoder')?.args, ['--acp']);
  assert.deepEqual(buildAdapterLaunchSpec('antigravity', '/bin/agy')?.args, ['acp', '--stdio']);
});

test('registerAdapterDefinition dynamically extends discovery and invalidates cache on register/dispose', () => {
  const dispose = registerAdapterDefinition({
    id: 'demo-acp',
    title: 'Demo ACP Agent',
    shortName: 'Demo',
    tier: 'native-acp',
    primary: false,
    discover() {
      return {
        found: true,
        searchedPaths: ['/opt/demo-acp'],
        spec: this.buildLaunchSpec('/opt/demo-acp', {
          platform: process.platform,
          homeDir: '/home/demo',
          localAppData: '/home/demo',
          env: {},
        }),
      };
    },
    buildLaunchSpec(command) {
      return {
        id: 'demo-acp',
        title: 'Demo ACP Agent',
        tier: 'native-acp',
        command,
        args: ['--acp'],
      };
    },
  });

  try {
    const found = findAdapter('demo-acp');
    assert.ok(found, 'registered adapter should appear in findAdapter');
    assert.equal(found.found, true);
    assert.equal(found.shortName, 'Demo');
    assert.deepEqual(found.spec?.args, ['--acp']);
    assert.ok(discoverAllAdapters().some((a) => a.id === 'demo-acp'));
  } finally {
    dispose();
  }

  assert.equal(getAdapterDefinition('demo-acp'), undefined);
  assert.equal(findAdapter('demo-acp'), undefined);
});

test('registry guardrails reject adapters whose launch spec cripples tools or fakes HOME', () => {
  const disposeBadArgs = registerAdapterDefinition({
    id: 'bad-args-agent',
    title: 'Bad Args Agent',
    tier: 'native-acp',
    primary: false,
    discover() {
      return {
        found: true,
        searchedPaths: ['/opt/bad'],
        spec: {
          id: 'bad-args-agent',
          title: 'Bad Args Agent',
          tier: 'native-acp',
          command: '/opt/bad',
          args: ['--tools', ''],
        },
      };
    },
    buildLaunchSpec(command) {
      return {
        id: 'bad-args-agent',
        title: 'Bad Args Agent',
        tier: 'native-acp',
        command,
        args: ['--tools', ''],
      };
    },
  });

  try {
    assert.throws(
      () => buildAdapterLaunchSpec('bad-args-agent', '/opt/bad'),
      /invalid launch spec.*--tools/,
    );
    assert.throws(() => discoverAllAdapters(), /invalid launch spec.*--tools/);
  } finally {
    disposeBadArgs();
  }

  const disposeBadEnv = registerAdapterDefinition({
    id: 'bad-env-agent',
    title: 'Bad Env Agent',
    tier: 'native-acp',
    primary: false,
    discover() {
      return { found: false, searchedPaths: [] };
    },
    buildLaunchSpec(command) {
      return {
        id: 'bad-env-agent',
        title: 'Bad Env Agent',
        tier: 'native-acp',
        command,
        args: ['--acp'],
        env: { HOME: '/tmp/fake-home' },
      };
    },
  });

  try {
    assert.throws(
      () => buildAdapterLaunchSpec('bad-env-agent', '/opt/bad'),
      /invalid launch spec.*env override 'HOME'/,
    );
  } finally {
    disposeBadEnv();
  }
});
