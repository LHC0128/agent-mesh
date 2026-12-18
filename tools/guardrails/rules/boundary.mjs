/** Guardrail rules: boundary/*. Each rule carries { id, title, why, fix, check }. */
import path from 'node:path';
import { violation, importsOf } from '../lib.mjs';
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
];
