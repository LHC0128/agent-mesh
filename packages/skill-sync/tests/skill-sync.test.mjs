import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  discoverSourceSkills,
  inspectSkillSync,
  parseSkillFrontmatter,
  syncSkills,
} from '../dist/index.js';

async function createSkill(baseDir, name, body = '# Skill\n') {
  const dir = path.join(baseDir, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), body, 'utf8');
  return dir;
}

test('skill-sync creates junctions/symlinks idempotently, respects dryRun, protects conflicts & .system, and prunes dangling links', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-sync-'));
  const homeDir = path.join(root, 'home');
  const sourceDir = path.join(homeDir, '.agents', 'skills');

  try {
    await createSkill(sourceDir, 'alpha-skill', '# Alpha\n');
    await createSkill(sourceDir, 'beta-skill', '# Beta\n');
    // Hidden folder or folder without SKILL.md should be ignored
    await createSkill(sourceDir, '.hidden-skill', '# Hidden\n');
    await fs.mkdir(path.join(sourceDir, 'not-a-skill'), { recursive: true });

    // Pre-create a real directory conflict in Antigravity target and a protected .system in Codex
    const agySkills = path.join(homeDir, '.gemini', 'config', 'skills');
    await createSkill(agySkills, 'alpha-skill', '# Local Override\n');

    const codexSystem = path.join(homeDir, '.codex', 'skills', '.system', 'builtin');
    await fs.mkdir(codexSystem, { recursive: true });
    await fs.writeFile(path.join(codexSystem, 'SKILL.md'), '# System\n', 'utf8');

    const discovered = await discoverSourceSkills(sourceDir);
    assert.deepEqual(
      discovered.skills.map((s) => s.name),
      ['alpha-skill', 'beta-skill'],
    );

    // 1. Dry-run should not mutate filesystem
    const dryRes = await syncSkills({
      scope: 'global',
      homeDir,
      includeOptional: true,
      dryRun: true,
    });
    assert.equal(dryRes.dryRun, true);
    assert.ok(dryRes.actions.some((a) => a.targetId === 'claude' && a.action === 'would_link'));
    assert.ok(
      dryRes.actions.some((a) => a.targetId === 'qoder' && a.action === 'skipped_native'),
      'a CLI that reads ~/.agents/skills itself must never receive a link',
    );
    assert.ok(
      dryRes.actions.some(
        (a) => a.targetId === 'antigravity' && a.skillName === 'alpha-skill' && a.action === 'skipped_conflict',
      ),
    );
    const claudeExistsAfterDry = await fs
      .lstat(path.join(homeDir, '.claude', 'skills', 'alpha-skill'))
      .then(() => true)
      .catch(() => false);
    assert.equal(claudeExistsAfterDry, false);

    // 1b. Omitting dryRun is also a dry-run: writing user directories requires explicit opt-in.
    const implicitDry = await syncSkills({ scope: 'global', homeDir, includeOptional: true });
    assert.equal(implicitDry.dryRun, true);
    assert.ok(implicitDry.actions.some((a) => a.targetId === 'claude' && a.action === 'would_link'));
    const stillMissing = await fs
      .lstat(path.join(homeDir, '.claude', 'skills', 'alpha-skill'))
      .then(() => true)
      .catch(() => false);
    assert.equal(stillMissing, false);

    // 2. Real sync (explicit dryRun:false) creates links and preserves conflicts & .system
    const syncRes = await syncSkills({
      scope: 'global',
      homeDir,
      includeOptional: true,
      dryRun: false,
    });
    assert.ok(syncRes.actions.some((a) => a.targetId === 'claude' && a.action === 'linked'));

    const claudeAlphaStat = await fs.lstat(path.join(homeDir, '.claude', 'skills', 'alpha-skill'));
    assert.equal(claudeAlphaStat.isSymbolicLink(), true);
    const qoderDirStillAbsent = await fs
      .lstat(path.join(homeDir, '.qoder-cn', 'skills'))
      .then(() => true)
      .catch(() => false);
    assert.equal(qoderDirStillAbsent, false, 'native targets must not get a skills directory created');

    const agyAlphaStat = await fs.lstat(path.join(agySkills, 'alpha-skill'));
    assert.equal(agyAlphaStat.isSymbolicLink(), false);
    const agyAlphaContent = await fs.readFile(path.join(agySkills, 'alpha-skill', 'SKILL.md'), 'utf8');
    assert.equal(agyAlphaContent, '# Local Override\n');

    // 3. Second sync is idempotent (already_linked)
    const secondRes = await syncSkills({
      scope: 'global',
      homeDir,
      includeOptional: true,
      dryRun: false,
    });
    assert.ok(
      secondRes.actions.some(
        (a) => a.targetId === 'claude' && a.skillName === 'alpha-skill' && a.action === 'already_linked',
      ),
    );

    // 4. Removing beta-skill from source creates a dangling symlink; prune removes it without touching .system
    await fs.rm(path.join(sourceDir, 'beta-skill'), { recursive: true, force: true });
    const inspectedDangling = await inspectSkillSync({
      scope: 'global',
      homeDir,
      includeOptional: true,
    });
    const claudeReport = inspectedDangling.targets.find((t) => t.target.id === 'claude');
    assert.equal(claudeReport?.counts.dangling, 1);

    const pruned = await syncSkills({
      scope: 'global',
      homeDir,
      includeOptional: true,
      prune: true,
      dryRun: false,
    });
    assert.ok(
      pruned.actions.some(
        (a) => a.targetId === 'claude' && a.skillName === 'beta-skill' && a.action === 'pruned',
      ),
    );
    const codexSystemStillExists = await fs
      .stat(path.join(codexSystem, 'SKILL.md'))
      .then(() => true)
      .catch(() => false);
    assert.equal(codexSystemStillExists, true);

    // 5. Project scope resolution
    const projectDir = path.join(root, 'repo');
    await createSkill(path.join(projectDir, '.agents', 'skills'), 'repo-skill', '# Repo\n');
    const projRes = await syncSkills({ scope: 'project', projectDir, dryRun: false });
    assert.ok(projRes.actions.some((a) => a.targetId === 'dsh' && a.action === 'linked'));
    const projDshStat = await fs.lstat(path.join(projectDir, '.dsh', 'skills', 'repo-skill'));
    assert.equal(projDshStat.isSymbolicLink(), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('native source targets are never written to, and a duplicate link only disappears with prune', async () => {
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-native-'));
  const homeDir = path.join(root, 'home');
  const sourceDir = path.join(homeDir, '.agents', 'skills');

  try {
    await createSkill(sourceDir, 'alpha-skill');
    // Simulates an earlier sync that linked into a CLI which reads ~/.agents/skills by itself.
    const qoderDir = path.join(homeDir, '.qoder-cn', 'skills');
    await fs.mkdir(qoderDir, { recursive: true });
    await fs.symlink(path.join(sourceDir, 'alpha-skill'), path.join(qoderDir, 'alpha-skill'), linkType);

    const report = await inspectSkillSync({ scope: 'global', homeDir, includeOptional: true });
    for (const id of ['dsh', 'qoder', 'codex', 'antigravity']) {
      const targetReport = report.targets.find((t) => t.target.id === id);
      assert.equal(targetReport?.target.native, true, id + ' must be declared native for the global scope');
    }
    const qoderReport = report.targets.find((t) => t.target.id === 'qoder');
    assert.equal(qoderReport?.counts.redundant, 1);
    assert.equal(qoderReport?.counts.linked, 0);

    // A default run reports the duplicate and touches nothing else.
    const kept = await syncSkills({ scope: 'global', homeDir, includeOptional: true, dryRun: false });
    assert.ok(kept.actions.some((a) => a.targetId === 'qoder' && a.action === 'kept_redundant'));
    assert.ok(
      !kept.actions.some(
        (a) => a.action === 'linked' && ['dsh', 'qoder', 'codex', 'antigravity'].includes(a.targetId),
      ),
      'native targets must never gain a link',
    );
    assert.equal(
      await fs
        .lstat(path.join(qoderDir, 'alpha-skill'))
        .then(() => true)
        .catch(() => false),
      true,
    );
    assert.equal(
      await fs
        .lstat(path.join(homeDir, '.codex', 'skills'))
        .then(() => true)
        .catch(() => false),
      false,
      'a native target directory must not be created',
    );

    // prune is the explicit opt-in that removes the duplicate link.
    const pruned = await syncSkills({
      scope: 'global',
      homeDir,
      includeOptional: true,
      dryRun: false,
      prune: true,
    });
    assert.ok(pruned.actions.some((a) => a.targetId === 'qoder' && a.action === 'pruned'));
    assert.equal(
      await fs
        .lstat(path.join(qoderDir, 'alpha-skill'))
        .then(() => true)
        .catch(() => false),
      false,
    );
    // Removing a link is reversible: the shared source stays exactly where it was.
    assert.ok(await fs.stat(path.join(sourceDir, 'alpha-skill', 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('frontmatter problems that make a skill invisible to a probed CLI surface as compat issues', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-frontmatter-'));
  const homeDir = path.join(root, 'home');
  const sourceDir = path.join(homeDir, '.agents', 'skills');
  try {
    await createSkill(sourceDir, 'fine-skill', '---\nname: fine-skill\ndescription: "Listed everywhere."\n---\n');
    await createSkill(sourceDir, 'no-desc', '---\nname: no-desc\nallowed-tools: Read\n---\n');
    await createSkill(sourceDir, 'dir-name', '---\nname: sibling-name\ndescription: "Name mismatch."\n---\n');

    const report = await inspectSkillSync({ scope: 'global', homeDir, includeOptional: true });
    assert.deepEqual(
      report.issues.map((issue) => `${issue.name}:${issue.code}`),
      ['dir-name:name-mismatch', 'no-desc:missing-description'],
    );
    assert.equal(report.skills.find((s) => s.name === 'no-desc').hasDescription, false);
    assert.equal(report.skills.find((s) => s.name === 'dir-name').declaredName, 'sibling-name');
    assert.equal(report.skills.find((s) => s.name === 'fine-skill').declaredName, undefined);
    assert.equal(report.issues[0].detail.includes('sibling-name'), true);

    // Quoting and unknown keys must not create false positives.
    assert.deepEqual(parseSkillFrontmatter("---\nname: 'quoted'\ndescription: plain\nx-custom: 1\n---\n"), {
      declaredName: 'quoted',
      description: 'plain',
    });
    assert.deepEqual(parseSkillFrontmatter('no frontmatter at all'), {});
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});
