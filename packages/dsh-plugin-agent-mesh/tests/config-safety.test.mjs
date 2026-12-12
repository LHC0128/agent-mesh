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

test('project file listing supplied by tools/HTTP is confined to allowed roots', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-project-confinement-'));
  const service = new AgentMeshService({ configFile: path.join(dir, 'config.json') });
  try {
    // Allowed: a directory inside the temp dir.
    const allowedDir = path.join(dir, 'project');
    await fs.mkdir(allowedDir, { recursive: true });
    await fs.writeFile(path.join(allowedDir, 'hello.txt'), 'hi', 'utf8');
    const listing = await service.listProjectFiles(allowedDir);
    assert.ok(listing.files.some((entry) => entry.path === 'hello.txt'));

    // Rejected: an arbitrary path outside every allowed root.
    const outside = os.homedir();
    await assert.rejects(() => service.listProjectFiles(outside), /allowed roots/i);
  } finally {
    await service.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
