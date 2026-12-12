import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentMeshService, loadBindingsSync, loadSettingsSync } from '../dist/index.js';

test('a corrupt config file is quarantined instead of silently overwritten', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-config-safety-'));
  try {
    const configFile = path.join(dir, 'config.json');
    await fs.writeFile(configFile, '{ this is not json', 'utf8');

    const settings = loadSettingsSync(configFile);
    assert.equal(settings.defaultPermissionPolicy, 'ask_user', 'falls back to safe defaults');

    const entries = await fs.readdir(dir);
    const backupName = entries.find((name) => name.startsWith('config.json.corrupt-'));
    assert.ok(backupName, 'the unreadable file must be kept for recovery, not deleted');
    assert.equal(
      await fs.readFile(path.join(dir, backupName), 'utf8'),
      '{ this is not json',
      'quarantine preserves the original bytes',
    );
    await assert.rejects(() => fs.stat(configFile), /ENOENT/, 'the corrupt path is free for a clean rewrite');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a corrupt bindings file is quarantined and treated as empty', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-bindings-safety-'));
  try {
    const configFile = path.join(dir, 'config.json');
    await fs.writeFile(path.join(dir, 'bindings.json'), 'not-json', 'utf8');
    const bindings = loadBindingsSync(configFile);
    assert.deepEqual(bindings, {});
    const entries = await fs.readdir(dir);
    assert.ok(entries.some((name) => name.startsWith('bindings.json.corrupt-')));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('board files supplied by tools/HTTP are confined to allowed roots', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-board-confinement-'));
  const service = new AgentMeshService({ configFile: path.join(dir, 'config.json') });
  try {
    // Allowed: the temp dir (where managed boards live by default).
    const allowed = path.join(os.tmpdir(), 'agent-mesh-boards', 'board-allowed.json');
    const board = await service.readCollabBoard(allowed);
    assert.ok(board && typeof board === 'object', 'temp-dir boards are accepted');

    // Rejected: an arbitrary path outside every allowed root.
    const outside = path.join(os.homedir(), 'agent-mesh-escape-board.json');
    await assert.rejects(() => service.readCollabBoard(outside), /allowed roots/i);
  } finally {
    await service.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
