/** Guardrail rules: dup/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode } from '../lib.mjs';
import { CANONICAL_HELPERS } from '../config.mjs';

function declaredName(node) {
  if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.initializer &&
    (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
  ) {
    return node.name.text;
  }
  return undefined;
}

/** `x instanceof Error ? x.message : String(x)` with the same operand on all three sides. */
function isInlineErrorMessage(node, sf) {
  if (!ts.isConditionalExpression(node)) return false;
  const cond = node.condition;
  if (!ts.isBinaryExpression(cond) || cond.operatorToken.kind !== ts.SyntaxKind.InstanceOfKeyword) return false;
  if (!ts.isIdentifier(cond.right) || cond.right.text !== 'Error') return false;
  const operand = cond.left.getText(sf);
  const whenTrue = node.whenTrue;
  const whenFalse = node.whenFalse;
  return (
    ts.isPropertyAccessExpression(whenTrue) &&
    whenTrue.name.text === 'message' &&
    whenTrue.expression.getText(sf) === operand &&
    ts.isCallExpression(whenFalse) &&
    ts.isIdentifier(whenFalse.expression) &&
    whenFalse.expression.text === 'String' &&
    whenFalse.arguments.length === 1 &&
    whenFalse.arguments[0].getText(sf) === operand
  );
}

export default [
  {
    id: 'dup/canonical-helper',
    title: '边界 helper 只有一个家：类型守卫/错误文本/JSON 输入一律从 @agent-mesh/wire 导入',
    why:
      '同一个 helper 在 8 个文件各抄一份（isRecord ×8、describeError ×3、errorMessage 内联 ×45），AI 会继续抄最近的那份；' +
      '副本迟早分叉——两个 optionalString 对空串和错类型的处理已经不一致，同一个输入在 HTTP 与 MCP 入口得到不同结果。',
    fix:
      "删除本地定义，改为 import { <name> } from '@agent-mesh/wire'；内联的 x instanceof Error ? x.message : String(x) 改成 errorMessage(x)。" +
      '语义确实不同的函数请换一个说明差异的名字（例如 describeAcpError），不要复用这些名字。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (!file.sf) continue;
        forEachNode(file.sf, function (node) {
          const name = declaredName(node);
          if (name && Object.prototype.hasOwnProperty.call(CANONICAL_HELPERS, name) && CANONICAL_HELPERS[name] !== file.rel) {
            out.push(
              violation(file, ruleId, node.name, {
                snippet: 'local helper ' + name + '()',
                detail: name + ' is owned by ' + CANONICAL_HELPERS[name],
                fix: "Delete it and import { " + name + " } from '@agent-mesh/wire' (owner: " + CANONICAL_HELPERS[name] + ').',
              }),
            );
          }
          if (isInlineErrorMessage(node, file.sf) && CANONICAL_HELPERS.errorMessage !== file.rel) {
            out.push(
              violation(file, ruleId, node, {
                detail: 'inline copy of errorMessage()',
                fix: "Use errorMessage(" + node.condition.left.getText(file.sf) + ") from '@agent-mesh/wire'.",
              }),
            );
          }
        });
      }
      return out;
    },
  },
];
