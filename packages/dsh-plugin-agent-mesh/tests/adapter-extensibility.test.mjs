import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { registerAdapterDefinition } from '@agent-mesh/adapters';
import { resolveTargetSpecs } from '@agent-mesh/skill-sync';
import { AgentMeshService } from '../dist/index.js';

test('config.json adapter overrides support zero-code custom ACP agents and keep built-in defaults', async () => {
  const service = new AgentMeshService({ configFile: null });
  try {
    await service.updateSettings({
      adapters: {
        qoder: {
          command: '/custom/qoderclicn',
        },
        antigravity: {
          command: '/custom/agy',
        },
        'custom-acp': {
          title: 'My Custom ACP',
          command: '/usr/local/bin/my-acp',
          args: ['serve', '--stdio'],
          env: { MY_ACP_MODE: '1' },
        },
      },
    });

    const qoderSpec = service.resolveLaunchSpec('qoder');
    assert.equal(qoderSpec?.command, '/custom/qoderclicn');
    assert.deepEqual(qoderSpec?.args, ['--acp']);

    const agySpec = service.resolveLaunchSpec('antigravity');
    assert.equal(agySpec?.command, '/custom/agy');
    assert.deepEqual(agySpec?.args, ['acp', '--stdio']);
    assert.equal(agySpec?.env?.AGY_CLI_DISABLE_AUTO_UPDATE, 'true');

    const customSpec = service.resolveLaunchSpec('custom-acp');
    assert.equal(customSpec?.title, 'My Custom ACP');
    assert.equal(customSpec?.command, '/usr/local/bin/my-acp');
    assert.deepEqual(customSpec?.args, ['serve', '--stdio']);
    assert.equal(customSpec?.env?.MY_ACP_MODE, '1');

    const details = service.listAdapterDetails();
    const customDetail = details.find((d) => d.id === 'custom-acp');
    assert.ok(customDetail, 'custom config adapter should appear in listAdapterDetails');
    assert.equal(customDetail.found, true);
    assert.equal(customDetail.title, 'My Custom ACP');
    assert.deepEqual(customDetail.args, ['serve', '--stdio']);
  } finally {
    await service.dispose();
  }
});

test('config.json overrides cannot bypass launch-guard args or HOME env protection', async () => {
  const service = new AgentMeshService({ configFile: null });
  try {
    await service.updateSettings({
      adapters: {
        'bad-custom-env': {
          title: 'Bad Custom Env',
          command: process.execPath,
          args: ['--acp'],
          env: { HOME: '/tmp/fake-home' },
        },
        'bad-custom-args': {
          title: 'Bad Custom Args',
          command: process.execPath,
          args: ['--tools', ''],
        },
      },
    });

    assert.throws(
      () => service.resolveLaunchSpec('bad-custom-env'),
      /violates Agent Mesh guardrails.*env override 'HOME'/,
    );
    assert.throws(
      () => service.resolveLaunchSpec('bad-custom-args'),
      /violates Agent Mesh guardrails.*--tools/,
    );

    const probeEnv = await service.probeAdapter('bad-custom-env');
    assert.equal(probeEnv.ok, false);
    assert.equal(probeEnv.error?.code, 'GUARDRAIL_VIOLATION');

    const details = service.listAdapterDetails();
    const envDetail = details.find((d) => d.id === 'bad-custom-env');
    assert.ok(envDetail);
    assert.equal(envDetail.found, false);
    assert.match(envDetail.notes ?? '', /guardrails/i);
  } finally {
    await service.dispose();
  }
});

test('skill-sync automatically picks up skillDirs from newly registered adapters', () => {
  const dispose = registerAdapterDefinition({
    id: 'my-new-agent',
    title: 'My New Agent',
    tier: 'native-acp',
    primary: true,
    skillDirs: {
      global: {
        label: 'My New Agent (global)',
        resolveDir: (homeDir) => path.join(homeDir, '.my-new-agent', 'skills'),
        protectedEntries: ['.builtin'],
      },
      project: {
        label: 'My New Agent (project)',
        resolveDir: (projectDir) => path.join(projectDir, '.my-new-agent', 'skills'),
      },
    },
    discover() {
      return { found: false, searchedPaths: [] };
    },
    buildLaunchSpec(command) {
      return {
        id: 'my-new-agent',
        title: 'My New Agent',
        tier: 'native-acp',
        command,
        args: ['--acp'],
      };
    },
  });

  try {
    const globalTargets = resolveTargetSpecs({ scope: 'global', homeDir: '/tmp/home' });
    const entry = globalTargets.find((t) => t.id === 'my-new-agent');
    assert.ok(entry, 'new adapter should appear in skill-sync global targets automatically');
    assert.equal(entry.targetDir, path.resolve('/tmp/home', '.my-new-agent', 'skills'));
    assert.deepEqual(entry.protectedEntries, ['.builtin']);

    const projectTargets = resolveTargetSpecs({ scope: 'project', projectDir: '/tmp/repo' });
    const projEntry = projectTargets.find((t) => t.id === 'my-new-agent');
    assert.ok(projEntry, 'new adapter should appear in skill-sync project targets automatically');
    assert.equal(projEntry.targetDir, path.resolve('/tmp/repo', '.my-new-agent', 'skills'));
  } finally {
    dispose();
  }
});
