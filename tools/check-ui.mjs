#!/usr/bin/env node
/**
 * UI gate: the client bundle must be a deterministic TypeScript build artifact.
 * 1. snapshot the committed/working ui/client.js
 * 2. rebuild from ui/client.ts (strict; fails on any type error)
 * 3. fail if the rebuild changed the file: that means the artifact was stale or hand-edited
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const ARTIFACT = 'packages/dsh-plugin-agent-mesh/ui/client.js';
const isWindows = process.platform === 'win32';
const pnpm = isWindows ? 'pnpm.cmd' : 'pnpm';

function hashArtifact() {
  if (!existsSync(ARTIFACT)) return '<missing>';
  return createHash('sha256').update(readFileSync(ARTIFACT)).digest('hex');
}

const before = hashArtifact();
const build = spawnSync(pnpm, ['run', 'build:ui'], {
  stdio: 'inherit',
  cwd: process.cwd(),
  env: process.env,
  shell: isWindows,
  windowsHide: true,
});
if (build.status !== 0) {
  console.error('FIX: ui/client.ts must typecheck under strict mode; the bundle is generated, never hand-edited.');
  process.exitCode = 1;
} else {
  const after = hashArtifact();
  if (before !== after) {
    console.error('FIX: ui/client.js was stale or hand-edited. Commit the regenerated artifact (pnpm run build:ui).');
    process.exitCode = 1;
  } else {
    console.log('[check-ui] OK: strict types pass and the committed bundle matches a fresh build');
  }
}
