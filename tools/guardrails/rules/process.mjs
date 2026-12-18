/** Guardrail rules: process/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode, importsOf, stringLiteralsOf, propertyNameText } from '../lib.mjs';
import { CHILD_PROCESS_ALLOWLIST, SHELL_TRUE_ALLOWLIST } from '../config.mjs';

export default [
  {
    id: 'process/child-process-confinement',
    title: '子进程入口收敛：node:child_process 只允许出现在受控文件',
    why: '每多一个 spawn/exec 入口，就多一份进程清理、环境透传与安全默认的分叉实现；AI 会照抄最近的一份。',
    fix:
      'Agent 进程必须经 @agent-mesh/acp-core 的 spawnAcpProcess；Git 操作必须经 @agent-mesh/worktree-manager。若确需新入口，在 CHILD_PROCESS_ALLOWLIST 登记文件+原因并说明为何不能复用现有入口。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (CHILD_PROCESS_ALLOWLIST[file.rel]) continue;
        for (const imp of importsOf(file)) {
          if (imp.spec === 'node:child_process' || imp.spec === 'child_process') {
            out.push(violation(file, ruleId, imp.node, { detail: 'direct child_process import' }));
          }
        }
      }
      return out;
    },
  },
  {
    id: 'process/no-shell-true',
    title: '禁止 shell:true 执行拼接命令',
    why: 'shell:true 把参数注入面交给字符串拼接；宿主/模型可控的字符串一旦进入就会变成任意命令执行。',
    fix: '传 argv 数组并设置 shell:false；需要多条命令时拆成多个 spawn 调用。若属既有产品设计，登记到 SHELL_TRUE_ALLOWLIST 并说明理由。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (SHELL_TRUE_ALLOWLIST[file.rel]) continue;
        forEachNode(file.sf, function (node) {
          if (!ts.isCallExpression(node)) return;
          for (const arg of node.arguments) {
            if (!ts.isObjectLiteralExpression(arg)) continue;
            for (const prop of arg.properties) {
              if (!ts.isPropertyAssignment(prop)) continue;
              if (propertyNameText(prop.name) !== 'shell') continue;
              if (prop.initializer.kind === ts.SyntaxKind.TrueKeyword) {
                out.push(violation(file, ruleId, prop, { detail: 'shell:true' }));
              }
            }
          }
        });
      }
      return out;
    },
  },
  {
    id: 'process/single-kill-tree',
    title: '进程树清理唯一实现',
    why: 'Windows 下子进程不会随 stdin EOF 退出，必须 taskkill /T；两套实现必然漂移，最终留下孤儿进程。',
    fix: '复用 @agent-mesh/acp-core 导出的 terminateProcessTree(pid)，不要在包内重新拼 taskkill 参数。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (file.rel === 'packages/acp-core/src/process.ts') continue;
        for (const literal of stringLiteralsOf(file)) {
          if (literal.text.toLowerCase().includes('taskkill')) {
            out.push(violation(file, ruleId, literal, { detail: 'duplicate taskkill implementation' }));
          }
        }
      }
      return out;
    },
  },
];
