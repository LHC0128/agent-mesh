import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  discoverSourceSkills,
  inspectSkillSync,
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
    assert.ok(dryRes.actions.some((a) => a.targetId === 'qoder' && a.action === 'would_link'));
    assert.ok(
      dryRes.actions.some(
        (a) => a.targetId === 'antigravity' && a.skillName === 'alpha-skill' && a.action === 'skipped_conflict',
      ),
    );
    const qoderExistsAfterDry = await fs
      .lstat(path.join(homeDir, '.qoder-cn', 'skills', 'alpha-skill'))
      .then(() => true)
      .catch(() => false);
    assert.equal(qoderExistsAfterDry, false);

    // 1b. Omitting dryRun is also a dry-run: writing user directories requires explicit opt-in.
    const implicitDry = await syncSkills({ scope: 'global', homeDir, includeOptional: true });
    assert.equal(implicitDry.dryRun, true);
    assert.ok(implicitDry.actions.some((a) => a.targetId === 'qoder' && a.action === 'would_link'));
    const stillMissing = await fs
      .lstat(path.join(homeDir, '.qoder-cn', 'skills', 'alpha-skill'))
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
    assert.ok(syncRes.actions.some((a) => a.targetId === 'qoder' && a.action === 'linked'));

    const qoderAlphaStat = await fs.lstat(path.join(homeDir, '.qoder-cn', 'skills', 'alpha-skill'));
    assert.equal(qoderAlphaStat.isSymbolicLink(), true);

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
        (a) => a.targetId === 'qoder' && a.skillName === 'alpha-skill' && a.action === 'already_linked',
      ),
    );

    // 4. Removing beta-skill from source creates a dangling symlink; prune removes it without touching .system
    await fs.rm(path.join(sourceDir, 'beta-skill'), { recursive: true, force: true });
    const inspectedDangling = await inspectSkillSync({
      scope: 'global',
      homeDir,
      includeOptional: true,
    });
    const qoderReport = inspectedDangling.targets.find((t) => t.target.id === 'qoder');
    assert.equal(qoderReport?.counts.dangling, 1);

    const pruned = await syncSkills({
      scope: 'global',
      homeDir,
      includeOptional: true,
      prune: true,
      dryRun: false,
    });
    assert.ok(
      pruned.actions.some(
        (a) => a.targetId === 'qoder' && a.skillName === 'beta-skill' && a.action === 'pruned',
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