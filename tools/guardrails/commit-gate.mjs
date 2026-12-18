#!/usr/bin/env node
/**
 * Commit gate: the two rules a file scan cannot see because they are about the change itself.
 *
 *   1. A `fix:` commit must leave a regression guard behind (a test or a guardrail rule). A fix
 *      without one only repairs this instance; the next change can make the same mistake.
 *   2. Debt ratchets only go down. Raising baseline.json's budget or a size-ratchet.json ceiling
 *      (or adding a file to it) needs a human `Debt-Approved-By:` trailer in the commit message.
 *
 * Usage:
 *   node tools/guardrails/commit-gate.mjs --message-file <path>   (commit-msg hook: staged change)
 *   node tools/guardrails/commit-gate.mjs --range <base>..<head>  (CI: every commit in the range)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const BASELINE = 'tools/guardrails/baseline.json';
const SIZE_RATCHET = 'tools/guardrails/size-ratchet.json';
/** Paths that count as a regression guard for a fix. */
const GUARD_PATH_RE = /(^|\/)tests?\/|\.test\.[cm]?[jt]s$|^tools\/guardrails\/(rules|selftest)\//;
const FIX_SUBJECT_RE = /^fix(\([^)]*\))?!?:/i;
const APPROVAL_RE = /^Debt-Approved-By:\s*\S+/im;

function parse(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    return { invalid: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Pure verdict for one change. `before`/`after` hold the raw text of the two ratchet files
 * (null when absent). Returns a list of { rule, detail, fix }.
 */
export function checkChange({ message, files, before, after }) {
  const problems = [];
  const subject = String(message || '').split(/\r?\n/)[0].trim();
  if (FIX_SUBJECT_RE.test(subject) && !files.some((file) => GUARD_PATH_RE.test(file))) {
    problems.push({
      rule: 'commit/fix-needs-regression-guard',
      detail: 'fix commit "' + subject + '" changes no test and no guardrail rule',
      fix:
        'Add the test or rules/<domain>.mjs check (with its selftest proof) that fails without this fix, in the same commit. ' +
        'If the change is not a behavior fix, use another type (chore:/docs:/refactor:).',
    });
  }
  if (APPROVAL_RE.test(String(message || ''))) return problems;

  const baseBefore = parse(before[BASELINE]);
  const baseAfter = parse(after[BASELINE]);
  if (baseAfter && baseAfter.invalid) {
    problems.push({ rule: 'commit/ratchet-only-down', detail: BASELINE + ' is not valid JSON: ' + baseAfter.invalid, fix: 'Restore the file.' });
  } else if (baseBefore && !baseBefore.invalid && baseAfter) {
    for (const key of ['entries', 'occurrences']) {
      const was = baseBefore.budget ? baseBefore.budget[key] : 0;
      const now = baseAfter.budget ? baseAfter.budget[key] : 0;
      if (now > was) {
        problems.push({
          rule: 'commit/ratchet-only-down',
          detail: BASELINE + ' budget.' + key + ' raised ' + was + ' -> ' + now,
          fix: 'Fix the code instead of accepting debt. Only a maintainer may raise it, with a Debt-Approved-By: <name> trailer.',
        });
      }
    }
  }

  const sizeBefore = parse(before[SIZE_RATCHET]);
  const sizeAfter = parse(after[SIZE_RATCHET]);
  if (sizeAfter && sizeAfter.invalid) {
    problems.push({ rule: 'commit/ratchet-only-down', detail: SIZE_RATCHET + ' is not valid JSON: ' + sizeAfter.invalid, fix: 'Restore the file.' });
  } else if (sizeBefore && !sizeBefore.invalid && sizeAfter) {
    const was = sizeBefore.files || {};
    const now = sizeAfter.files || {};
    for (const rel of Object.keys(now)) {
      if (!Object.prototype.hasOwnProperty.call(was, rel)) {
        problems.push({
          rule: 'commit/ratchet-only-down',
          detail: SIZE_RATCHET + ' gained an entry for ' + rel + ' (' + now[rel] + ' lines)',
          fix: 'Split the file to fit the default limit instead of pinning it. Only a maintainer may add entries (Debt-Approved-By: trailer).',
        });
      } else if (now[rel] > was[rel]) {
        problems.push({
          rule: 'commit/ratchet-only-down',
          detail: SIZE_RATCHET + ' raised ' + rel + ' ' + was[rel] + ' -> ' + now[rel],
          fix: 'Split the file back under its ceiling. Ceilings only go down (run.mjs --tighten).',
        });
      }
    }
  }
  return problems;
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error('git ' + args.join(' ') + ' failed: ' + (result.stderr || '').trim());
  return result.stdout;
}

function showOrNull(spec) {
  const result = spawnSync('git', ['show', spec], { encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? result.stdout : null;
}

function stagedChange(messageFile) {
  const message = fs.readFileSync(messageFile, 'utf8').replace(/^#.*$/gm, '').trim();
  const files = git(['diff', '--cached', '--name-only']).split(/\r?\n/).filter(Boolean);
  const before = {};
  const after = {};
  for (const rel of [BASELINE, SIZE_RATCHET]) {
    before[rel] = showOrNull('HEAD:' + rel);
    after[rel] = showOrNull(':' + rel);
  }
  return [{ label: 'staged commit', change: { message, files, before, after } }];
}

function rangeChanges(range) {
  const shas = git(['rev-list', '--reverse', '--no-merges', range]).split(/\r?\n/).filter(Boolean);
  return shas.map((sha) => {
    const message = git(['log', '-1', '--format=%B', sha]);
    const files = git(['diff-tree', '--no-commit-id', '--name-only', '-r', sha]).split(/\r?\n/).filter(Boolean);
    const before = {};
    const after = {};
    for (const rel of [BASELINE, SIZE_RATCHET]) {
      before[rel] = showOrNull(sha + '^:' + rel);
      after[rel] = showOrNull(sha + ':' + rel);
    }
    return { label: sha.slice(0, 7) + ' ' + message.split('\n')[0], change: { message, files, before, after } };
  });
}

function main(argv) {
  const messageIndex = argv.indexOf('--message-file');
  const rangeIndex = argv.indexOf('--range');
  let changes;
  if (messageIndex >= 0 && argv[messageIndex + 1]) changes = stagedChange(argv[messageIndex + 1]);
  else if (rangeIndex >= 0 && argv[rangeIndex + 1]) changes = rangeChanges(argv[rangeIndex + 1]);
  else {
    console.error('usage: commit-gate.mjs --message-file <path> | --range <base>..<head>');
    return 2;
  }
  let failed = 0;
  for (const { label, change } of changes) {
    for (const problem of checkChange(change)) {
      failed += 1;
      console.error('[commit-gate] ' + problem.rule + ' :: ' + label);
      console.error('  ' + problem.detail);
      console.error('  FIX: ' + problem.fix);
    }
  }
  if (failed === 0) console.log('[commit-gate] OK (' + changes.length + ' change(s))');
  return failed === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.exitCode = main(process.argv.slice(2));
}
