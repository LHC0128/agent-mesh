/** Guardrail rules: tests/*. Each rule carries { id, title, why, fix, check }. */
import { violation } from '../lib.mjs';
import ts from 'typescript';
import { inLoop, parsedTest, sleepMs } from '../test-sleep.mjs';
import { TEST_FIXED_SLEEP_MS } from '../config.mjs';

/** `await fs.mkdtemp(path.join(os.tmpdir(), …))`, optionally inside `fs.realpath(…)`. */
function isTmpdirMkdtemp(expr) {
  let node = expr;
  for (;;) {
    if (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
    else if (ts.isCallExpression(node) && /^realpath(Sync)?$/.test(calleeName(node)) && node.arguments[0]) node = node.arguments[0];
    else break;
  }
  if (!ts.isCallExpression(node) || !/^mkdtemp(Sync)?$/.test(calleeName(node))) return false;
  const joined = node.arguments[0];
  if (!joined || !ts.isCallExpression(joined) || calleeName(joined) !== 'join') return false;
  const first = joined.arguments[0];
  return Boolean(first && ts.isCallExpression(first) && calleeName(first) === 'tmpdir');
}

function calleeName(call) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return '';
}

function enclosingFunction(node) {
  let cur = node.parent;
  while (cur && !ts.isFunctionLike(cur) && !ts.isSourceFile(cur)) cur = cur.parent;
  return cur;
}

/** The identifier a `git(<dir>, ['init', …])` / `execFile('git', ['init'], { cwd: <dir> })` call initializes, or null. */
function gitInitTarget(call) {
  const initsRepo = call.arguments.some(function (arg) {
    return ts.isArrayLiteralExpression(arg) && arg.elements[0] && ts.isStringLiteralLike(arg.elements[0]) &&
      arg.elements[0].text === 'init';
  });
  if (!initsRepo) return null;
  for (const arg of call.arguments) {
    if (ts.isIdentifier(arg)) return arg.text;
    if (ts.isObjectLiteralExpression(arg)) {
      for (const prop of arg.properties) {
        if (prop.name && ts.isIdentifier(prop.name) && prop.name.text === 'cwd') {
          if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.initializer)) return prop.initializer.text;
          if (ts.isShorthandPropertyAssignment(prop)) return 'cwd';
        }
      }
    }
  }
  return null;
}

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
  {
    id: 'tests/own-worktree-parent',
    title: '测试仓库必须有自己的父目录，不碰共享的 .agent-mesh-worktrees',
    why: 'createWorktree 默认把 worktree 放在 <dirname(repo)>/.agent-mesh-worktrees。仓库直接建在 os.tmpdir() 下时，所有并行测试文件共用 tmpdir/.agent-mesh-worktrees；web-panel 与 orchestration 测试在 finally 里整删它，满载时删掉对方正在建的 worktree，spawn 偶发 500。',
    fix: "const root = await fs.mkdtemp(path.join(os.tmpdir(), 'x-root-')); const repo = path.join(root, 'repo'); 在 repo 里 git init，清理时只删 root。不要删除 .agent-mesh-worktrees。",
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.testFiles) {
        const sf = parsedTest(file);
        const target = { ...file, sf };
        const tmpChildren = new Map(); // enclosing function → names of dirs made directly in os.tmpdir()
        (function collect(node) {
          if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && isTmpdirMkdtemp(node.initializer)) {
            const fn = enclosingFunction(node);
            if (!tmpChildren.has(fn)) tmpChildren.set(fn, new Set());
            tmpChildren.get(fn).add(node.name.text);
          }
          ts.forEachChild(node, collect);
        })(sf);
        (function visit(node) {
          if (ts.isCallExpression(node)) {
            const name = gitInitTarget(node);
            const names = name && tmpChildren.get(enclosingFunction(node));
            if (names && names.has(name)) {
              out.push(violation(target, ruleId, node, { detail: 'git repo "' + name + '" is a direct child of os.tmpdir(): its worktrees share tmpdir/.agent-mesh-worktrees with every parallel test' }));
            }
            if (/^rm(Sync)?$/.test(calleeName(node)) && node.arguments.some(function (arg) { return arg.getText(sf).includes('.agent-mesh-worktrees'); })) {
              out.push(violation(target, ruleId, node, { detail: 'deletes a .agent-mesh-worktrees folder, which other repos in the same parent use too: delete the test\'s own root' }));
            }
          }
          ts.forEachChild(node, visit);
        })(sf);
      }
      return out;
    },
  },
];
