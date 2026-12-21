import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const selfName = path.basename(fileURLToPath(import.meta.url));

function captureCallArguments(source, openParenIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openParenIndex; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return source.slice(openParenIndex + 1, i);
    }
  }
  return null;
}

test('tests never construct the mesh service without an explicit configFile', async () => {
  const entries = await fs.readdir(here);
  const files = entries.filter((name) => name.endsWith('.test.mjs') && name !== selfName);
  assert.ok(files.length > 0, 'no test files found to scan');

  for (const name of files) {
    const source = await fs.readFile(path.join(here, name), 'utf8');
    const importsServiceApply = /import\s*\{[^}]*\bapply\b[^}]*\}\s*from\s*['"][^'"]*dist\/index\.js['"]/.test(
      source,
    );
    const markers = importsServiceApply ? ['apply(', 'new AgentMeshService('] : ['new AgentMeshService('];

    for (const marker of markers) {
      let index = source.indexOf(marker);
      while (index !== -1) {
        const args = captureCallArguments(source, index + marker.length - 1);
        assert.ok(args !== null, `${name}: unbalanced parentheses after ${marker}`);
        assert.match(
          args,
          /configFile/,
          `${name}: ${marker}…) must pass configFile (null for in-memory, or a temp path). ` +
            'Without it the service persists into the real ~/.dsh/agent-mesh directory.',
        );
        index = source.indexOf(marker, index + marker.length);
      }
    }
  }
});

/** The `{ … }` object literal opening at `openBraceIndex`; strings, template literals included, are skipped. */
function objectLiteralAt(source, openBraceIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openBraceIndex; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') quote = char;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return source.slice(openBraceIndex, i + 1);
  }
  return null;
}

test('tests never start a swarm that allows every agent CLI installed on the machine', async () => {
  const entries = await fs.readdir(here);
  const files = entries.filter((name) => name.endsWith('.test.mjs') && name !== selfName);
  let starts = 0;
  const offenders = [];
  for (const name of files) {
    const source = await fs.readFile(path.join(here, name), 'utf8');
    // SwarmService.start({ … }) and the POST /agent-mesh/api/swarms body are the two ways a test starts one.
    const openers = [
      ...source.matchAll(/\.start\(\s*\{/g),
      ...source.matchAll(/\/api\/swarms`\s*,\s*\{[^}]*?JSON\.stringify\(\s*\{/g),
    ];
    for (const match of openers) {
      const input = objectLiteralAt(source, match.index + match[0].length - 1);
      if (!input || !/\bgoal\s*:/.test(input)) continue;
      starts += 1;
      if (!/\ballowedAdapters\b/.test(input)) {
        const line = source.slice(0, match.index).split('\n').length;
        offenders.push(`${name}:${line}`);
      }
    }
  }
  assert.ok(starts > 20, `only ${starts} swarm start inputs found: the scan lost track of how tests start swarms`);
  assert.deepEqual(
    offenders,
    [],
    'A swarm start without allowedAdapters allows every agent CLI installed on the machine and prewarms each in a ' +
      'worktree: real processes that slow the test down and keep its temp folder locked at teardown. ' +
      "Pass allowedAdapters with the test's own fake adapters.",
  );
});

test('plugin source never lets skill-sync fall back to the home-directory skill catalog', async () => {
  // skill-sync defaults catalogPath to ~/.dsh/agent-mesh/skill-catalog.json. Every plugin call
  // must pass the path the service derived from configFile, or a test run with a temp
  // configFile still writes the real user cache.
  const srcDir = path.resolve(here, '..', 'src');
  const markers = ['upsertCatalogSkills(', 'readCatalogEntry(', 'readSkillCatalog(', 'refreshCatalog('];
  const files = (await fs.readdir(srcDir, { recursive: true })).filter((name) => name.endsWith('.ts'));
  let calls = 0;
  for (const name of files) {
    const source = await fs.readFile(path.join(srcDir, name), 'utf8');
    for (const marker of markers) {
      let index = source.indexOf(marker);
      while (index !== -1) {
        const args = captureCallArguments(source, index + marker.length - 1);
        assert.ok(args !== null, `${name}: unbalanced parentheses after ${marker}`);
        calls += 1;
        assert.match(
          args,
          /catalogPath/,
          `${name}: ${marker}…) must pass catalogPath (service.skillCatalogPath). ` +
            'Without it skill-sync writes the real ~/.dsh/agent-mesh/skill-catalog.json.',
        );
        index = source.indexOf(marker, index + marker.length);
      }
    }
  }
  assert.ok(calls > 0, 'no skill-sync catalog calls found; update the marker list if the API moved');
});
