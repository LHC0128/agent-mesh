/** Guardrail rules: docs/*. Each rule carries { id, title, why, fix, check }. */
import { sha1, violation } from '../lib.mjs';
import { AI_RULE_SURFACE, ROOT_MARKDOWN_ALLOWLIST, UNIFIED_CHECK_COMMAND } from '../config.mjs';

export default [
  {
    id: 'docs/ai-rule-surface',
    title: '面向 AI 的规则文本必须收敛且受限',
    why: '自然语言规则一旦扩散就与代码漂移；能被机械检查的规则留在文档里会让下一个 Agent 读到过时约束。',
    fix:
      '只允许 AGENTS.md（业务底线 + ' +
      UNIFIED_CHECK_COMMAND +
      ' 入口）和 CLAUDE.md（指向 AGENTS.md）。其它规则写进 tools/guardrails/engine.mjs 的 RULES（由测试证明），字节预算超出时删段落而不是加豁免。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.rootDocs || []) {
        if (ROOT_MARKDOWN_ALLOWLIST.indexOf(file.rel) >= 0) continue;
        out.push(
          violation(file, ruleId, null, {
            snippet: file.rel + ' (root markdown is not allowlisted)',
            detail: 'a new root-level instruction document appeared',
            fix:
              'Root docs are limited to ' +
              ROOT_MARKDOWN_ALLOWLIST.join(', ') +
              '. Put judgment rules in AGENTS.md (single source) and human docs under docs/.',
          }),
        );
      }
      const found = ctx.ruleFiles;
      const configured = Object.keys(AI_RULE_SURFACE);
      for (const file of found) {
        if (!Object.prototype.hasOwnProperty.call(AI_RULE_SURFACE, file.rel)) {
          out.push(
            violation(file, ruleId, null, {
              snippet: file.rel + ' (AI-facing rule file not in allowlist)',
              detail: 'untracked AI rule surface',
            }),
          );
          continue;
        }
        const budget = AI_RULE_SURFACE[file.rel];
        const bytes = Buffer.byteLength(file.text, 'utf8');
        if (bytes > budget) {
          out.push(
            violation(file, ruleId, null, {
              snippet: file.rel + ' is ' + bytes + ' bytes (budget ' + budget + ')',
              detail: 'AI rule document exceeded byte budget',
              fix: 'Delete duplicated/mechanized sections; keep only judgment calls and the ' + UNIFIED_CHECK_COMMAND + ' entry.',
            }),
          );
        }
      }
      for (const rel of configured) {
        const present = found.some(function (f) {
          return f.rel === rel;
        });
        if (!present) {
          out.push({
            rule: ruleId,
            file: rel,
            line: 1,
            snippet: rel + ' is missing but configured in AI_RULE_SURFACE',
            fingerprint: sha1(ruleId + '|' + rel + '|missing'),
            detail: 'stale AI rule surface config',
            fix: 'Restore the file or remove it from AI_RULE_SURFACE in tools/guardrails/config.mjs.',
          });
        }
      }
      const agents = found.find(function (f) {
        return f.rel === 'AGENTS.md';
      });
      if (agents && agents.text.indexOf(UNIFIED_CHECK_COMMAND) < 0) {
        out.push({
          rule: ruleId,
          file: 'AGENTS.md',
          line: 1,
          snippet: 'AGENTS.md does not mention ' + UNIFIED_CHECK_COMMAND,
          fingerprint: sha1(ruleId + '|AGENTS.md|command'),
          detail: 'root instructions must advertise the single verification entry',
          fix: 'Add the ' + UNIFIED_CHECK_COMMAND + ' command to AGENTS.md.',
        });
      }
      return out;
    },
  },
];
