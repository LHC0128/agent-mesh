/** Guardrail rules: types/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode } from '../lib.mjs';
import { STRICT_COMPILER_FLAGS } from '../config.mjs';
import { typedView } from '../typed.mjs';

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
  {
    id: 'types/no-double-cast',
    title: '禁止 `as unknown as T` 双重断言',
    why: '双重断言把任意类型硬说成 T，编译器从此不再检查这条路径；它是「类型对不上」时最省事、也最容易被照抄的逃生口。',
    fix: '按来源选正确做法：外部数据用 isRecord / 专用类型守卫收窄；宿主注入的全局用 declare global 声明；SDK 已有的方法直接调用；泛型返回用函数重载。确属单一已知事实（如 Readable.toWeb 的 any）时写单次 as 并注释原因。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of [...ctx.srcFiles, ...(ctx.uiSrcFiles || [])]) {
        forEachNode(file.sf, function (node) {
          if (!ts.isAsExpression(node)) return;
          let inner = node.expression;
          while (ts.isParenthesizedExpression(inner)) inner = inner.expression;
          if (ts.isAsExpression(inner) && inner.type.kind === ts.SyntaxKind.UnknownKeyword) {
            out.push(violation(file, ruleId, node, { detail: 'as unknown as ' + node.type.getText(file.sf) }));
          }
        });
      }
      return out;
    },
  },
  {
    id: 'types/exhaustive-switch',
    title: '对有限字面量联合做 switch 且没有 default 时，必须覆盖每个成员',
    why: '联合类型新增一个成员（新事件、新状态）时，没有 default 的 switch 会静默跳过它，编译和测试都不会提醒。',
    fix: '补上缺失的 case；或加 default 分支并在其中显式处理（抛出带说明的 Error，或写明为何忽略）。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const [scope, files] of [['src', ctx.srcFiles], ['ui', ctx.uiSrcFiles || []]]) {
        if (files.length === 0) continue;
        const view = typedView(ctx, scope);
        for (const file of files) {
          const sf = view.sourceFile(file);
          if (!sf) continue;
          forEachNode(sf, function (node) {
            if (!ts.isSwitchStatement(node)) return;
            if (node.caseBlock.clauses.some(ts.isDefaultClause)) return;
            const missing = missingCases(view.checker, node);
            if (missing.length === 0) return;
            out.push(violation({ ...file, sf }, ruleId, node.expression, { detail: 'switch misses ' + missing.join(' | ') }));
          });
        }
      }
      return out;
    },
  },
];

const FINITE = ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral | ts.TypeFlags.BooleanLiteral |
  ts.TypeFlags.EnumLiteral | ts.TypeFlags.Undefined | ts.TypeFlags.Null;

/** Members of a finite literal-union discriminant that no case covers ([] when not a finite union). */
function missingCases(checker, node) {
  const type = checker.getTypeAtLocation(node.expression);
  const members = type.isUnion() ? type.types : [type];
  if (members.length < 2 || !members.every((member) => (member.flags & FINITE) !== 0)) return [];
  const covered = new Set(
    node.caseBlock.clauses.filter(ts.isCaseClause).map((clause) => checker.typeToString(checker.getTypeAtLocation(clause.expression))),
  );
  return members.map((member) => checker.typeToString(member)).filter((name) => !covered.has(name));
}
