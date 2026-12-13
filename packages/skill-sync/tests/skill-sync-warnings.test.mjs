import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { discoverSourceSkills, inspectSkillSync, syncSkills } from '../dist/index.js';

const linkType = process.platform === 'win32' ? 'junction' : 'dir';

function fsError(code, syscall, targetPath) {
  const error = new Error(code + ': simulated ' + syscall + " failure for '" + targetPath + "'");
  error.code = code;
  return error;
}

async function createSkill(baseDir, name) {
  const dir = path.join(baseDir, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), '# ' + name + '\n', 'utf8');
  return dir;
}

function withHooks(overrides) {
  return {
    fsHooks: {
      beforeFsOperation(operation, targetPath) {
        const error = overrides(operation, targetPath);
        if (error) throw error;
      },
    },
  };
}

test('source scan turns unreadable entries into warnings and keeps scanning', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-warn-scan-'));
  try {
    const sourceDir = path.join(root, 'source');
    const goodSkill = await createSkill(sourceDir, 'good-skill');
    const blockedSkill = await createSkill(sourceDir, 'blocked-skill');
    const blockedSkillMd = path.join(blockedSkill, 'SKILL.md');
    const { fsHooks } = withHooks((operation, targetPath) =>
      operation === 'stat' && targetPath === blockedSkillMd
        ? fsError('EACCES', 'stat', targetPath)
        : undefined,
    );

    const discovered = await discoverSourceSkills(sourceDir, { fsHooks });
    assert.equal(discovered.exists, true);
    assert.deepEqual(
      discovered.skills.map((s) => s.name),
      ['good-skill'],
    );
    assert.equal(discovered.warnings.length, 1);
    assert.ok(discovered.warnings[0].includes(blockedSkillMd), discovered.warnings[0]);
    assert.match(discovered.warnings[0], /EACCES/);

    const report = await inspectSkillSync({
      scope: 'global',
      sourceDir,
      homeDir: path.join(root, 'home'),
      includeOptional: true,
      fsHooks,
    });
    assert.equal(report.sourceExists, true);
    assert.deepEqual(
      report.skills.map((s) => s.name),
      ['good-skill'],
    );
    assert.equal(report.warnings.length, 1);
    assert.ok(report.warnings[0].includes(blockedSkillMd), report.warnings[0]);

    const dryRun = await syncSkills({
      scope: 'global',
      sourceDir,
      homeDir: path.join(root, 'home'),
      includeOptional: true,
      dryRun: true,
      fsHooks,
    });
    assert.equal(dryRun.dryRun, true);
    assert.equal(dryRun.warnings.length, 1);
    assert.ok(dryRun.warnings[0].includes(blockedSkillMd), dryRun.warnings[0]);
    assert.ok(
      dryRun.actions.some((a) => a.targetId === 'claude' && a.skillName === 'good-skill' && a.action === 'would_link'),
    );
    const claudeLinkExists = await fs
      .lstat(path.join(root, 'home', '.claude', 'skills', 'good-skill'))
      .then(() => true)
      .catch(() => false);
    assert.equal(claudeLinkExists, false);
    assert.ok(await fs.stat(path.join(goodSkill, 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('target inspection distinguishes dangling symlinks (expected) from realpath failures (warning)', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-warn-realpath-'));
  try {
    const sourceDir = path.join(root, 'source');
    await createSkill(sourceDir, 'alpha-skill');
    const homeDir = path.join(root, 'home');
    const claudeDir = path.join(homeDir, '.claude', 'skills');
    await fs.mkdir(claudeDir, { recursive: true });
    const goneTarget = path.join(root, 'gone-target');
    await fs.mkdir(goneTarget);
    const linkPath = path.join(claudeDir, 'alpha-skill');
    await fs.symlink(goneTarget, linkPath, linkType);
    await fs.rm(goneTarget, { recursive: true, force: true });

    const expected = await inspectSkillSync({
      scope: 'global',
      sourceDir,
      homeDir,
      includeOptional: true,
    });
    const expectedTarget = expected.targets.find((t) => t.target.id === 'claude');
    assert.ok(expectedTarget);
    assert.equal(expectedTarget.warnings.length, 0);
    const expectedEntry = expectedTarget.entries.find((e) => e.name === 'alpha-skill');
    assert.equal(expectedEntry?.state, 'conflict');
    assert.equal(expectedEntry?.reason, 'Existing symlink points to a missing target.');

    const { fsHooks } = withHooks((operation, targetPath) =>
      operation === 'realpath' && targetPath === linkPath
        ? fsError('EACCES', 'realpath', targetPath)
        : undefined,
    );
    const failed = await inspectSkillSync({
      scope: 'global',
      sourceDir,
      homeDir,
      includeOptional: true,
      fsHooks,
    });
    const failedTarget = failed.targets.find((t) => t.target.id === 'claude');
    assert.ok(failedTarget);
    assert.equal(failedTarget.warnings.length, 1);
    assert.ok(failedTarget.warnings[0].includes(linkPath), failedTarget.warnings[0]);
    assert.match(failedTarget.warnings[0], /EACCES/);
    assert.ok(failed.warnings.some((w) => w.includes(linkPath)), JSON.stringify(failed.warnings));
    const failedEntry = failedTarget.entries.find((e) => e.name === 'alpha-skill');
    assert.equal(failedEntry?.state, 'conflict');
    assert.match(String(failedEntry?.reason), /EACCES/);
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('unreadable target directory yields a warning without interrupting inspection or dry-run', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-skill-warn-readdir-'));
  try {
    const sourceDir = path.join(root, 'source');
    await createSkill(sourceDir, 'alpha-skill');
    const homeDir = path.join(root, 'home');
    const claudeDir = path.join(homeDir, '.claude', 'skills');
    await fs.mkdir(claudeDir, { recursive: true });
    const { fsHooks } = withHooks((operation, targetPath) =>
      operation === 'readdir' && targetPath === claudeDir
        ? fsError('EACCES', 'readdir', targetPath)
        : undefined,
    );

    const report = await inspectSkillSync({
      scope: 'global',
      sourceDir,
      homeDir,
      includeOptional: true,
      fsHooks,
    });
    const targetReport = report.targets.find((t) => t.target.id === 'claude');
    assert.ok(targetReport);
    assert.equal(targetReport.exists, true);
    assert.equal(targetReport.warnings.length, 1);
    assert.ok(targetReport.warnings[0].includes(claudeDir), targetReport.warnings[0]);
    assert.match(targetReport.warnings[0], /EACCES/);
    assert.equal(targetReport.counts.missing, 1);
    assert.ok(report.warnings.some((w) => w.includes(claudeDir)), JSON.stringify(report.warnings));

    const dryRun = await syncSkills({
      scope: 'global',
      sourceDir,
      homeDir,
      includeOptional: true,
      dryRun: true,
      fsHooks,
    });
    assert.equal(dryRun.dryRun, true);
    assert.ok(dryRun.warnings.some((w) => w.includes(claudeDir)), JSON.stringify(dryRun.warnings));
    assert.ok(
      dryRun.actions.some(
        (a) => a.targetId === 'claude' && a.skillName === 'alpha-skill' && a.action === 'would_link',
      ),
    );
    assert.deepEqual(await fs.readdir(claudeDir), []);
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});
