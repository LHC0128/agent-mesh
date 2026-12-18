#!/usr/bin/env node
/**
 * Points git at the repo's .githooks (pre-commit guardrails + commit-msg gate). Idempotent; runs
 * from `pnpm install` (prepare) and at the start of `pnpm check`, so a checkout never commits
 * without the gates. Leaves a hooksPath the user set to something else untouched, but says so.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HOOKS = '.githooks';

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
}

export function installHooks(cwd) {
  if (!fs.existsSync(path.join(cwd, HOOKS))) return { status: 'no-hooks-dir' };
  const top = git(['rev-parse', '--show-toplevel']);
  if (top.status !== 0) return { status: 'not-a-repo' };
  const current = git(['config', '--get', 'core.hooksPath']).stdout.trim();
  if (current === HOOKS) return { status: 'ok' };
  if (current) return { status: 'custom', current };
  const set = git(['config', 'core.hooksPath', HOOKS]);
  return set.status === 0 ? { status: 'installed' } : { status: 'failed', detail: set.stderr.trim() };
}

const result = installHooks(process.cwd());
if (result.status === 'installed') console.log('[hooks] core.hooksPath -> ' + HOOKS + ' (pre-commit + commit-msg gates active)');
else if (result.status === 'custom') {
  console.warn('[hooks] core.hooksPath is ' + JSON.stringify(result.current) + ', not ' + HOOKS + ': the repo gates do not run on commit.');
} else if (result.status === 'failed') console.warn('[hooks] could not set core.hooksPath: ' + result.detail);
