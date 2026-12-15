/**
 * Zero-dependency architecture / lint engine (TypeScript compiler API).
 *
 * Design contract:
 * - Every rule carries { why, fix } and the CLI prints them next to the offending line,
 *   so an agent can fix a violation in one pass from the error message alone.
 * - Rules are deterministic AST/text checks. Judgment calls are NOT rules, they are docs.
 * - Existing debt is allowed only through baseline.json: exact (rule, file, snippet) entries
 *   with a written reason. Any entry that no longer matches fails the run, so debt cannot rot.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';
import {
  PACKAGE_LAYERS,
  CHILD_PROCESS_ALLOWLIST,
  SHELL_TRUE_ALLOWLIST,
  FORBIDDEN_FLAG_LITERAL_ALLOWLIST,
  POLICY_MAPPING_ALLOWLIST,
  SYMLINK_ALLOWLIST,
  PROCESS_EXIT_ALLOWLIST,
  AI_RULE_SURFACE,
  MAX_SOURCE_FILE_LINES,
  MAX_UI_MODULE_LINES,
  ROOT_MARKDOWN_ALLOWLIST,
  UNIFIED_CHECK_COMMAND,
  SUMMARY_CONTRACTS,
} from './config.mjs';

const POLICY_VALUES = ['auto_allow', 'read_only', 'deny_all', 'ask_user'];
const ENV_IDENTITY_KEYS = new Set(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME']);
const FORBIDDEN_FLAG_TOKENS = ['--strict-mcp-config', '--include-default-customizations', '--tools'];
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
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.tmp', 'bench']);

/**
 * A nested checkout is a Git worktree: `.git` there is a file pointing at the real git dir. Its
 * AGENTS.md/CLAUDE.md are copies of this checkout's rules, so scanning them reports the same rule
 * surface twice — and makes any session that works in a worktree break the gate.
 */
function isNestedWorktree(abs) {
  try {
    return fs.statSync(path.join(abs, '.git')).isFile();
  } catch {
    return false;
  }
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function walk(absDir, accept) {
  const out = [];
  if (!fs.existsSync(absDir)) return out;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || isNestedWorktree(abs)) continue;
      out.push(...walk(abs, accept));
    } else if (accept(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

function sha1(text) {
  return crypto.createHash('sha1').update(text, 'utf8').digest('hex').slice(0, 16);
}

function normalizeSnippet(text) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 200);
}

function makeFileInfo(root, abs, kind, pkg) {
  const text = fs.readFileSync(abs, 'utf8');
  return {
    abs,
    rel: toPosix(path.relative(root, abs)),
    text,
    kind,
    pkg,
    sf: abs.endsWith('.ts')
      ? ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      : null,
  };
}

function lineOf(file, node) {
  if (!file.sf || !node) return 1;
  return file.sf.getLineAndCharacterOfPosition(node.getStart(file.sf)).line + 1;
}

function violation(file, rule, node, extras) {
  const snippet = normalizeSnippet(
    extras && extras.snippet !== undefined ? extras.snippet : node ? node.getText(file.sf) : file.text,
  );
  return Object.assign(
    {
      rule,
      file: file.rel,
      line: lineOf(file, node),
      snippet,
      fingerprint: sha1(rule + '|' + file.rel + '|' + snippet),
    },
    extras || {},
  );
}

function forEachNode(node, visit) {
  visit(node);
  node.forEachChild(function (child) {
    forEachNode(child, visit);
  });
}

function importsOf(file) {
  const found = [];
  for (const stmt of file.sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      found.push({ node: stmt, spec: stmt.moduleSpecifier.text, typeOnly: stmt.importClause && stmt.importClause.isTypeOnly === true });
    } else if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      found.push({ node: stmt, spec: stmt.moduleSpecifier.text, typeOnly: stmt.isTypeOnly === true });
    }
  }
  return found;
}

function stringLiteralsOf(file) {
  const out = [];
  forEachNode(file.sf, function (node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.push(node);
  });
  return out;
}

function propertyNameText(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isPrivateIdentifier(name)) return name.text;
  return undefined;
}

function isPropertyAccess(node, name) {
  return ts.isPropertyAccessExpression(node) && node.name.text === name;
}

function packageOfRel(rel) {
  const match = rel.match(/^packages\/([^/]+)\//);
  return match ? match[1] : null;
}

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

/** True when a CSS selector's rightmost compound subject directly matches a DSH host slot wrapper. */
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

export const RULES = [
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
  {
    id: 'hygiene/no-empty-catch',
    title: '禁止空 catch（静默吞错）',
    why: '空 catch 让失败不可观测：缓存与磁盘不一致、清理失败、进程残留都无人知晓，违反「绝不伪造成功或静默降级」。',
    fix: '二选一：(a) 记录到事件/日志后继续（emitEvent / onWarning / console.warn 到 stderr）；(b) 重新抛出或返回带 error 的结构化结果。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        forEachNode(file.sf, function (node) {
          if (ts.isCatchClause(node) && node.block.statements.length === 0) {
            out.push(violation(file, ruleId, node, { detail: 'catch block has no statements' }));
          }
        });
      }
      return out;
    },
  },
  {
    id: 'hygiene/no-silent-rejection',
    title: '禁止静默吞掉错误（空 catch / .catch(() => {}) / 空事件处理器）',
    why: '把失败交给空处理器等于把错误删掉：会话清理、worktree 删除、配置落盘失败全部不可观测。',
    fix: '把错误交给能记录的地方（reportDiagnostic / reportCleanupFailure / console.warn 到 stderr / 聚合到 shutdown 结果）；确实无害的清理需在 baseline.json 写明原因。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        forEachNode(file.sf, function (node) {
          if (!ts.isCallExpression(node)) return;
          if (!ts.isPropertyAccessExpression(node.expression)) return;
          const method = node.expression.name.text;
          if (method !== 'catch' && method !== 'on' && method !== 'once' && method !== 'addListener') return;
          const handler =
            method === 'catch' ? node.arguments[0] : node.arguments[1];
          if (!handler) return;
          let empty = false;
          if (ts.isArrowFunction(handler)) {
            if (ts.isBlock(handler.body)) empty = handler.body.statements.length === 0;
            else {
              const body = handler.body;
              empty =
                (ts.isIdentifier(body) && (body.text === 'undefined' || body.text === 'void')) ||
                body.kind === ts.SyntaxKind.NullKeyword;
            }
          } else if (ts.isFunctionExpression(handler)) {
            empty = handler.body.statements.length === 0;
          }
          if (empty) {
            const chain = node.expression.expression.getText(file.sf);
            out.push(
              violation(file, ruleId, node, {
                snippet: chain + '.' + method + '(empty handler)',
                detail: 'error or event failure swallowed by an empty handler',
              }),
            );
          }
        });
      }
      return out;
    },
  },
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
  {
    id: 'hygiene/no-process-exit',
    title: '库代码禁止 process.exit()',
    why: 'process.exit 会截断未 flush 的 stdout，并让宿主进程无法回收；CLI 成功退出必须用 process.exitCode。',
    fix: '库代码抛出带错误码的异常；CLI 在 main() 末尾设置 process.exitCode，只在参数解析失败时 exit(1)。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        if (PROCESS_EXIT_ALLOWLIST[file.rel]) continue;
        const isCli = /\/src\/cli[^/]*\.ts$/.test(file.rel);
        forEachNode(file.sf, function (node) {
          if (!ts.isCallExpression(node)) return;
          if (node.expression.getText(file.sf) !== 'process.exit') return;
          const arg = node.arguments[0];
          const exitCode = arg === undefined ? 0 : Number(arg.getText(file.sf));
          if (!Number.isFinite(exitCode) || exitCode === 0) {
            out.push(
              violation(file, ruleId, node, {
                detail: 'process.exit(0) truncates buffered stdout; set process.exitCode instead',
              }),
            );
          } else if (!isCli) {
            out.push(violation(file, ruleId, node, { detail: 'non-zero process.exit() outside a cli*.ts entry' }));
          }
        });
      }
      return out;
    },
  },
  {
    id: 'tests/pretest-build',
    title: '测试前必须构建（禁止测旧 dist）',
    why: '测试从 ../dist 导入；不先 build 会静默验证旧产物，绿灯不可信，改动等于没验证。',
    fix: '在该包 package.json 加 "pretest": "pnpm run build"，或让测试直接导入 src（需构建工具支持）。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const pkg of ctx.packages.values()) {
        if (!pkg.json || !pkg.json.scripts) continue;
        const testScript = String(pkg.json.scripts.test || '');
        if (!testScript.includes('--test')) continue;
        const distImports = ctx.testFiles.filter(function (f) {
          return f.pkg === pkg.dirName && /from ['"]\.\.\/dist\//.test(f.text);
        });
        if (distImports.length === 0) continue;
        const pretest = String(pkg.json.scripts.pretest || '');
        if (/build|tsc/.test(pretest)) continue;
        const scriptFile = {
          rel: 'packages/' + pkg.dirName + '/package.json',
          sf: null,
          text: JSON.stringify(pkg.json, null, 2),
        };
        out.push(
          violation(scriptFile, ruleId, null, {
            snippet: '"scripts": { "test": ' + JSON.stringify(testScript) + ' } (no pretest build)',
            detail: distImports.length + ' test file(s) import ../dist but pretest does not build',
            fix: 'Add "pretest": "pnpm run build" to packages/' + pkg.dirName + '/package.json.',
          }),
        );
      }
      return out;
    },
  },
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
  {
    id: 'contracts/no-lossy-cast',
    title: '禁止把剥掉字段的对象 cast 回完整契约类型（改用 *Summary 摘要类型）',
    why:
      '快照和生命周期事件为了省流量会剥掉大字段（binding messages、session recentEvents）。把剥完的对象 ' +
      '`as` 回完整类型后类型检查照样通过，消费者以为字段存在、运行时拿到 undefined，测试也不会红：' +
      '聊天记录就是这样在窗口重开后整段消失的——服务端把摘要 cast 成完整 record，客户端再读 messages。',
    fix:
      '改用配套摘要类型（SUMMARY_CONTRACTS：SessionBindingRecord -> SessionBindingSummary）或直接返回真实形状；' +
      '需要全量字段时调用返回全量的接口（GET /agent-mesh/api/bindings），不要 as 回完整类型。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      // uiSrcFiles is a subset of uiFiles; scanning both would report one node twice.
      const files = (ctx.srcFiles || []).concat(ctx.uiSrcFiles || []);
      for (const file of files) {
        if (!file.sf) continue;
        forEachNode(file.sf, function (node) {
          if (!ts.isAsExpression(node) && !ts.isTypeAssertionExpression(node)) return;
          const typeText = node.type.getText(file.sf).replace(/\s+/g, '');
          const summary = SUMMARY_CONTRACTS[typeText];
          if (!summary) return;
          out.push(
            violation(file, ruleId, node, {
              snippet: node.getText(file.sf),
              detail: 'cast to the full contract ' + typeText + ' although its summary variant exists',
              fix:
                'Use ' + summary + ' here, or call the endpoint that really returns ' + typeText + '.' +
                ' Casting a stripped object back to the full type compiles but lies at runtime.',
            }),
          );
        });
      }
      return out;
    },
  },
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
  {
    id: 'structure/max-ui-module-lines',
    title: '界面模块行数上限（防止模块化回潮为单文件）',
    why: '界面已被拆成可独立理解的模块；单个模块重新变长会重现"改一处要读全局"的问题，评审和 AI 都只能局部推理。',
    fix: '按渲染区域/职责继续拆出子模块（组件、纯函数、类型分开放），先原样搬家再收敛接口。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.uiSrcFiles || []) {
        const lines = file.text.split('\n').length - (file.text.endsWith('\n') ? 1 : 0);
        if (lines <= MAX_UI_MODULE_LINES) continue;
        out.push(
          violation(file, ruleId, null, {
            snippet: file.rel + ' has ' + lines + ' lines (limit ' + MAX_UI_MODULE_LINES + ')',
            detail: 'UI module exceeds the size ceiling',
            fix: 'Split the render region or the pure helpers into their own module; keep the bundle entry unchanged.',
          }),
        );
      }
      return out;
    },
  },
  {
    id: 'structure/max-file-lines',
    title: '单文件行数上限（防止上帝文件回潮）',
    why: '超长文件让一次改动容易误伤无关逻辑，评审只能局部理解，AI 也会照着最近的写法继续堆代码。',
    fix: '按职责拆成多个模块：先原样搬家、保持行为不变，再逐步收敛模块接口；纯函数/纯 prompt 构造优先拆出。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      for (const file of ctx.srcFiles) {
        const lines = file.text.split('\n').length - (file.text.endsWith('\n') ? 1 : 0);
        if (lines <= MAX_SOURCE_FILE_LINES) continue;
        out.push(
          violation(file, ruleId, null, {
            snippet: file.rel + ' has ' + lines + ' lines (limit ' + MAX_SOURCE_FILE_LINES + ')',
            detail: 'source file exceeds the size ceiling',
            fix:
              'Split by responsibility into modules under the same package (aim < 600 lines each); ' +
              'move code verbatim first, then tighten interfaces. Do not raise the ceiling for new files.',
          }),
        );
      }
      return out;
    },
  },
];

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

function readJson(abs) {
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {
    return null;
  }
}

export function loadRepo(root) {
  const packages = new Map();
  const packagesDir = path.join(root, 'packages');
  for (const dirName of fs.readdirSync(packagesDir)) {
    const pkgDir = path.join(packagesDir, dirName);
    if (!fs.statSync(pkgDir).isDirectory()) continue;
    const json = readJson(path.join(pkgDir, 'package.json'));
    const deps = json && json.dependencies ? Object.keys(json.dependencies) : [];
    packages.set(dirName, { dirName, name: json ? json.name : null, json, deps });
  }

  const srcFiles = [];
  const testFiles = [];
  for (const pkg of packages.values()) {
    const srcDir = path.join(root, 'packages', pkg.dirName, 'src');
    for (const abs of walk(srcDir, function (name) {
      return name.endsWith('.ts') && !name.endsWith('.d.ts');
    })) {
      srcFiles.push(makeFileInfo(root, abs, 'src', pkg.dirName));
    }
    const testsDir = path.join(root, 'packages', pkg.dirName, 'tests');
    for (const abs of walk(testsDir, function (name) {
      return name.endsWith('.mjs') || name.endsWith('.ts');
    })) {
      testFiles.push(makeFileInfo(root, abs, 'test', pkg.dirName));
    }
  }

  const rootDocs = fs
    .readdirSync(root)
    .filter(function (name) {
      return name.endsWith('.md');
    })
    .map(function (name) {
      return makeFileInfo(root, path.join(root, name), 'doc', null);
    });

  const uiFiles = [];
  for (const pkg of packages.values()) {
    for (const abs of walk(path.join(root, 'packages', pkg.dirName, 'ui'), function (name) {
      return name.endsWith('.ts');
    })) {
      uiFiles.push(makeFileInfo(root, abs, 'ui', pkg.dirName));
    }
  }

  const uiSrcFiles = [];
  for (const pkg of packages.values()) {
    for (const abs of walk(path.join(root, 'packages', pkg.dirName, 'ui', 'src'), function (name) {
      return name.endsWith('.ts');
    })) {
      uiSrcFiles.push(makeFileInfo(root, abs, 'ui', pkg.dirName));
    }
  }

  const ruleFiles = [];
  const candidates = walk(root, function (name) {
    return (
      name === 'AGENTS.md' ||
      name === 'CLAUDE.md' ||
      name === '.cursorrules' ||
      name === 'SKILL.md' ||
      name.endsWith('.mdc')
    );
  });
  for (const abs of candidates) {
    ruleFiles.push(makeFileInfo(root, abs, 'doc', null));
  }

  return { root, packages, srcFiles, testFiles, ruleFiles, rootDocs, uiFiles, uiSrcFiles };
}

export function analyze(options) {
  const opts = options || {};
  const root = opts.root || process.cwd();
  const repo = opts.repo || loadRepo(root);
  const ctx = Object.assign({}, repo, opts.ctxOverrides || {});
  const violations = [];
  for (const rule of RULES) {
    for (const raw of rule.check(ctx)) {
      violations.push(
        Object.assign(
          {
            rule: rule.id,
            why: rule.why,
            fix: rule.fix,
          },
          raw,
        ),
      );
    }
  }
  violations.sort(function (a, b) {
    return a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1;
  });
  return { violations, stats: { src: repo.srcFiles.length, tests: repo.testFiles.length, rules: RULES.length } };
}

export function groupByRule(violations) {
  const groups = new Map();
  for (const v of violations) {
    if (!groups.has(v.rule)) groups.set(v.rule, []);
    groups.get(v.rule).push(v);
  }
  return groups;
}

/**
 * A ratchet that cannot be edited by the agent fixing the failure: every entry must carry a
 * human reason and the total debt is capped by an explicit budget. Raising the budget is a
 * maintainer decision, not part of a green build.
 */
export function validateBaseline(baseline) {
  const issues = [];
  if (!baseline || typeof baseline !== 'object') {
    issues.push({ detail: 'baseline must be an object', fix: 'Restore tools/guardrails/baseline.json.' });
    return issues;
  }
  if (baseline.version !== 1) {
    issues.push({ detail: 'baseline.version must be 1', fix: 'Fix baseline.json schema.' });
  }
  const entries = Array.isArray(baseline.entries) ? baseline.entries : null;
  if (!entries) {
    issues.push({ detail: 'baseline.entries must be an array', fix: 'Fix baseline.json schema.' });
    return issues;
  }
  const budget = baseline.budget;
  if (!budget || !Number.isInteger(budget.entries) || !Number.isInteger(budget.occurrences)) {
    issues.push({
      detail: 'baseline.budget {entries, occurrences} is missing',
      fix: 'Add the current debt ceiling; lowering it is expected, raising it needs an owner-approved reason.',
    });
  } else {
    if (entries.length > budget.entries) {
      issues.push({
        detail: 'baseline entries ' + entries.length + ' > budget ' + budget.entries,
        fix: 'Do not accept new debt: fix the code. Only a maintainer may raise the budget.',
      });
    }
    const occurrences = entries.reduce(function (sum, entry) {
      return sum + (Number.isInteger(entry.count) ? entry.count : 0);
    }, 0);
    if (occurrences > budget.occurrences) {
      issues.push({
        detail: 'baseline occurrences ' + occurrences + ' > budget ' + budget.occurrences,
        fix: 'Do not accept new debt: fix the code. Only a maintainer may raise the budget.',
      });
    }
  }
  const seen = new Set();
  for (const entry of entries) {
    const label = entry && entry.file ? entry.file : '<unknown file>';
    if (!entry || typeof entry.rule !== 'string' || !entry.rule) {
      issues.push({ detail: label + ': entry without rule', fix: 'Fix or delete the entry.' });
      continue;
    }
    if (typeof entry.file !== 'string' || !entry.file) {
      issues.push({ detail: entry.rule + ': entry without file', fix: 'Fix or delete the entry.' });
    }
    if (typeof entry.snippetHash !== 'string' || !/^[0-9a-f]{16}$/.test(entry.snippetHash)) {
      issues.push({ detail: entry.rule + ' @ ' + label + ': invalid snippetHash', fix: 'Regenerate the entry from the scanner output; do not guess.' });
    }
    if (!Number.isInteger(entry.count) || entry.count < 1) {
      issues.push({ detail: entry.rule + ' @ ' + label + ': invalid count', fix: 'Count must be a positive integer.' });
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim().length < 8 || /^(TODO|REVIEW|TBD)\b/i.test(entry.reason.trim())) {
      issues.push({
        detail: entry.rule + ' @ ' + label + ': missing a real reason',
        fix: 'Write why this specific debt is accepted; entries without a reason are rejected (AI may not self-approve debt).',
      });
    }
    const key = entry.rule + '|' + entry.file + '|' + entry.snippetHash;
    if (seen.has(key)) {
      issues.push({ detail: entry.rule + ' @ ' + label + ': duplicate entry', fix: 'Merge duplicate entries into one with the real count.' });
    }
    seen.add(key);
  }
  return issues;
}

export function applyBaseline(violations, baseline) {
  const entries = (baseline && baseline.entries) || [];
  const byKey = new Map();
  for (const entry of entries) {
    const key = entry.rule + '|' + entry.file + '|' + entry.snippetHash;
    byKey.set(key, entry);
  }
  const actual = new Map();
  for (const v of violations) {
    const key = v.rule + '|' + v.file + '|' + snippetHashFor(v.file, v.rule, v.snippet);
    if (!actual.has(key)) actual.set(key, []);
    actual.get(key).push(v);
  }
  const fresh = [];
  const stale = [];
  for (const [key, list] of actual) {
    const entry = byKey.get(key);
    const allowed = entry ? Number(entry.count || 1) : 0;
    if (list.length > allowed) fresh.push(...list.slice(allowed));
    if (entry && list.length < allowed) {
      stale.push({
        entry,
        detail: 'baseline allows ' + allowed + ' but only ' + list.length + ' remain (debt was paid: shrink the baseline)',
      });
    }
  }
  for (const [key, entry] of byKey) {
    if (!actual.has(key)) {
      stale.push({ entry, detail: 'baseline entry no longer matches any violation (delete it)' });
    }
  }
  const debtOccurrences = entries.reduce(function (sum, entry) {
    return sum + (Number.isInteger(entry.count) ? entry.count : 0);
  }, 0);
  return { fresh, stale, debtCount: entries.length, debtOccurrences };
}

export function snippetHashFor(file, rule, snippet) {
  return sha1(rule + '|' + file + '|' + normalizeSnippet(snippet)).slice(0, 16);
}

/** Builds an in-memory file for rule self-tests (no disk dependency). */
export function syntheticFile(rel, text, kind) {
  return {
    abs: rel,
    rel,
    text,
    kind: kind || 'src',
    pkg: (rel.match(/^packages\/([^/]+)\//) || [])[1] || null,
    sf: ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
  };
}

export { normalizeSnippet, sha1 };
