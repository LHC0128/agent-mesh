/** Shared detection for tests/no-hand-rolled-wait: what counts as a sleep, and whether it sits in a loop. */
import ts from 'typescript';

const SLEEP_NAMES = new Set(['delay', 'sleep', 'wait', 'pause', 'tick']);

/** Literal milliseconds of `await new Promise(r => setTimeout(r, N))`, `await delay(N)` / `sleep(N)`, or timers/promises `setTimeout(N)`; null when not a sleep. */
export function sleepMs(awaitExpr) {
  const expr = awaitExpr.expression;
  if (ts.isNewExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === 'Promise') {
    const executor = expr.arguments && expr.arguments[0];
    if (!executor || !(ts.isArrowFunction(executor) || ts.isFunctionExpression(executor))) return null;
    const body = executor.body;
    const call = ts.isCallExpression(body)
      ? body
      : ts.isBlock(body) && body.statements.length === 1 && ts.isExpressionStatement(body.statements[0]) &&
          ts.isCallExpression(body.statements[0].expression)
        ? body.statements[0].expression
        : null;
    if (!call || !ts.isIdentifier(call.expression) || call.expression.text !== 'setTimeout') return null;
    return literalMs(call.arguments[1]);
  }
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
    const name = expr.expression.text;
    if (SLEEP_NAMES.has(name) || name === 'setTimeout') return literalMs(expr.arguments[0]);
  }
  return null;
}

function literalMs(arg) {
  if (!arg) return 0;
  if (ts.isNumericLiteral(arg)) return Number(arg.text.replace(/_/g, ''));
  return Infinity; // a computed delay is still a sleep
}

/** True when `node` is inside a loop body of its own function. */
export function inLoop(node) {
  for (let cur = node.parent; cur; cur = cur.parent) {
    if (ts.isFunctionLike(cur)) return false;
    if (ts.isForStatement(cur) || ts.isWhileStatement(cur) || ts.isDoStatement(cur) || ts.isForOfStatement(cur) || ts.isForInStatement(cur)) return true;
  }
  return false;
}

/** The file's SourceFile; test files are .mjs, which the engine does not parse up front. */
export function parsedTest(file) {
  return file.sf || ts.createSourceFile(file.rel, file.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}
