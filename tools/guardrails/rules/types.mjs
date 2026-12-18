/** Guardrail rules: types/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode } from '../lib.mjs';
import { STRICT_COMPILER_FLAGS } from '../config.mjs';

export default [
  {
    id: 'types/strict-compiler-flags',
    title: '每个包的 tsconfig 必须开启严格编译选项（STRICT_COMPILER_FLAGS）',
    why: '下标越界读到 undefined、漏写 return、switch 贯穿，这几类错误编译器能直接拦住；只要有一个包关着，AI 就会在那里照写不误。',
    fix: '在 tsconfig.base.json（或不继承 base 的 tsconfig 本身）里打开缺少的选项，然后按编译器报错逐个修：for...of / 解构默认值 / 显式判空，不要用 `!` 或 `as` 压掉。',
    check(ctx) {
      const out = [];
      for (const config of ctx.tsconfigs || []) {
        const missing = Object.entries(STRICT_COMPILER_FLAGS)
          .filter(([flag, value]) => config.options[flag] !== value)
          .map(([flag]) => flag);
        if (missing.length === 0) continue;
        out.push({
          file: config.rel,
          line: 1,
          snippet: 'missing ' + missing.join(', '),
          detail: config.rel + ' resolves without ' + missing.join(', '),
        });
      }
      return out;
    },
  },
  {
    id: 'types/no-non-null-assertion',
    title: '禁止非空断言 `x!`',
    why: '开启 noUncheckedIndexedAccess 后，`arr[i]!` 是让编译器闭嘴的最短路径，等于把「这里可能是 undefined」的检查删掉。',
    fix: '改成真实处理：for...of / entries()、解构默认值（const [a = \'\'] = m）、`const x = arr[0]; if (x === undefined) ...`、Map.get 后判空；确属不变量时抛出带说明的 Error。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of [...ctx.srcFiles, ...(ctx.uiSrcFiles || [])]) {
        forEachNode(file.sf, function (node) {
          if (ts.isNonNullExpression(node)) {
            out.push(violation(file, ruleId, node, { detail: 'non-null assertion hides a possibly-undefined value' }));
          }
        });
      }
      return out;
    },
  },
];
