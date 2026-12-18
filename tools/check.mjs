#!/usr/bin/env node
/**
 * Single verification entry: pnpm check
 *
 * Runs, in order:
 *   0. hooks                - make sure the commit gates (.githooks) are active in this checkout
 *   1. guardrail self-test  - every rule must reject its own negative fixture
 *   2. build                - tsc per package (types + unused locals/params = dead code)
 *   3. guardrail scan       - package boundaries, red lines, dangerous defaults,
 *                             orphan modules, test freshness, AI doc surface/budget, ratchet
 *   4. tools tests          - host (dsh web / desktop) install/build/runtime verdicts
 *   5. UI build             - strict UI types + generated client.js
 *   6. tests                - every package test suite (each has a pretest build)
 *
 * Exit code 1 on the first failing step. Failures print the exact command to re-run.
 */
import { spawnSync } from 'node:child_process';

const isWindows = process.platform === 'win32';
const pnpm = isWindows ? 'pnpm.cmd' : 'pnpm';

const steps = [
  {
    id: 'hooks',
    title: '提交门禁钩子已启用（pre-commit 护栏 + commit-msg 门禁）',
    cmd: process.execPath,
    args: ['tools/install-hooks.mjs'],
    fix: '运行 node tools/install-hooks.mjs；若 core.hooksPath 被设成别的目录，改回 .githooks。',
  },
  {
    id: 'rules',
    title: '护栏自证（每条规则必须有负例拦截）',
    cmd: process.execPath,
    args: ['tools/guardrails/selftest.mjs'],
    fix: '规则本身失效：先修 tools/guardrails/rules/ 或 selftest/，不要绕过。',
  },
  {
    id: 'build',
    title: '构建 + 类型 + 死代码（tsc：noUnusedLocals/Parameters）',
    cmd: pnpm,
    args: ['run', 'build'],
    fix: '按 tsc 报错修 src；类型/未使用符号不做豁免。',
  },
  {
    id: 'guardrails',
    title: '架构边界 / 红线 / 危险默认值 / 文档预算 / 棘轮',
    cmd: process.execPath,
    args: ['tools/guardrails/run.mjs'],
    fix: '按报错里的 WHY/FIX 修代码；历史欠债只能通过 baseline.json 逐条登记（含原因）。',
  },
  {
    id: 'tools',
    title: '工具判定测试（dsh web/桌面版 安装/构建/运行态）',
    cmd: process.execPath,
    args: ['--test', 'tools/tests/*.test.mjs'],
    fix: '修 tools/lib/desktop-status.mjs、tools/lib/dsh-host.mjs 或测试；判定错误会让下一次安装重复给错指令。',
  },
  {
    id: 'ui',
    title: '界面 TS 构建（严格类型 + 生成物一致性）',
    cmd: process.execPath,
    args: ['tools/check-ui.mjs'],
    fix: '按 tsc 报错补真实类型（禁止 any/@ts-ignore）；改完跑 pnpm run build:ui 并提交生成的 ui/client.js。',
  },
  {
    id: 'tests',
    title: '全量测试（每包 pretest 先构建，杜绝测旧 dist）',
    cmd: pnpm,
    args: ['-r', 'test'],
    fix: '修实现或补测试；禁止放宽断言、加 skip 或吞错来过检查。',
  },
];

const startedAt = Date.now();
const failures = [];

for (const step of steps) {
  console.log('');
  console.log('==> [' + step.id + '] ' + step.title);
  const stepStarted = Date.now();
  const result = spawnSync(step.cmd, step.args, {
    stdio: 'inherit',
    cwd: process.cwd(),
    env: process.env,
    shell: isWindows && step.cmd === pnpm,
    windowsHide: true,
  });
  const ms = Date.now() - stepStarted;
  if (result.status !== 0) {
    failures.push({ step, ms, status: result.status, signal: result.signal });
    console.error('');
    console.error('<== [' + step.id + '] FAILED after ' + ms + 'ms');
    console.error('    FIX: ' + step.fix);
    break;
  }
  console.log('<== [' + step.id + '] OK (' + ms + 'ms)');
}

const totalMs = Date.now() - startedAt;
if (failures.length > 0) {
  console.error('');
  console.error('[check] FAILED at step ' + failures[0].step.id + ' after ' + totalMs + 'ms');
  process.exitCode = 1;
} else {
  console.log('');
  console.log('[check] OK - all gates passed in ' + totalMs + 'ms');
}
