/** Guardrail rules: boundary/*. Each rule carries { id, title, why, fix, check }. */
import path from 'node:path';
import ts from 'typescript';
import { violation, importsOf, forEachNode } from '../lib.mjs';
import { PACKAGE_LAYERS } from '../config.mjs';

function findPackageCycles(edges, packages) {
  const cycles = [];
  const visiting = new Set();
  const visited = new Set();
  const stack = [];
  function dfs(pkg) {
    if (visiting.has(pkg)) {
      const start = stack.indexOf(pkg);
      const pathNodes = stack.slice(start).concat([pkg]);
      const cycleEdges = [];
      for (let i = 0; i < pathNodes.length - 1; i += 1) {
        const from = pathNodes[i];
        const to = pathNodes[i + 1];
        const edge = (edges.get(from) || []).find(function (e) {
          return e.targetPkg === to;
        });
        if (edge) cycleEdges.push(edge);
      }
      cycles.push({ path: pathNodes, edges: cycleEdges });
      return;
    }
    if (visited.has(pkg)) return;
    visiting.add(pkg);
    stack.push(pkg);
    for (const edge of edges.get(pkg) || []) dfs(edge.targetPkg);
    stack.pop();
    visiting.delete(pkg);
    visited.add(pkg);
  }
  for (const pkg of packages.keys()) dfs(pkg);
  return cycles;
}

export default [
  {
    id: 'boundary/package-imports',
    title: '跨包边界：只允许声明过的包依赖，且只允许从包入口导入',
    why: '深导入/未声明依赖会绕过包的公共 API，让任意内部实现变成事实协议；AI 会把它当作可复用模版继续扩散。',
    fix:
      '改为从包入口导入（例如 @agent-mesh/acp-core）；若确实需要新依赖，先在 packages/<pkg>/package.json 声明 workspace:* 并更新 tools/guardrails/config.mjs 的 PACKAGE_LAYERS。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      const edges = new Map();
      for (const file of ctx.srcFiles) {
        const ownPkg = file.pkg;
        const layer = PACKAGE_LAYERS[ownPkg];
        for (const imp of importsOf(file)) {
          const spec = imp.spec;
          if (spec.startsWith('@agent-mesh/')) {
            const parts = spec.split('/');
            const targetPkg = parts[1];
            const targetName = '@agent-mesh/' + targetPkg;
            if (parts.length > 2) {
              out.push(
                violation(file, ruleId, imp.node, {
                  snippet: 'import ... from ' + JSON.stringify(spec),
                  detail: 'deep import into package internals',
                  fix: 'Use the package entry: import { X } from ' + JSON.stringify(targetName) + '.',
                }),
              );
              continue;
            }
            if (!ctx.packages.has(targetPkg)) {
              out.push(
                violation(file, ruleId, imp.node, {
                  snippet: 'import ... from ' + JSON.stringify(spec),
                  detail: 'unknown workspace package ' + JSON.stringify(targetName),
                  fix: 'Fix the package name or add the package to the workspace and PACKAGE_LAYERS.',
                }),
              );
              continue;
            }
            const declared = ctx.packages.get(ownPkg).deps || [];
            const allowed = (layer && layer.internalDeps) || [];
            if (!declared.includes(targetName) || !allowed.includes(targetPkg)) {
              out.push(
                violation(file, ruleId, imp.node, {
                  snippet: 'import ... from ' + JSON.stringify(spec),
                  detail:
                    'dependency not declared ("' + targetName + '") or layer-forbidden (' + ownPkg + ' -> ' + targetPkg + ')',
                  fix:
                    'Declare it in packages/' + ownPkg + '/package.json dependencies (workspace:*) AND add ' +
                    JSON.stringify(targetPkg) +
                    ' to PACKAGE_LAYERS.' +
                    ownPkg +
                    '.internalDeps; otherwise invert the dependency.',
                }),
              );
            }
            if (!edges.has(ownPkg)) edges.set(ownPkg, []);
            edges.get(ownPkg).push({ targetPkg, file });
          } else if (spec.startsWith('.')) {
            const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file.rel), spec));
            if (!resolved.startsWith('packages/' + ownPkg + '/src/')) {
              out.push(
                violation(file, ruleId, imp.node, {
                  snippet: 'import ... from ' + JSON.stringify(spec),
                  detail: 'relative import escapes the package src root',
                  fix: 'Keep relative imports inside packages/' + ownPkg + '/src/ or import through the package entry.',
                }),
              );
            }
            if (spec.includes('/dist/') || spec.includes('/src/') || spec.endsWith('.ts')) {
              out.push(
                violation(file, ruleId, imp.node, {
                  snippet: 'import ... from ' + JSON.stringify(spec),
                  detail: 'imports a build artifact or source file directly',
                  fix: 'Import the package entry (package name) instead of dist/ or src/ paths.',
                }),
              );
            }
          }
        }
      }
      for (const cycle of findPackageCycles(edges, ctx.packages)) {
        const first = cycle.edges[0];
        out.push(
          violation(first.file, ruleId, null, {
            snippet: 'package cycle: ' + cycle.path.join(' -> '),
            detail: 'workspace package dependency cycle',
            fix: 'Break the cycle by moving the shared contract into a lower-layer package or accepting a callback port.',
          }),
        );
      }
      return out;
    },
  },
  {
    id: 'boundary/no-json-parse-cast',
    title: '外部 JSON 不得直接 as 成具体类型：先得到 unknown，再用守卫收窄',
    why:
      'JSON.parse(x) as T 让编译器相信外部输入已经是 T：一行 null、一个数字或一个数组就会在 .id/.method 处抛 TypeError。' +
      'Codex 的一行 "null" 会在 stdout data 回调里炸掉进程；MCP 服务收到 [null] 会 500 而不是 400。',
    fix:
      "包代码用 parseJson(text)（@agent-mesh/wire，返回 unknown），界面用 JSON.parse(text) as unknown；" +
      '再用 isRecord / 专用守卫（例如 swarm-mcp 的 toJsonRpcMessage、parseJsonRpcBody）收窄，非法输入走显式错误分支。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of (ctx.srcFiles || []).concat(ctx.uiSrcFiles || [])) {
        if (!file.sf) continue;
        forEachNode(file.sf, function (node) {
          if (!ts.isAsExpression(node) && !ts.isTypeAssertionExpression(node)) return;
          let inner = node.expression;
          while (ts.isParenthesizedExpression(inner)) inner = inner.expression;
          if (!ts.isCallExpression(inner) || inner.expression.getText(file.sf) !== 'JSON.parse') return;
          if (node.type.kind === ts.SyntaxKind.UnknownKeyword) return;
          out.push(
            violation(file, ruleId, node, {
              detail: 'JSON.parse result asserted to ' + node.type.getText(file.sf),
            }),
          );
        });
      }
      return out;
    },
  },
];
