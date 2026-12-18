#!/usr/bin/env node
/**
 * Architecture/lint gate. Run through the unified check (pnpm check) or directly:
 *   node tools/guardrails/run.mjs [--json]
 *   node tools/guardrails/run.mjs --tighten   lower size-ratchet.json to current sizes (never raises)
 * Exit codes: 0 = clean, 1 = new violation or stale baseline, 2 = infrastructure error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SIZE_RATCHET_FILE, analyze, applyBaseline, groupByRule, loadRepo, validateBaseline } from './engine.mjs';
import { tightenedRatchet } from './rules/structure.mjs';

const root = process.cwd();
const baselinePath = path.join(root, 'tools', 'guardrails', 'baseline.json');
const jsonMode = process.argv.includes('--json');

function loadBaseline() {
  if (!fs.existsSync(baselinePath)) {
    return { version: 1, entries: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  } catch (error) {
    console.error('[guardrails] baseline.json is not valid JSON: ' + error.message);
    process.exit(2);
  }
}

if (process.argv.includes('--tighten')) {
  const repo = loadRepo(root);
  const ratchetPath = path.join(root, SIZE_RATCHET_FILE);
  const doc = JSON.parse(fs.readFileSync(ratchetPath, 'utf8'));
  const before = doc.files || {};
  doc.files = tightenedRatchet(repo);
  fs.writeFileSync(ratchetPath, JSON.stringify(doc, null, 2) + '\n');
  for (const rel of Object.keys(before)) {
    const now = doc.files[rel];
    if (now !== before[rel]) console.log('[guardrails] ratchet ' + rel + ': ' + before[rel] + ' -> ' + (now === undefined ? '(removed)' : now));
  }
  console.log('[guardrails] size ratchet tightened');
  process.exit(0);
}

const baseline = loadBaseline();
const baselineIssues = validateBaseline(baseline);
const { violations, stats } = analyze({ root });
const { fresh, stale, debtCount, debtOccurrences } = applyBaseline(violations, baseline);

const payload = {
  stats,
  total: violations.length,
  newCount: fresh.length,
  debtCount,
  debtOccurrences,
  baselineIssueCount: baselineIssues.length,
  baselineIssues: baselineIssues.map(function (issue) {
    return { detail: issue.detail, fix: issue.fix };
  }),
  staleCount: stale.length,
  violations: fresh.map(function (v) {
    return {
      rule: v.rule,
      file: v.file,
      line: v.line,
      snippet: v.snippet,
      detail: v.detail || null,
      why: v.why,
      fix: v.fix || null,
    };
  }),
  stale: stale.map(function (s) {
    return { reason: s.detail, rule: s.entry.rule, file: s.entry.file, baselineReason: s.entry.reason };
  }),
};

if (jsonMode) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log(
    '[guardrails] files: ' + stats.src + ' src / ' + stats.tests + ' tests | rules: ' + stats.rules +
      ' | violations: ' + violations.length + ' | accepted debt: ' + debtCount + ' entries / ' +
      debtOccurrences + ' occurrences',
  );
  if (baselineIssues.length > 0) {
    console.log('=== invalid baseline entries  (' + baselineIssues.length + ')');
    console.log('  FIX: every legacy entry needs rule + file + snippetHash + count + a written reason, and the');
    console.log('  debt ceiling must not grow. AI agents must fix the code, never self-approve debt.');
    for (const issue of baselineIssues) {
      console.log('  ' + issue.detail);
      console.log('    fix: ' + issue.fix);
    }
    console.log('');
  }
  if (violations.length > 0) {
    console.log('[guardrails] accepted debt is suppressed; only NEW violations are reported below.');
    console.log('');
  }
  for (const [ruleId, list] of groupByRule(fresh)) {
    const meta = list[0];
    console.log('=== ' + ruleId + '  (' + list.length + ' new)');
    console.log('  WHY: ' + meta.why);
    if (meta.fix) console.log('  FIX: ' + meta.fix);
    for (const v of list) {
      console.log('  ' + v.file + ':' + v.line + '  ' + v.snippet);
      if (v.detail) console.log('    detail: ' + v.detail);
      if (v.fix && v.fix !== meta.fix) console.log('    fix: ' + v.fix);
      console.log(
        '    NOTE: this is a new violation. Fix the code; only a maintainer may add a baseline entry' +
          ' (rule + file + snippetHash + count + reason) and the debt ceiling must not grow.',
      );
    }
    console.log('');
  }
  if (stale.length > 0) {
    console.log('=== stale baseline entries  (' + stale.length + ')');
    console.log('  FIX: delete these entries from tools/guardrails/baseline.json (debt paid or code moved).');
    for (const s of stale) {
      console.log('  ' + s.entry.rule + '  ' + s.entry.file + '  [' + s.entry.snippetHash + ']  ' + s.detail);
    }
    console.log('');
  }
  if (fresh.length === 0 && stale.length === 0 && baselineIssues.length === 0) {
    console.log('[guardrails] OK');
  }
}

if (fresh.length > 0 || stale.length > 0 || baselineIssues.length > 0) process.exitCode = 1;
