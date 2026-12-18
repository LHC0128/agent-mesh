/** Guardrail rules: ui/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { lineOf, violation, forEachNode, stringLiteralsOf } from '../lib.mjs';

function splitTopLevel(input, delimiter) {
  const parts = [];
  let paren = 0;
  let bracket = 0;
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(') paren += 1;
    else if (ch === ')' && paren > 0) paren -= 1;
    else if (ch === '[') bracket += 1;
    else if (ch === ']' && bracket > 0) bracket -= 1;
    else if (ch === delimiter && paren === 0 && bracket === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function targetsHostSlotWrapper(selector) {
  const trimmed = selector.trim();
  if (!trimmed) return false;
  let paren = 0;
  let bracket = 0;
  let lastCombinator = -1;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '(') paren += 1;
    else if (ch === ')' && paren > 0) paren -= 1;
    else if (ch === '[') bracket += 1;
    else if (ch === ']' && bracket > 0) bracket -= 1;
    else if (
      paren === 0 &&
      bracket === 0 &&
      (ch === ' ' || ch === '\t' || ch === '\n' || ch === '>' || ch === '+' || ch === '~')
    ) {
      lastCombinator = i;
    }
  }
  const subject = trimmed.slice(lastCombinator + 1);
  let topLevelSubject = '';
  paren = 0;
  for (let i = 0; i < subject.length; i += 1) {
    const ch = subject[i];
    if (ch === '(') paren += 1;
    else if (ch === ')' && paren > 0) paren -= 1;
    else if (paren === 0) topLevelSubject += ch;
  }
  return /\[data-(?:slot|chain-overlay-fallback)\b/.test(topLevelSubject);
}

/** CJK script (Han, kana, Hangul, CJK punctuation); fullwidth symbols such as '＋' are not copy. */
const CJK_SCRIPT_RE = /[　-〿぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/;

/** Panel dictionaries: the only ui/src files that may hold user-facing CJK copy. */
const UI_DICTIONARY_DIR_RE = /\/ui\/src\/i18n\/(?:zh|en)\//;

const UI_NO_CJK_LITERAL_RULE = {
  id: 'ui/no-cjk-literal',
  title: '界面文案只能来自 zh/en 字典：ui/src 的字符串与模板字面量不得含中日韩文字',
  why:
    '面板跟随宿主语言渲染（zh/en）。硬编码的中文字面量绕过字典，英文宿主用户会看到中英混杂；' +
    '且 en 字典的类型由 zh 推导，只有进了字典的文案才会被「缺键即编译失败」守住。',
  fix:
    '把文案加到 ui/src/i18n/zh/<领域>.ts，并在 ui/src/i18n/en/<领域>.ts 写对应英文（同名键，类型会强制两边一致），' +
    "源码改为 tr('<领域>.<键>', { 具名参数 })；拼接的半句改成带 {name} 占位符的整句。表驱动标签存 PlainMsgKey 并在渲染时 tr()，不要在模块顶层求值。" +
    '注释、日志与发给服务端/模型的协议文本不属于界面文案：日志写英文；需要匹配服务端中文消息时用正则字面量（不在本规则范围）。',
  check(ctx) {
    const ruleId = this.id;
    const out = [];
    for (const file of ctx.uiSrcFiles || []) {
      if (!file.sf || UI_DICTIONARY_DIR_RE.test('/' + file.rel)) continue;
      forEachNode(file.sf, function (node) {
        const isLiteral =
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node);
        if (!isLiteral || !CJK_SCRIPT_RE.test(node.text)) return;
        out.push(
          violation(file, ruleId, node, {
            snippet: node.text,
            detail: 'user-facing CJK literal outside the zh/en dictionaries',
          }),
        );
      });
    }
    return out;
  },
};

export default [
  {
    id: 'ui/no-any-escape-hatch',
    title: '界面代码禁止 any / ts-ignore 逃生舱',
    why: '界面是唯一直接面向用户的数据边界；any 与忽略注释会让类型检查形同虚设，AI 会沿着最近的写法继续扩散。',
    fix: '为数据补 interface/type（共享契约放 ui/contracts.d.ts 或就近声明），不确定输入用 unknown + 类型守卫收窄；不要用 any 或 @ts-* 忽略。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.uiFiles || []) {
        const escape = file.text.match(/@ts-(?:ignore|expect-error|nocheck)\b/g);
        if (escape) {
          for (const token of new Set(escape)) {
            out.push(
              violation(file, ruleId, null, {
                snippet: token,
                detail: 'TypeScript escape hatch comment',
                fix: 'Fix the type instead of silencing it; add/import a real contract type.',
              }),
            );
          }
        }
        if (!file.sf) continue;
        forEachNode(file.sf, function (node) {
          if (node.kind !== ts.SyntaxKind.AnyKeyword) return;
          out.push(
            violation(file, ruleId, node, {
              snippet: 'any',
              detail: 'explicit any type',
              fix: 'Use a named interface or unknown + type guard; never any.',
            }),
          );
        });
      }
      return out;
    },
  },
  {
    id: 'ui/host-slot-display-important',
    title: 'DSH 宿主槽位的 display 覆写必须带 !important',
    why:
      'DSH 宿主会给 [data-slot="..."] 和 [data-chain-overlay-fallback="..."] 槽位容器写入内联 style="display: contents|none"。' +
      '样式表里不带 !important 的 display 规则会被内联样式静默压掉，导致原生空 viewArea 留在 flex 流里抢走半屏高度（对话内容下移到屏幕中间）。',
    fix:
      '在覆写 [data-slot="..."] 或 [data-chain-overlay-fallback="..."] 的 display 声明末尾加上 !important（例如 display:none !important）。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.uiSrcFiles || []) {
        if (!file.sf) continue;
        for (const literal of stringLiteralsOf(file)) {
          const text = literal.text;
          if (!/data-(?:slot|chain-overlay-fallback)\b/.test(text)) continue;
          const stripped = text.replace(/\/\*[\s\S]*?\*\//g, function (comment) {
            return comment.replace(/[^\n]/g, ' ');
          });
          const baseLine = lineOf(file, literal);
          const ruleRe = /([^{};@]+)\{([^{}]+)\}/g;
          let match;
          while ((match = ruleRe.exec(stripped)) !== null) {
            const rawSelector = match[1];
            const rawBody = match[2];
            const slotSelector = splitTopLevel(rawSelector, ',').find(targetsHostSlotWrapper);
            if (!slotSelector) continue;
            for (const decl of rawBody.split(';')) {
              const displayMatch = decl.match(/^\s*display\s*:\s*(.+?)\s*$/i);
              if (!displayMatch) continue;
              const value = displayMatch[1];
              if (/!\s*important\s*$/i.test(value)) continue;
              const lineOffset = stripped.slice(0, match.index).split('\n').length - 1;
              out.push(
                violation(file, ruleId, literal, {
                  line: baseLine + lineOffset,
                  snippet: slotSelector.trim() + '{display:' + value + '}',
                  detail: 'host slot wrapper display override lacks !important and is silently ignored over DSH inline style',
                }),
              );
            }
          }
        }
      }
      return out;
    },
  },
  UI_NO_CJK_LITERAL_RULE,
];
