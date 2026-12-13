import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { evaluateBuildInfo, readBuildInfo, summarizeBuildDir } from '../dist/build-info.js';

function summary(overrides = {}) {
  return { root: 'dist', newestFile: 'index.js', newestMtimeMs: 1000, fileCount: 3, ...overrides };
}

test('evaluateBuildInfo: 磁盘比导入时新 → stale', () => {
  const info = evaluateBuildInfo(
    summary(),
    summary({ newestMtimeMs: 2000 }),
    '2026-12-13T08:00:00.000Z',
  );
  assert.equal(info.status, 'stale');
  assert.equal(info.loadedNewestMtimeMs, 1000);
  assert.equal(info.diskNewestMtimeMs, 2000);
  assert.equal(info.loadedAt, '2026-12-13T08:00:00.000Z');
});

test('evaluateBuildInfo: 时间相同 → current（重建没写文件不算过期）', () => {
  const info = evaluateBuildInfo(summary(), summary(), '2026-12-13T08:00:00.000Z');
  assert.equal(info.status, 'current');
});

test('evaluateBuildInfo: 任一侧读不到 → unknown', () => {
  assert.equal(evaluateBuildInfo(summary({ newestMtimeMs: null }), summary(), 'x').status, 'unknown');
  assert.equal(evaluateBuildInfo(summary(), summary({ newestMtimeMs: null }), 'x').status, 'unknown');
});

test('summarizeBuildDir: 递归取最新文件并给出相对路径', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'am-build-info-'));
  try {
    await fs.mkdir(path.join(root, 'nested'));
    const older = path.join(root, 'index.js');
    const newer = path.join(root, 'nested', 'panel.js');
    await fs.writeFile(older, 'x');
    await fs.writeFile(newer, 'y');
    await fs.utimes(older, new Date(1000), new Date(1000));
    await fs.utimes(newer, new Date(5000), new Date(5000));

    const result = summarizeBuildDir(root);
    assert.equal(result.fileCount, 2);
    assert.equal(result.newestFile, 'nested/panel.js');
    assert.ok(result.newestMtimeMs !== null && result.newestMtimeMs >= 5000);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('summarizeBuildDir: 目录不存在时返回空摘要而不是抛错', () => {
  const missing = path.join(os.tmpdir(), 'am-build-info-missing-' + Date.now());
  const result = summarizeBuildDir(missing);
  assert.equal(result.fileCount, 0);
  assert.equal(result.newestMtimeMs, null);
  assert.equal(result.newestFile, null);
});

test('readBuildInfo: 指向本仓库 dist 且字段自洽', () => {
  const info = readBuildInfo();
  assert.ok(['current', 'stale', 'unknown'].includes(info.status));
  assert.match(info.distRoot.replace(/\\/g, '/'), /(^|\/)dist$/);
  assert.ok(Number.isFinite(Date.parse(info.loadedAt)));
  assert.ok(info.loadedNewestFile === null || !path.isAbsolute(info.loadedNewestFile));
});
