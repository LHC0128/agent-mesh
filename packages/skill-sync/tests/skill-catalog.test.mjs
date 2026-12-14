import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  catalogKey,
  discoverCatalogSkills,
  mergeSkills,
  normalizeSkillName,
  readCatalogEntry,
  readSkillCatalog,
  refreshCatalog,
  upsertCatalogSkills,
} from '../dist/index.js';

async function createSkill(baseDir, name, options = {}) {
  const dir = path.join(baseDir, name);
  await fs.mkdir(dir, { recursive: true });
  const lines = ['---'];
  if (options.declaredName !== undefined) lines.push(`name: ${options.declaredName}`);
  if (options.description !== undefined) lines.push(`description: ${options.description}`);
  lines.push('---', '', '# Body', '');
  await fs.writeFile(path.join(dir, 'SKILL.md'), lines.join('\n'), 'utf8');
  return dir;
}

test('catalog names keep raw advertisement names and merge each display name once', () => {
  assert.equal(normalizeSkillName('$v1-full'), 'v1-full');
  assert.equal(normalizeSkillName('/v1-full'), 'v1-full');
  assert.equal(normalizeSkillName('$$v1-full'), 'v1-full');
  assert.equal(normalizeSkillName('v1-full'), 'v1-full');
  assert.equal(normalizeSkillName('  $v1-full  '), 'v1-full');
  assert.equal(normalizeSkillName('$'), '');

  const scanned = {
    rawName: 'v1-full',
    displayName: 'v1-full',
    description: 'Found on disk.',
    confidence: 'scan-only',
    originScope: 'project',
  };
  const advertised = {
    rawName: '$v1-full',
    displayName: 'v1-full',
    description: 'Advertised by the session.',
    confidence: 'expected',
  };
  const merged = mergeSkills([scanned], [advertised]);
  assert.deepEqual(merged, [
    {
      rawName: '$v1-full',
      displayName: 'v1-full',
      description: 'Advertised by the session.',
      confidence: 'expected',
      originScope: 'project',
    },
  ]);

  const confirmed = mergeSkills(merged, [
    { ...advertised, confidence: 'confirmed', description: 'Confirmed.' },
  ]);
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].confidence, 'confirmed');
  assert.equal(confirmed[0].description, 'Confirmed.');

  const notDowngraded = mergeSkills(confirmed, [advertised]);
  assert.equal(notDowngraded[0].confidence, 'confirmed');
  assert.equal(notDowngraded[0].description, 'Confirmed.');

  const retained = mergeSkills([scanned], [
    { ...advertised, rawName: '$other', displayName: 'other' },
  ]);
  assert.equal(retained.length, 2);
  assert.equal(retained.find((skill) => skill.displayName === 'v1-full').confidence, 'scan-only');
  assert.equal(scanned.confidence, 'scan-only', 'mergeSkills must not mutate its inputs');
});

test('catalogKey normalizes drive letters and separators', { skip: process.platform !== 'win32' }, () => {
  assert.equal(catalogKey('codex', 'D:\\work\\repo\\'), 'codex@D:\\work\\repo');
  assert.equal(catalogKey('codex', 'd:/work/repo'), 'codex@D:\\work\\repo');
  assert.equal(catalogKey('codex', 'D:\\work\\repo').slice(6), 'D:\\work\\repo');
});

test('discoverCatalogSkills scans global and project layers as scan-only', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-catalog-scan-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'repo');
  try {
    await createSkill(path.join(homeDir, '.agents', 'skills'), 'global-skill', {
      declaredName: 'global-skill',
      description: 'Global skill.',
    });
    await createSkill(path.join(homeDir, '.agents', 'skills'), 'dir-name', {
      declaredName: 'declared-name',
      description: 'Declared name.',
    });
    await createSkill(path.join(homeDir, '.agents', 'skills'), 'shared-skill', {
      declaredName: 'shared-skill',
      description: 'Global copy.',
    });
    await createSkill(path.join(cwd, '.agents', 'skills'), 'project-skill', {
      declaredName: 'project-skill',
      description: 'Project skill.',
    });
    await createSkill(path.join(cwd, '.agents', 'skills'), 'shared-skill', {
      declaredName: 'shared-skill',
      description: 'Project copy.',
    });

    const result = await discoverCatalogSkills({ homeDir, cwd });
    assert.deepEqual(result.warnings, []);
    assert.equal(result.skills.length, 4);
    const byDisplayName = new Map(result.skills.map((skill) => [skill.displayName, skill]));
    assert.equal(byDisplayName.get('global-skill').originScope, 'global');
    assert.equal(byDisplayName.get('project-skill').originScope, 'project');
    assert.equal(byDisplayName.get('declared-name').rawName, 'dir-name');
    assert.equal(byDisplayName.get('declared-name').description, 'Declared name.');
    assert.equal(byDisplayName.get('shared-skill').originScope, 'project');
    assert.equal(byDisplayName.get('shared-skill').description, 'Project copy.');
    for (const skill of result.skills) assert.equal(skill.confidence, 'scan-only');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('upsertCatalogSkills writes atomically, is idempotent, and upgrades evidence', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-catalog-upsert-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'repo');
  const catalogDir = path.join(homeDir, '.dsh', 'agent-mesh');
  const catalogPath = path.join(catalogDir, 'skill-catalog.json');
  try {
    assert.equal(await readCatalogEntry('codex', cwd, { homeDir }), null);

    const first = await upsertCatalogSkills({
      adapterId: 'codex',
      cwd,
      homeDir,
      evidence: 'probe',
      skills: [{ name: '$v1-full', description: 'Probe result.' }],
    });
    assert.equal(first.skills.length, 1);
    assert.equal(first.skills[0].rawName, '$v1-full');
    assert.equal(first.skills[0].displayName, 'v1-full');
    assert.equal(first.skills[0].confidence, 'expected');
    assert.equal(first.updatedAt, new Date(first.updatedAt).toISOString());
    assert.deepEqual(await fs.readdir(catalogDir), ['skill-catalog.json']);

    const repeated = await upsertCatalogSkills({
      adapterId: 'codex',
      cwd,
      homeDir,
      evidence: 'probe',
      skills: [{ name: '$v1-full', description: 'Probe result.' }],
    });
    assert.equal(repeated.skills.length, 1, 'the same advertised name must not duplicate');

    const upgraded = await upsertCatalogSkills({
      adapterId: 'codex',
      cwd,
      homeDir,
      evidence: 'session',
      skills: [{ name: '$v1-full', description: 'Session confirmed.' }],
    });
    assert.equal(upgraded.skills.length, 1);
    assert.equal(upgraded.skills[0].confidence, 'confirmed');
    assert.equal(upgraded.skills[0].description, 'Session confirmed.');

    const parsed = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
    assert.equal(parsed.schemaVersion, 1);
    assert.deepEqual(parsed.entries[catalogKey('codex', cwd)].skills, upgraded.skills);
    assert.deepEqual(await fs.readdir(catalogDir), ['skill-catalog.json']);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('corrupt or version-mismatched cache degrades to empty with a warning and is rebuilt', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-catalog-corrupt-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'repo');
  const catalogPath = path.join(homeDir, '.dsh', 'agent-mesh', 'skill-catalog.json');
  try {
    await fs.mkdir(path.dirname(catalogPath), { recursive: true });
    await fs.writeFile(catalogPath, '{ this is not json', 'utf8');
    const corruptionWarnings = [];
    const missing = await readCatalogEntry('codex', cwd, {
      homeDir,
      onWarning: (warning) => corruptionWarnings.push(warning),
    });
    assert.equal(missing, null);
    assert.equal(corruptionWarnings.length, 1);
    assert.match(corruptionWarnings[0], /not valid JSON/);

    const rebuilt = await upsertCatalogSkills({
      adapterId: 'codex',
      cwd,
      homeDir,
      evidence: 'probe',
      skills: [{ name: '$v1-full' }],
      onWarning: () => {},
    });
    assert.equal(rebuilt.skills.length, 1);
    assert.equal(JSON.parse(await fs.readFile(catalogPath, 'utf8')).schemaVersion, 1);

    await fs.writeFile(catalogPath, JSON.stringify({ schemaVersion: 99, entries: {} }), 'utf8');
    const versionWarnings = [];
    assert.equal(
      await readCatalogEntry('codex', cwd, {
        homeDir,
        onWarning: (warning) => versionWarnings.push(warning),
      }),
      null,
    );
    assert.equal(versionWarnings.length, 1);
    assert.match(versionWarnings[0], /schemaVersion 99/);
    assert.match(versionWarnings[0], /rebuilding from an empty catalog/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('concurrent upserts serialize without losing entries or skills', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-catalog-concurrent-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'repo');
  try {
    const adapterIds = ['codex', 'claude', 'qoder', 'dsh', 'antigravity', 'gemini', 'alpha', 'beta'];
    await Promise.all(
      adapterIds.map((adapterId) =>
        upsertCatalogSkills({
          adapterId,
          cwd,
          homeDir,
          evidence: 'session',
          skills: [{ name: `$${adapterId}-skill`, description: `Advertised by ${adapterId}.` }],
        }),
      ),
    );

    const snapshot = await readSkillCatalog({ homeDir });
    assert.equal(snapshot.warnings.length, 0);
    assert.equal(Object.keys(snapshot.file.entries).length, adapterIds.length);
    for (const adapterId of adapterIds) {
      const entry = snapshot.file.entries[catalogKey(adapterId, cwd)];
      assert.ok(entry, `missing catalog entry for ${adapterId}`);
      assert.equal(entry.skills.length, 1);
      assert.equal(entry.skills[0].rawName, `$${adapterId}-skill`);
    }

    await Promise.all(
      ['$a', '$b', '$c'].map((name) =>
        upsertCatalogSkills({ adapterId: 'codex', cwd, homeDir, evidence: 'probe', skills: [{ name }] }),
      ),
    );
    const codexEntry = await readCatalogEntry('codex', cwd, { homeDir });
    assert.deepEqual(
      codexEntry.skills.map((skill) => skill.displayName).sort(),
      ['a', 'b', 'c', 'codex-skill'],
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('refreshCatalog rescans, preserves cached advertisements, and rewrites one entry', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-catalog-refresh-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'repo');
  try {
    await createSkill(path.join(cwd, '.agents', 'skills'), 'disk-skill', {
      declaredName: 'disk-skill',
      description: 'On disk.',
    });
    await upsertCatalogSkills({
      adapterId: 'codex',
      cwd,
      homeDir,
      evidence: 'session',
      skills: [{ name: '$session-only', description: 'Session only.' }],
    });

    const refreshed = await refreshCatalog('codex', cwd, { homeDir });
    const byDisplayName = new Map(refreshed.skills.map((skill) => [skill.displayName, skill]));
    assert.equal(byDisplayName.get('disk-skill').confidence, 'scan-only');
    assert.equal(byDisplayName.get('disk-skill').originScope, 'project');
    assert.equal(byDisplayName.get('session-only').confidence, 'confirmed');

    await fs.rm(path.join(cwd, '.agents', 'skills', 'disk-skill'), { recursive: true, force: true });
    const afterRemoval = await refreshCatalog('codex', cwd, { homeDir });
    assert.equal(afterRemoval.skills.some((skill) => skill.displayName === 'disk-skill'), false);
    assert.equal(afterRemoval.skills.some((skill) => skill.displayName === 'session-only'), true);

    const cached = await readCatalogEntry('codex', cwd, { homeDir });
    assert.deepEqual(cached, afterRemoval);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('a clean scan expires advertised skills that were deleted from disk', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-catalog-expire-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'repo');
  try {
    await createSkill(path.join(cwd, '.agents', 'skills'), 'legacy-skill', {
      declaredName: 'legacy-skill',
      description: 'Ships with the repo.',
    });
    await upsertCatalogSkills({
      adapterId: 'codex',
      cwd,
      homeDir,
      evidence: 'session',
      skills: [
        { name: 'legacy-skill', description: 'Ships with the repo.' },
        // A CLI built-in never matches a scanned directory, so the scanner must not judge it.
        { name: 'plan', description: 'Built-in.' },
      ],
    });

    const first = await refreshCatalog('codex', cwd, { homeDir });
    const legacy = first.skills.find((skill) => skill.displayName === 'legacy-skill');
    assert.equal(legacy.confidence, 'confirmed');
    assert.equal(legacy.originScope, 'project');

    await fs.rm(path.join(cwd, '.agents', 'skills', 'legacy-skill'), {
      recursive: true,
      force: true,
    });
    const afterRemoval = await refreshCatalog('codex', cwd, { homeDir });
    const names = afterRemoval.skills.map((skill) => skill.displayName);
    assert.equal(names.includes('legacy-skill'), false);
    assert.equal(names.includes('plan'), true, 'built-ins survive because no scan can prove them');

    // An incomplete scan must not delete anything: keep the advertisement until the next clean run.
    await createSkill(path.join(cwd, '.agents', 'skills'), 'flaky-skill', {
      declaredName: 'flaky-skill',
      description: 'Temporarily unreadable.',
    });
    await upsertCatalogSkills({
      adapterId: 'codex',
      cwd,
      homeDir,
      evidence: 'session',
      skills: [{ name: 'flaky-skill', description: 'Temporarily unreadable.' }],
    });
    await refreshCatalog('codex', cwd, { homeDir });
    const cached = await refreshCatalog('codex', cwd, {
      homeDir,
      scan: false,
    });
    assert.equal(
      cached.skills.some((skill) => skill.displayName === 'flaky-skill'),
      true,
      'a scan that did not run must not expire anything',
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('persists optional inputHint and kind while preserving backward compatibility', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-catalog-hints-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'repo');
  try {
    await upsertCatalogSkills({
      adapterId: 'qoder',
      cwd,
      homeDir,
      evidence: 'probe',
      skills: [
        { name: 'rewind', description: 'Rewind conversation', inputHint: '<message-id>' },
        { name: '$ego-browser', description: 'Browse web' },
      ],
    });
    const entry = await readCatalogEntry('qoder', cwd, { homeDir });
    assert.ok(entry);
    const rewind = entry.skills.find((s) => s.displayName === 'rewind');
    const browser = entry.skills.find((s) => s.displayName === 'ego-browser');
    assert.equal(rewind?.inputHint, '<message-id>');
    assert.equal(browser?.kind, 'skill');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
