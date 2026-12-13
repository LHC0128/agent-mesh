import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const packagesDir = path.join(here, '..', '..');
const packageNames = [
  'acp-core',
  'adapters',
  'dsh-plugin-agent-mesh',
  'skill-sync',
  'swarm',
  'swarm-mcp',
  'worktree-manager',
];

function manifest(name) {
  return JSON.parse(readFileSync(path.join(packagesDir, name, 'package.json'), 'utf8'));
}

test('workspace packages ship a single version', () => {
  const versions = Object.fromEntries(packageNames.map((name) => [name, manifest(name).version]));
  assert.equal(
    new Set(Object.values(versions)).size,
    1,
    'package versions drifted: ' + JSON.stringify(versions),
  );
});

test('the version reported to ACP peers comes from the manifest', async () => {
  const expected = manifest('dsh-plugin-agent-mesh').version;
  const acp = await import('@agent-mesh/acp-core');
  assert.equal(acp.AGENT_MESH_VERSION, expected);
});
