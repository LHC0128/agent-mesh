import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { findLaunchSpecViolation } from '@agent-mesh/acp-core';
import { CLAUDE_ACP_SPEC } from '../dist/agents/claude.js';
import { CODEX_ACP_SPEC } from '../dist/agents/codex.js';
import { defineOfficialAcpAdapter } from '../dist/agents/official-acp.js';
import {
  BUILTIN_ADAPTERS,
  buildAdapterLaunchSpec,
  claudeAdapter,
  codexAdapter,
  discoverAdapter,
  discoverAllAdapters,
  findAdapter,
  getAdapterDefinition,
  globalBinDirs,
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
  assert.deepEqual(buildAdapterLaunchSpec('minimax', '/bin/mcode')?.args, ['acp']);
  assert.deepEqual(buildAdapterLaunchSpec('opencode', '/bin/opencode')?.args, ['acp']);
  assert.deepEqual(buildAdapterLaunchSpec('pi', '/bin/pi-acp')?.args, []);
  // OpenCode speaks ACP itself; pi needs the separate pi-acp bridge, so only pi is labelled as
  // a missing adapter in the UI.
  assert.equal(getAdapterDefinition('opencode')?.tier, 'native-acp');
  assert.equal(getAdapterDefinition('pi')?.tier, 'official-acp-adapter');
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

const OFFICIAL_ACP_HOME = '/fake-home';
const OFFICIAL_ACP_LOCAL_APP_DATA = '/fake-local';
const OFFICIAL_ACP_APP_DATA = '/fake-appdata';

function officialAcpContext(platform) {
  return {
    platform,
    homeDir: OFFICIAL_ACP_HOME,
    localAppData: OFFICIAL_ACP_LOCAL_APP_DATA,
    env: { PATH: '', APPDATA: OFFICIAL_ACP_APP_DATA },
  };
}

/** PATH is empty here, so the order is: the adapter's own extra locations, then every global bin dir. */
function expectedWindowsPaths(expected) {
  const stem = expected.binNames[0];
  return [
    ...expected.win32Extra.map((relativePath) =>
      path.join(OFFICIAL_ACP_HOME, ...relativePath.split('/')),
    ),
    ...globalBinDirs(officialAcpContext('win32')).flatMap((dir) => [
      path.join(dir, `${stem}.exe`),
      path.join(dir, `${stem}.cmd`),
    ]),
  ];
}

function expectedPosixPaths(expected) {
  const stem = expected.binNames[0];
  return [
    ...expected.posixExtra.map((relativePath) =>
      path.join(OFFICIAL_ACP_HOME, ...relativePath.split('/')),
    ),
    ...globalBinDirs(officialAcpContext('linux')).map((dir) => path.join(dir, stem)),
  ];
}

const OFFICIAL_ACP_EXPECTED = {
  codex: {
    title: 'Codex (codex-acp)',
    shortName: 'Codex',
    binNames: ['codex-acp'],
    args: [],
    missingNote: '需要安装官方 ACP 适配器 @agentclientprotocol/codex-acp（提供 codex-acp）。',
    readyNote:
      'Official ACP adapter (@agentclientprotocol/codex-acp); uses real HOME and native Codex config.',
    win32Extra: ['.cargo/bin/codex-acp.exe'],
    posixExtra: ['.cargo/bin/codex-acp'],
    skillDirs: {
      global: {
        label: 'Codex (global)',
        dir: path.join(OFFICIAL_ACP_HOME, '.codex', 'skills'),
        optional: true,
        protectedEntries: ['.system'],
        notes: 'Preserves built-in .system directory.',
      },
    },
  },
  claude: {
    title: 'Claude Code (claude-agent-acp)',
    shortName: 'Claude Code',
    binNames: ['claude-agent-acp'],
    args: [],
    missingNote:
      '需要安装官方 ACP 适配器 @agentclientprotocol/claude-agent-acp（提供 claude-agent-acp）。',
    readyNote:
      'Official ACP adapter (@agentclientprotocol/claude-agent-acp); uses real HOME and native Claude Code config.',
    win32Extra: [],
    posixExtra: [],
    skillDirs: {
      global: {
        label: 'Claude Code (global)',
        dir: path.join(OFFICIAL_ACP_HOME, '.claude', 'skills'),
        optional: true,
        protectedEntries: [],
      },
      project: {
        label: 'Claude Code (project)',
        dir: path.join('/fake-project', '.claude', 'skills'),
        optional: true,
        protectedEntries: [],
      },
    },
  },
};

test('official ACP adapters stay one declarative spec table: codex/claude are factory(spec) output', () => {
  const cases = [
    { id: 'codex', adapter: codexAdapter, spec: CODEX_ACP_SPEC, expected: OFFICIAL_ACP_EXPECTED.codex },
    { id: 'claude', adapter: claudeAdapter, spec: CLAUDE_ACP_SPEC, expected: OFFICIAL_ACP_EXPECTED.claude },
  ];
  const win32 = officialAcpContext('win32');
  const posix = officialAcpContext('linux');

  for (const { id, adapter, spec, expected } of cases) {
    const command = path.join('/custom-bin', id);
    const rebuilt = defineOfficialAcpAdapter(spec);
    assert.equal(adapter.tier, 'official-acp-adapter');
    assert.equal(adapter.primary, false);

    for (const ctx of [win32, posix]) {
      assert.deepEqual(
        discoverAdapter(adapter, ctx),
        discoverAdapter(rebuilt, ctx),
        `${id}: discovery on ${ctx.platform} must be the shared factory output`,
      );
    }
    assert.deepEqual(
      adapter.buildLaunchSpec(command, win32),
      rebuilt.buildLaunchSpec(command, win32),
      `${id}: launch spec must be the shared factory output`,
    );

    // The spec table is the single source; a silent per-adapter edit fails here.
    assert.deepEqual(spec.binNames, expected.binNames);
    assert.deepEqual(spec.args, expected.args);
    assert.equal(spec.title, expected.title);
    assert.equal(spec.shortName, expected.shortName);
    assert.equal(spec.missingNote, expected.missingNote);
    assert.equal(spec.readyNote, expected.readyNote);
    assert.deepEqual([...(spec.extraHomeCandidates?.win32 ?? [])], expected.win32Extra);
    assert.deepEqual([...(spec.extraHomeCandidates?.posix ?? [])], expected.posixExtra);

    const launch = adapter.buildLaunchSpec(command, win32);
    assert.equal(launch.title, expected.title);
    assert.deepEqual(launch.args, expected.args);
    assert.equal(launch.notes, expected.readyNote);
    assert.equal(launch.env, undefined);

    const win32Discovery = discoverAdapter(adapter, win32);
    assert.equal(win32Discovery.found, false);
    assert.equal(win32Discovery.notes, expected.missingNote);
    assert.deepEqual(win32Discovery.searchedPaths, expectedWindowsPaths(expected));

    const posixDiscovery = discoverAdapter(adapter, posix);
    assert.equal(posixDiscovery.found, false);
    assert.equal(posixDiscovery.notes, expected.missingNote);
    assert.deepEqual(posixDiscovery.searchedPaths, expectedPosixPaths(expected));

    assert.deepEqual(
      Object.keys(adapter.skillDirs ?? {}).sort(),
      Object.keys(expected.skillDirs).sort(),
    );
    for (const [scope, dirEntry] of Object.entries(expected.skillDirs)) {
      const actual = adapter.skillDirs?.[scope];
      assert.ok(actual, `${id}: missing ${scope} skill dir`);
      assert.equal(actual.label, dirEntry.label);
      assert.equal(actual.optional, dirEntry.optional);
      assert.deepEqual(actual.protectedEntries ?? [], dirEntry.protectedEntries);
      assert.equal(actual.notes, dirEntry.notes);
      const baseDir = scope === 'project' ? '/fake-project' : OFFICIAL_ACP_HOME;
      assert.equal(actual.resolveDir(baseDir), dirEntry.dir);
    }
  }
});
