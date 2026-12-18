/** Guardrail rules: deadcode/*. Each rule carries { id, title, why, fix, check }. */
import path from 'node:path';
import { violation, importsOf } from '../lib.mjs';

export default [
  {
    id: 'deadcode/orphan-module',
    title: '死代码：不可达模块',
    why: '没有任何入口引用的模块不会被评审看到，却会随编译产物发布，并作为「可复制样板」误导后续实现。',
    fix: '删除该文件，或从包入口 index.ts 显式重导出（并说明用途）；CLI 入口请命名为 cli*.ts。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const pkg of ctx.packages.values()) {
        const files = ctx.srcFiles.filter(function (f) {
          return f.pkg === pkg.dirName;
        });
        if (files.length === 0) continue;
        const byRel = new Map(
          files.map(function (f) {
            return [f.rel, f];
          }),
        );
        const entries = files.filter(function (f) {
          return /\/src\/(index\.ts|cli[^/]*\.ts)$/.test(f.rel);
        });
        const seen = new Set(
          entries.map(function (f) {
            return f.rel;
          }),
        );
        const queue = entries.slice();
        while (queue.length > 0) {
          const current = queue.pop();
          for (const imp of importsOf(current)) {
            if (!imp.spec.startsWith('.')) continue;
            const resolved = path.posix.normalize(
              path.posix.join(path.posix.dirname(current.rel), imp.spec),
            ).replace(/\.js$/, '.ts');
            if (!byRel.has(resolved) || seen.has(resolved)) continue;
            seen.add(resolved);
            queue.push(byRel.get(resolved));
          }
        }
        for (const file of files) {
          if (seen.has(file.rel)) continue;
          out.push(
            violation(file, ruleId, null, {
              snippet: file.rel + ' is not reachable from any entry point',
              detail: 'module unreachable from index.ts / cli*.ts',
            }),
          );
        }
      }
      return out;
    },
  },
];
