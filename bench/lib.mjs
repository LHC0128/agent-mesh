// Shared helpers for the read-only baseline benchmarks.
// Every benchmark must be zero-inference (no session/prompt) and must never write
// outside an os.tmpdir() scratch directory.
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';

export const execFileAsync = promisify(execFile);

export function round(value) {
  return Math.round(value * 100) / 100;
}

export function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return null;
  const pick = (p) => sorted[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))];
  return {
    n,
    min: round(sorted[0]),
    median: round(pick(0.5)),
    p95: round(pick(0.95)),
    max: round(sorted[n - 1]),
    mean: round(sorted.reduce((a, b) => a + b, 0) / n),
  };
}

export async function timed(fn) {
  const started = performance.now();
  const value = await fn();
  return { ms: performance.now() - started, value };
}

export async function tempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

export async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

export async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-bench-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Bench']);
  await git(repo, ['config', 'user.email', 'bench@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Bench Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { repo, root };
}

export function kb(bytes) {
  return Math.round((bytes / 1024) * 10) / 10;
}

export function report(name, data) {
  console.log(`##RESULT## ${name} ${JSON.stringify(data)}`);
}
