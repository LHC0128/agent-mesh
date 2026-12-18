/** Guardrail rules: redline/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode, stringLiteralsOf, propertyNameText } from '../lib.mjs';
import { FORBIDDEN_FLAG_LITERAL_ALLOWLIST, SYMLINK_ALLOWLIST } from '../config.mjs';

const ENV_IDENTITY_KEYS = new Set(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME']);

const FORBIDDEN_FLAG_TOKENS = ['--strict-mcp-config', '--include-default-customizations', '--tools'];

export default [
  {
    id: 'redline/forbidden-launch-literals',
    title: '架构红线：阉割 Agent 的启动参数只能出现在守卫里',
    why: '--tools "" / --strict-mcp-config / --include-default-customizations 会阉割目标 Agent 的原生能力或伪造环境，是本项目第一条红线。',
    fix: '删除该参数。唯一合法位置是 packages/acp-core/src/launch-guard.ts（它负责拒绝这些参数）。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (FORBIDDEN_FLAG_LITERAL_ALLOWLIST[file.rel]) continue;
        for (const literal of stringLiteralsOf(file)) {
          for (const token of FORBIDDEN_FLAG_TOKENS) {
            if (literal.text.trim().startsWith(token)) {
              out.push(violation(file, ruleId, literal, { detail: 'forbidden launch flag literal: ' + token }));
            }
          }
        }
      }
      return out;
    },
  },
  {
    id: 'redline/env-identity-override',
    title: '架构红线：不得伪造 HOME/APPDATA 等身份环境变量',
    why: '伪造用户主目录会让目标 Agent 读写错误的配置/凭据目录，行为不可预测且不可恢复。',
    fix: '只允许通过 env 追加非身份类开关（例如 AGY_CLI_DISABLE_AUTO_UPDATE=true）；身份变量必须继承真实用户环境。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        forEachNode(file.sf, function (node) {
          if (!ts.isPropertyAssignment(node)) return;
          const name = propertyNameText(node.name);
          if (name && ENV_IDENTITY_KEYS.has(name.toUpperCase())) {
            out.push(violation(file, ruleId, node, { detail: 'object literal overrides identity env var ' + name }));
          }
        });
      }
      return out;
    },
  },
  {
    id: 'redline/skill-link-confinement',
    title: '架构红线：只有 skill-sync 可以创建软链/Junction',
    why: '跨 CLI 共享 Skill 只允许文件系统原生链接；其它位置写链接会绕过单一实现并悄悄改写用户目录。',
    fix: '改用 @agent-mesh/skill-sync 的 syncSkills()；若确需链接，登记 SYMLINK_ALLOWLIST 并说明原因。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (SYMLINK_ALLOWLIST[file.rel]) continue;
        forEachNode(file.sf, function (node) {
          if (!ts.isCallExpression(node)) return;
          const callee = node.expression;
          const text = callee.getText(file.sf);
          if (/(^|\.)(symlink|symlinkSync|junction)$/.test(text)) {
            out.push(violation(file, ruleId, node, { detail: 'fs symlink/junction call outside skill-sync' }));
          }
        });
      }
      return out;
    },
  },
];
