/**
 * Zero-dependency architecture / lint engine (TypeScript compiler API).
 *
 * Design contract:
 * - Every rule carries { why, fix } and the CLI prints them next to the offending line,
 *   so an agent can fix a violation in one pass from the error message alone.
 * - Rules are deterministic AST/text checks. Judgment calls are NOT rules, they are docs.
 * - Existing debt is allowed only through baseline.json: exact (rule, file, snippet) entries
 *   with a written reason. Any entry that no longer matches fails the run, so debt cannot rot.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { sha1, normalizeSnippet, walk, makeFileInfo, violation } from './lib.mjs';
import { RULES } from './rules/index.mjs';

export { RULES };

/** Per-file line ceilings for legacy large files (lowered by run.mjs --tighten, never raised). */
export const SIZE_RATCHET_FILE = 'tools/guardrails/size-ratchet.json';

function readJson(abs) {
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {
    return null;
  }
}

export function loadRepo(root) {
  const packages = new Map();
  const packagesDir = path.join(root, 'packages');
  for (const dirName of fs.readdirSync(packagesDir)) {
    const pkgDir = path.join(packagesDir, dirName);
    if (!fs.statSync(pkgDir).isDirectory()) continue;
    const json = readJson(path.join(pkgDir, 'package.json'));
    const deps = json && json.dependencies ? Object.keys(json.dependencies) : [];
    packages.set(dirName, { dirName, name: json ? json.name : null, json, deps });
  }

  const srcFiles = [];
  const testFiles = [];
  for (const pkg of packages.values()) {
    const srcDir = path.join(root, 'packages', pkg.dirName, 'src');
    for (const abs of walk(srcDir, function (name) {
      return name.endsWith('.ts') && !name.endsWith('.d.ts');
    })) {
      srcFiles.push(makeFileInfo(root, abs, 'src', pkg.dirName));
    }
    const testsDir = path.join(root, 'packages', pkg.dirName, 'tests');
    for (const abs of walk(testsDir, function (name) {
      return name.endsWith('.mjs') || name.endsWith('.ts');
    })) {
      testFiles.push(makeFileInfo(root, abs, 'test', pkg.dirName));
    }
  }

  const rootDocs = fs
    .readdirSync(root)
    .filter(function (name) {
      return name.endsWith('.md');
    })
    .map(function (name) {
      return makeFileInfo(root, path.join(root, name), 'doc', null);
    });

  const uiFiles = [];
  for (const pkg of packages.values()) {
    for (const abs of walk(path.join(root, 'packages', pkg.dirName, 'ui'), function (name) {
      return name.endsWith('.ts');
    })) {
      uiFiles.push(makeFileInfo(root, abs, 'ui', pkg.dirName));
    }
  }

  const uiSrcFiles = [];
  for (const pkg of packages.values()) {
    for (const abs of walk(path.join(root, 'packages', pkg.dirName, 'ui', 'src'), function (name) {
      return name.endsWith('.ts');
    })) {
      uiSrcFiles.push(makeFileInfo(root, abs, 'ui', pkg.dirName));
    }
  }

  const ruleFiles = [];
  const candidates = walk(root, function (name) {
    return (
      name === 'AGENTS.md' ||
      name === 'CLAUDE.md' ||
      name === '.cursorrules' ||
      name === 'SKILL.md' ||
      name.endsWith('.mdc')
    );
  });
  for (const abs of candidates) {
    ruleFiles.push(makeFileInfo(root, abs, 'doc', null));
  }

  const toolFiles = walk(path.join(root, 'tools'), function (name) {
    return name.endsWith('.mjs');
  }).map(function (abs) {
    return makeFileInfo(root, abs, 'tool', null);
  });

  const ratchetDoc = readJson(path.join(root, SIZE_RATCHET_FILE));
  const sizeRatchet = ratchetDoc && ratchetDoc.files ? ratchetDoc.files : {};

  const tsconfigs = walk(packagesDir, function (name) {
    return name === 'tsconfig.json';
  }).map(function (abs) {
    return { rel: path.relative(root, abs).split(path.sep).join('/'), options: resolveCompilerOptions(abs) };
  });

  return { root, packages, srcFiles, testFiles, ruleFiles, rootDocs, uiFiles, uiSrcFiles, toolFiles, sizeRatchet, tsconfigs };
}

/** Effective compilerOptions of a tsconfig after following `extends`. */
function resolveCompilerOptions(abs) {
  const read = ts.readConfigFile(abs, ts.sys.readFile);
  if (read.error) return {};
  return ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(abs), undefined, abs).options;
}

export function analyze(options) {
  const opts = options || {};
  const root = opts.root || process.cwd();
  const repo = opts.repo || loadRepo(root);
  const ctx = Object.assign({}, repo, opts.ctxOverrides || {});
  const violations = [];
  for (const rule of RULES) {
    for (const raw of rule.check(ctx)) {
      violations.push(
        Object.assign(
          {
            rule: rule.id,
            why: rule.why,
            fix: rule.fix,
          },
          raw,
        ),
      );
    }
  }
  violations.sort(function (a, b) {
    return a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1;
  });
  return { violations, stats: { src: repo.srcFiles.length, tests: repo.testFiles.length, rules: RULES.length } };
}

export function groupByRule(violations) {
  const groups = new Map();
  for (const v of violations) {
    if (!groups.has(v.rule)) groups.set(v.rule, []);
    groups.get(v.rule).push(v);
  }
  return groups;
}

/**
 * A ratchet that cannot be edited by the agent fixing the failure: every entry must carry a
 * human reason and the total debt is capped by an explicit budget. Raising the budget is a
 * maintainer decision, not part of a green build.
 */
export function validateBaseline(baseline) {
  const issues = [];
  if (!baseline || typeof baseline !== 'object') {
    issues.push({ detail: 'baseline must be an object', fix: 'Restore tools/guardrails/baseline.json.' });
    return issues;
  }
  if (baseline.version !== 1) {
    issues.push({ detail: 'baseline.version must be 1', fix: 'Fix baseline.json schema.' });
  }
  const entries = Array.isArray(baseline.entries) ? baseline.entries : null;
  if (!entries) {
    issues.push({ detail: 'baseline.entries must be an array', fix: 'Fix baseline.json schema.' });
    return issues;
  }
  const budget = baseline.budget;
  if (!budget || !Number.isInteger(budget.entries) || !Number.isInteger(budget.occurrences)) {
    issues.push({
      detail: 'baseline.budget {entries, occurrences} is missing',
      fix: 'Add the current debt ceiling; lowering it is expected, raising it needs an owner-approved reason.',
    });
  } else {
    if (entries.length > budget.entries) {
      issues.push({
        detail: 'baseline entries ' + entries.length + ' > budget ' + budget.entries,
        fix: 'Do not accept new debt: fix the code. Only a maintainer may raise the budget.',
      });
    }
    const occurrences = entries.reduce(function (sum, entry) {
      return sum + (Number.isInteger(entry.count) ? entry.count : 0);
    }, 0);
    if (occurrences > budget.occurrences) {
      issues.push({
        detail: 'baseline occurrences ' + occurrences + ' > budget ' + budget.occurrences,
        fix: 'Do not accept new debt: fix the code. Only a maintainer may raise the budget.',
      });
    }
  }
  const seen = new Set();
  for (const entry of entries) {
    const label = entry && entry.file ? entry.file : '<unknown file>';
    if (!entry || typeof entry.rule !== 'string' || !entry.rule) {
      issues.push({ detail: label + ': entry without rule', fix: 'Fix or delete the entry.' });
      continue;
    }
    if (typeof entry.file !== 'string' || !entry.file) {
      issues.push({ detail: entry.rule + ': entry without file', fix: 'Fix or delete the entry.' });
    }
    if (typeof entry.snippetHash !== 'string' || !/^[0-9a-f]{16}$/.test(entry.snippetHash)) {
      issues.push({ detail: entry.rule + ' @ ' + label + ': invalid snippetHash', fix: 'Regenerate the entry from the scanner output; do not guess.' });
    }
    if (!Number.isInteger(entry.count) || entry.count < 1) {
      issues.push({ detail: entry.rule + ' @ ' + label + ': invalid count', fix: 'Count must be a positive integer.' });
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim().length < 8 || /^(TODO|REVIEW|TBD)\b/i.test(entry.reason.trim())) {
      issues.push({
        detail: entry.rule + ' @ ' + label + ': missing a real reason',
        fix: 'Write why this specific debt is accepted; entries without a reason are rejected (AI may not self-approve debt).',
      });
    }
    const key = entry.rule + '|' + entry.file + '|' + entry.snippetHash;
    if (seen.has(key)) {
      issues.push({ detail: entry.rule + ' @ ' + label + ': duplicate entry', fix: 'Merge duplicate entries into one with the real count.' });
    }
    seen.add(key);
  }
  return issues;
}

export function applyBaseline(violations, baseline) {
  const entries = (baseline && baseline.entries) || [];
  const byKey = new Map();
  for (const entry of entries) {
    const key = entry.rule + '|' + entry.file + '|' + entry.snippetHash;
    byKey.set(key, entry);
  }
  const actual = new Map();
  for (const v of violations) {
    const key = v.rule + '|' + v.file + '|' + snippetHashFor(v.file, v.rule, v.snippet);
    if (!actual.has(key)) actual.set(key, []);
    actual.get(key).push(v);
  }
  const fresh = [];
  const stale = [];
  for (const [key, list] of actual) {
    const entry = byKey.get(key);
    const allowed = entry ? Number(entry.count || 1) : 0;
    if (list.length > allowed) fresh.push(...list.slice(allowed));
    if (entry && list.length < allowed) {
      stale.push({
        entry,
        detail: 'baseline allows ' + allowed + ' but only ' + list.length + ' remain (debt was paid: shrink the baseline)',
      });
    }
  }
  for (const [key, entry] of byKey) {
    if (!actual.has(key)) {
      stale.push({ entry, detail: 'baseline entry no longer matches any violation (delete it)' });
    }
  }
  const debtOccurrences = entries.reduce(function (sum, entry) {
    return sum + (Number.isInteger(entry.count) ? entry.count : 0);
  }, 0);
  return { fresh, stale, debtCount: entries.length, debtOccurrences };
}

export function snippetHashFor(file, rule, snippet) {
  return sha1(rule + '|' + file + '|' + normalizeSnippet(snippet)).slice(0, 16);
}

/** Builds an in-memory file for rule self-tests (no disk dependency). */
export function syntheticFile(rel, text, kind) {
  return {
    abs: rel,
    rel,
    text,
    kind: kind || 'src',
    pkg: (rel.match(/^packages\/([^/]+)\//) || [])[1] || null,
    sf: ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
  };
}

export { normalizeSnippet, sha1 };
