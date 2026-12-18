/** Guardrail rules: hygiene/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode } from '../lib.mjs';
import { PROCESS_EXIT_ALLOWLIST } from '../config.mjs';
import { isThenable, typedView } from '../typed.mjs';

export default [
  {
    id: 'hygiene/no-empty-catch',
    title: '禁止空 catch（静默吞错）',
    why: '空 catch 让失败不可观测：缓存与磁盘不一致、清理失败、进程残留都无人知晓，违反「绝不伪造成功或静默降级」。',
    fix: '二选一：(a) 记录到事件/日志后继续（emitEvent / onWarning / console.warn 到 stderr）；(b) 重新抛出或返回带 error 的结构化结果。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        forEachNode(file.sf, function (node) {
          if (ts.isCatchClause(node) && node.block.statements.length === 0) {
            out.push(violation(file, ruleId, node, { detail: 'catch block has no statements' }));
          }
        });
      }
      return out;
    },
  },
  {
    id: 'hygiene/no-silent-rejection',
    title: '禁止静默吞掉错误（空 catch / .catch(() => {}) / 空事件处理器）',
    why: '把失败交给空处理器等于把错误删掉：会话清理、worktree 删除、配置落盘失败全部不可观测。',
    fix: '把错误交给能记录的地方（reportDiagnostic / reportCleanupFailure / console.warn 到 stderr / 聚合到 shutdown 结果）；确实无害的清理需在 baseline.json 写明原因。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        forEachNode(file.sf, function (node) {
          if (!ts.isCallExpression(node)) return;
          if (!ts.isPropertyAccessExpression(node.expression)) return;
          const method = node.expression.name.text;
          if (method !== 'catch' && method !== 'on' && method !== 'once' && method !== 'addListener') return;
          const handler =
            method === 'catch' ? node.arguments[0] : node.arguments[1];
          if (!handler) return;
          let empty = false;
          if (ts.isArrowFunction(handler)) {
            if (ts.isBlock(handler.body)) empty = handler.body.statements.length === 0;
            else {
              const body = handler.body;
              empty =
                (ts.isIdentifier(body) && (body.text === 'undefined' || body.text === 'void')) ||
                body.kind === ts.SyntaxKind.NullKeyword;
            }
          } else if (ts.isFunctionExpression(handler)) {
            empty = handler.body.statements.length === 0;
          }
          if (empty) {
            const chain = node.expression.expression.getText(file.sf);
            out.push(
              violation(file, ruleId, node, {
                snippet: chain + '.' + method + '(empty handler)',
                detail: 'error or event failure swallowed by an empty handler',
              }),
            );
          }
        });
      }
      return out;
    },
  },
  {
    id: 'hygiene/no-process-exit',
    title: '库代码禁止 process.exit()',
    why: 'process.exit 会截断未 flush 的 stdout，并让宿主进程无法回收；CLI 成功退出必须用 process.exitCode。',
    fix: '库代码抛出带错误码的异常；CLI 在 main() 末尾设置 process.exitCode，只在参数解析失败时 exit(1)。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (PROCESS_EXIT_ALLOWLIST[file.rel]) continue;
        const isCli = /\/src\/cli[^/]*\.ts$/.test(file.rel);
        forEachNode(file.sf, function (node) {
          if (!ts.isCallExpression(node)) return;
          if (node.expression.getText(file.sf) !== 'process.exit') return;
          const arg = node.arguments[0];
          const exitCode = arg === undefined ? 0 : Number(arg.getText(file.sf));
          if (!Number.isFinite(exitCode) || exitCode === 0) {
            out.push(
              violation(file, ruleId, node, {
                detail: 'process.exit(0) truncates buffered stdout; set process.exitCode instead',
              }),
            );
          } else if (!isCli) {
            out.push(violation(file, ruleId, node, { detail: 'non-zero process.exit() outside a cli*.ts entry' }));
          }
        });
      }
      return out;
    },
  },
{
    id: 'hygiene/no-floating-promise',
    title: 'Promise 必须 await / return / 挂上 rejection 处理（Node 侧 void 也不算处理）',
    why: '没人接的 Promise 一旦 reject：Node 宿主里是 unhandledRejection（默认直接结束进程，否则只剩一行无法追溯的日志），UI 里错误悄悄消失。仓库里没有任何进程级兜底。',
    fix: 'await 它；或 return 给调用方；或 .catch(err => 记录到能看见的地方：reportDiagnostic / onWarning / emitEvent)；只想在结束时做清理就用 @agent-mesh/wire 的 onSettled(p, cb)，不要 void p.finally(cb)。UI 里确属「发出去不管」的调用可写 void，Node 侧（packages/*/src）不行。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const [scope, files, voidIsHandled] of [['src', ctx.srcFiles, false], ['ui', ctx.uiSrcFiles || [], true]]) {
        if (files.length === 0) continue;
        const view = typedView(ctx, scope);
        for (const file of files) {
          const sf = view.sourceFile(file);
          if (!sf) continue;
          forEachNode(sf, function (node) {
            if (!ts.isExpressionStatement(node)) return;
            let expr = node.expression;
            const voided = ts.isVoidExpression(expr);
            if (voided) {
              if (voidIsHandled) return;
              expr = expr.expression;
            }
            if (!ts.isCallExpression(expr) && !ts.isAwaitExpression(expr) && !ts.isNewExpression(expr)) return;
            if (ts.isAwaitExpression(expr) || hasRejectionHandler(expr)) return;
            if (!isThenable(view.checker, view.checker.getTypeAtLocation(expr))) return;
            out.push(
              violation({ ...file, sf }, ruleId, node, {
                detail: (voided ? 'void does not handle a rejection: ' : 'promise is neither awaited nor handled: ') +
                  expr.getText(sf).slice(0, 80),
              }),
            );
          });
        }
      }
      return out;
    },
  },
];

/** p.catch(h), p.then(ok, h), and .finally(...) chained on a handled promise. */
function hasRejectionHandler(expr) {
  if (!ts.isCallExpression(expr) || !ts.isPropertyAccessExpression(expr.expression)) return false;
  const method = expr.expression.name.text;
  if (method === 'catch') return expr.arguments.length > 0;
  if (method === 'then') return expr.arguments.length >= 2;
  if (method === 'finally') return hasRejectionHandler(expr.expression.expression);
  return false;
}
