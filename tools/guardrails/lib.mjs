/** Shared AST/file helpers for guardrail rules (no rule logic here). */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';

export const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.tmp', 'bench']);

/**
 * A nested checkout is a Git worktree: `.git` there is a file pointing at the real git dir. Its
 * AGENTS.md/CLAUDE.md are copies of this checkout's rules, so scanning them reports the same rule
 * surface twice — and makes any session that works in a worktree break the gate.
 */
export function isNestedWorktree(abs) {
  try {
    return fs.statSync(path.join(abs, '.git')).isFile();
  } catch {
    return false;
  }
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

export function walk(absDir, accept) {
  const out = [];
  if (!fs.existsSync(absDir)) return out;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || isNestedWorktree(abs)) continue;
      out.push(...walk(abs, accept));
    } else if (accept(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

export function sha1(text) {
  return crypto.createHash('sha1').update(text, 'utf8').digest('hex').slice(0, 16);
}

export function normalizeSnippet(text) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function makeFileInfo(root, abs, kind, pkg) {
  const text = fs.readFileSync(abs, 'utf8');
  return {
    abs,
    rel: toPosix(path.relative(root, abs)),
    text,
    kind,
    pkg,
    sf: abs.endsWith('.ts')
      ? ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      : null,
  };
}

export function lineOf(file, node) {
  if (!file.sf || !node) return 1;
  return file.sf.getLineAndCharacterOfPosition(node.getStart(file.sf)).line + 1;
}

export function violation(file, rule, node, extras) {
  const snippet = normalizeSnippet(
    extras && extras.snippet !== undefined ? extras.snippet : node ? node.getText(file.sf) : file.text,
  );
  return Object.assign(
    {
      rule,
      file: file.rel,
      line: lineOf(file, node),
      snippet,
      fingerprint: sha1(rule + '|' + file.rel + '|' + snippet),
    },
    extras || {},
  );
}

export function forEachNode(node, visit) {
  visit(node);
  node.forEachChild(function (child) {
    forEachNode(child, visit);
  });
}

export function importsOf(file) {
  const found = [];
  for (const stmt of file.sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      found.push({ node: stmt, spec: stmt.moduleSpecifier.text, typeOnly: stmt.importClause && stmt.importClause.isTypeOnly === true });
    } else if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      found.push({ node: stmt, spec: stmt.moduleSpecifier.text, typeOnly: stmt.isTypeOnly === true });
    }
  }
  return found;
}

export function stringLiteralsOf(file) {
  const out = [];
  forEachNode(file.sf, function (node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.push(node);
  });
  return out;
}

export function propertyNameText(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isPrivateIdentifier(name)) return name.text;
  return undefined;
}

/** True when a CSS selector's rightmost compound subject directly matches a DSH host slot wrapper. */