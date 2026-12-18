/** Guardrail rules: api/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode, propertyNameText } from '../lib.mjs';
import { POLICY_MAPPING_ALLOWLIST } from '../config.mjs';

const DESTRUCTIVE_BOOL_KEYS = new Set([
  'dry_run',
  'dryRun',
  'remove_worktree',
  'removeWorktree',
  'delete_branch',
  'deleteBranch',
  'force',
  'prune',
  'auto_commit_dirty',
  'autoCommitDirty',
]);

export default [
  {
    id: 'api/destructive-boolean-coercion',
    title: '破坏性参数禁止 Boolean() 强转（必须严格类型）',
    why: 'Boolean("false") === true：模型/HTTP 传任何真值字符串都会把 dry_run 变成真实合并、把 remove_worktree 变成强删。',
    fix: '用严格解析：值必须是 boolean，否则抛参数错误（fail-closed）；缺省值取安全默认（dryRun 缺省 true、force 缺省 false）。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        forEachNode(file.sf, function (node) {
          if (!ts.isCallExpression(node)) return;
          if (!ts.isIdentifier(node.expression) || node.expression.text !== 'Boolean') return;
          if (node.arguments.length !== 1) return;
          const arg = node.arguments[0];
          if (!ts.isPropertyAccessExpression(arg) || !ts.isIdentifier(arg.expression)) return;
          if (!DESTRUCTIVE_BOOL_KEYS.has(arg.name.text)) return;
          out.push(
            violation(file, ruleId, node, {
              snippet: 'Boolean(' + arg.getText(file.sf) + ')',
              detail: 'destructive flag coerced with Boolean()',
            }),
          );
        });
      }
      return out;
    },
  },
  {
    id: 'api/permission-policy-fail-open',
    title: '权限策略禁止 fail-open 到 auto_allow',
    why: '拼错或未知的权限策略会静默降级为全自动放行，把用户设置的 ask_user/read_only 直接绕过。',
    fix: '非法值必须报参数错误；缺省值必须取用户设置（service.getSettings().defaultPermissionPolicy），映射 workspace_full 时用统一 helper。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (POLICY_MAPPING_ALLOWLIST[file.rel]) continue;
        forEachNode(file.sf, function (node) {
          if (ts.isConditionalExpression(node)) {
            if (!ts.isStringLiteral(node.whenFalse)) return;
            if (node.whenFalse.text !== 'auto_allow') return;
            const test = node.condition.getText(file.sf);
            if (!/permission/i.test(test)) return;
            out.push(
              violation(file, ruleId, node, {
                snippet: 'fallback to ' + JSON.stringify(node.whenFalse.text) + ' (fail-open)',
                detail: 'permission policy falls back to a policy literal instead of failing closed',
              }),
            );
          } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
            if (!ts.isStringLiteral(node.right)) return;
            if (node.right.text !== 'auto_allow') return;
            const left = node.left.getText(file.sf);
            if (!/permission/i.test(left)) return;
            out.push(
              violation(file, ruleId, node, {
                snippet: left + ' ?? ' + JSON.stringify(node.right.text),
                detail: 'permission policy defaults to a policy literal instead of user settings',
              }),
            );
          }
        });
      }
      return out;
    },
  },
  {
    id: 'api/guarded-api-entry',
    title: '本地 API 只能经由带跨站防护的单一入口注册',
    why: '任意网页都能向本机端口发无预检的「简单请求」（text/plain POST）；绕过 createApiHandler 注册的 /agent-mesh/api 处理器没有 Host/Origin/Content-Type 防护，一次跨站请求就可能触发付费模型调用，或在 auto_allow 下让 Agent 执行命令。',
    fix: '不要给 /agent-mesh/api* 单独注册处理器：把接口写成 web-panel.ts / web-swarm-routes.ts 路由表里的 { method, path, handler } 条目，由 register({ kind: \'prefix\', path: \'/agent-mesh/api\', handler: createApiHandler({ routes, trustedHosts }) }) 统一分发。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        // `const API = '/agent-mesh/api'` must not hide the path from the check.
        const constStrings = new Map();
        forEachNode(file.sf, function (node) {
          if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.initializer &&
            (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer))
          ) {
            constStrings.set(node.name.text, node.initializer.text);
          }
        });
        const pathText = function (expr) {
          if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
          if (ts.isTemplateExpression(expr)) return expr.head.text;
          if (ts.isIdentifier(expr)) return constStrings.get(expr.text);
          return undefined;
        };
        forEachNode(file.sf, function (node) {
          if (!ts.isObjectLiteralExpression(node)) return;
          let pathValue;
          let handler;
          let hasKind = false;
          for (const prop of node.properties) {
            if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
            const name = propertyNameText(prop.name);
            const value = ts.isPropertyAssignment(prop) ? prop.initializer : prop.name;
            if (name === 'path') pathValue = pathText(value);
            else if (name === 'handler') handler = value;
            else if (name === 'kind') hasKind = true;
          }
          // A host registration is `register({ kind, path, handler })`; route-table entries
          // ({ method, path, handler }) are dispatched by the guarded handler and stay allowed.
          const parent = node.parent;
          const isRegisterArg =
            ts.isCallExpression(parent) &&
            parent.arguments.includes(node) &&
            ((ts.isPropertyAccessExpression(parent.expression) && parent.expression.name.text === 'register') ||
              (ts.isIdentifier(parent.expression) && parent.expression.text === 'register'));
          if (!hasKind && !isRegisterArg) return;
          if (!handler || typeof pathValue !== 'string' || !pathValue.startsWith('/agent-mesh/api')) return;
          const guarded =
            ts.isCallExpression(handler) &&
            ts.isIdentifier(handler.expression) &&
            handler.expression.text === 'createApiHandler';
          if (guarded) return;
          out.push(
            violation(file, ruleId, node, {
              snippet: 'register ' + pathValue + ' -> ' + handler.getText(file.sf).slice(0, 80),
              detail: 'an /agent-mesh/api handler is registered without the createApiHandler guard',
            }),
          );
        });
      }
      return out;
    },
  },
];
