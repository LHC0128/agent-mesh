/** Guardrail rules: tests/*. Each rule carries { id, title, why, fix, check }. */
import { violation } from '../lib.mjs';
import ts from 'typescript';
import { inLoop, parsedTest, sleepMs } from '../test-sleep.mjs';
import { TEST_FIXED_SLEEP_MS } from '../config.mjs';

export default [
  {
    id: 'tests/pretest-build',
    title: '测试前必须构建（禁止测旧 dist）',
    why: '测试从 ../dist 导入；不先 build 会静默验证旧产物，绿灯不可信，改动等于没验证。',
    fix: '在该包 package.json 加 "pretest": "pnpm run build"，或让测试直接导入 src（需构建工具支持）。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const pkg of ctx.packages.values()) {
        if (!pkg.json || !pkg.json.scripts) continue;
        const testScript = String(pkg.json.scripts.test || '');
        if (!testScript.includes('--test')) continue;
        const distImports = ctx.testFiles.filter(function (f) {
          return f.pkg === pkg.dirName && /from ['"]\.\.\/dist\//.test(f.text);
        });
        if (distImports.length === 0) continue;
        const pretest = String(pkg.json.scripts.pretest || '');
        if (/build|tsc/.test(pretest)) continue;
        const scriptFile = {
          rel: 'packages/' + pkg.dirName + '/package.json',
          sf: null,
          text: JSON.stringify(pkg.json, null, 2),
        };
        out.push(
          violation(scriptFile, ruleId, null, {
            snippet: '"scripts": { "test": ' + JSON.stringify(testScript) + ' } (no pretest build)',
            detail: distImports.length + ' test file(s) import ../dist but pretest does not build',
            fix: 'Add "pretest": "pnpm run build" to packages/' + pkg.dirName + '/package.json.',
          }),
        );
      }
      return out;
    },
  },
  {
    id: 'tests/no-hand-rolled-wait',
    title: '测试里不手写轮询循环、不用固定时长 sleep 等结果',
    why: '每个测试文件各抄一份 deadline+sleep 循环（曾有 19 个文件约 40 处），AI 会继续照抄；固定 sleep 等结果在机器忙时偶发失败、平时又白白拖慢测试。',
    fix: "import { waitFor, tick } from '<相对路径>/tools/test-support/wait.mjs'；等条件用 await waitFor(() => 条件, { label })，只需让出一轮事件循环用 await tick()。tests/fixtures/ 里模拟慢 agent 的 sleep 不受限。",
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.testFiles) {
        if (file.rel.includes('/tests/fixtures/')) continue;
        const sf = parsedTest(file);
        const target = { ...file, sf };
        (function visit(node) {
          if (ts.isAwaitExpression(node)) {
            const ms = sleepMs(node);
            if (ms !== null && inLoop(node)) {
              out.push(violation(target, ruleId, node, { detail: 'hand-rolled poll loop: use waitFor()' }));
            } else if (ms !== null && ms >= TEST_FIXED_SLEEP_MS) {
              out.push(violation(target, ruleId, node, { detail: 'fixed ' + ms + 'ms sleep waits for an outcome by guessing: use waitFor()' }));
            }
          }
          ts.forEachChild(node, visit);
        })(sf);
      }
      return out;
    },
  },
];
