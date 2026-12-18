#!/usr/bin/env node
/**
 * UI gate: the client bundles must be deterministic esbuild artifacts of ui/src.
 * 1. snapshot the committed/working ui/client.js and ui/standalone.js
 * 2. rebuild from ui/src/index.ts (strict; fails on any type error)
 * 3. fail if the rebuild changed the file: that means the artifact was stale or hand-edited
 * 4. typecheck ui/src under strict mode (no any, no escape hatches)
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const ARTIFACTS = ['packages/dsh-plugin-agent-mesh/ui/client.js', 'packages/dsh-plugin-agent-mesh/ui/standalone.js'];
const isWindows = process.platform === 'win32';
const pnpm = isWindows ? 'pnpm.cmd' : 'pnpm';

function hashArtifact() {
  const hash = createHash('sha256');
  for (const artifact of ARTIFACTS) hash.update(existsSync(artifact) ? readFileSync(artifact) : '<missing>');
  return hash.digest('hex');
}

function runPnpm(script, fix) {
  const result = spawnSync(pnpm, ['run', script], {
    stdio: 'inherit',
    cwd: process.cwd(),
    env: process.env,
    shell: isWindows,
    windowsHide: true,
  });
  if (result.status !== 0) {
    console.error('FIX: ' + fix);
    process.exitCode = 1;
    return false;
  }
  return true;
}

const before = hashArtifact();
if (!runPnpm('build:ui', 'esbuild must bundle ui/src/index.ts into ui/client.js; fix the reported error.')) {
  process.exit(1);
}
const after = hashArtifact();
if (before !== after) {
  console.error('FIX: ui/client.js or ui/standalone.js was stale or hand-edited. Commit the regenerated artifacts (pnpm run build:ui).');
  process.exitCode = 1;
} else if (!runPnpm('typecheck:ui', 'Fix the ui/src type error: add a real type or import the backend contract; any/@ts-ignore are forbidden.')) {
  process.exitCode = 1;
} else {
  console.log('[check-ui] OK: strict types pass and the committed bundle matches a fresh build');
}
