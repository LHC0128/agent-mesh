"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

  // packages/dsh-plugin-agent-mesh/ui/src/api.ts
  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        "content-type": "application/json",
        ...options.headers || {}
      }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }
  __name(apiJson, "apiJson");
  var SERVER_ERROR_HINTS = [
    [/failed to fetch|networkerror|load failed/i, "连不上本地服务"],
    [/missing required/i, "请求缺少必填内容"],
    [/not found/i, "目标不存在或已关闭"],
    [/unknown agent mesh endpoint/i, "接口不存在"],
    [/request body must be/i, "请求格式不正确"],
    [/too large/i, "内容超过大小上限"],
    [/untrusted host/i, "来源不被信任"]
  ];
  function describeError(error, fallback) {
    const raw = error instanceof Error ? error.message : String(error ?? "");
    const http = /^HTTP (\d+)$/.exec(raw);
    if (http) return `${fallback}（HTTP ${http[1]}）`;
    for (const [pattern, text] of SERVER_ERROR_HINTS) {
      if (pattern.test(raw)) return `${fallback}：${text}`;
    }
    console.warn("[agent-mesh] request failed:", raw);
    return fallback;
  }
  __name(describeError, "describeError");
  var sessionUrl = /* @__PURE__ */ __name((sessionId, suffix) => `/agent-mesh/api/sessions/${encodeURIComponent(sessionId)}${suffix}`, "sessionUrl");
  async function loadSessionDiff(sessionId) {
    const data = await apiJson(sessionUrl(sessionId, "/diff"));
    return `branch: ${data.branch || "(detached)"}
${data.diffText || "(暂无代码变更)"}`;
  }
  __name(loadSessionDiff, "loadSessionDiff");
  async function mergeSession(sessionId, options = {}) {
    const { dryRun = false, strategy = "merge", commitMessage } = options;
    return apiJson(sessionUrl(sessionId, "/merge"), {
      method: "POST",
      body: JSON.stringify({
        strategy,
        dryRun,
        ...commitMessage ? { commitMessage } : {}
      })
    });
  }
  __name(mergeSession, "mergeSession");
  async function closeAcpSession(sessionId, options = {}) {
    const removeWorktree = Boolean(options.worktree);
    return apiJson(sessionUrl(sessionId, "/close"), {
      method: "POST",
      body: JSON.stringify({ removeWorktree, deleteBranch: removeWorktree, force: true })
    });
  }
  __name(closeAcpSession, "closeAcpSession");
  function describeMerge(result, dryRun) {
    if (result?.ok) {
      return dryRun ? "预检通过：可以合并" : `已合并到 ${result.targetBranch || "目标分支"}`;
    }
    const conflicts = (result?.conflictedFiles || []).length;
    return `${dryRun ? "预检未通过" : "合并失败"}${conflicts ? `：${conflicts} 个文件冲突` : ""}${result?.message ? `（${result.message}）` : ""}`;
  }
  __name(describeMerge, "describeMerge");
  async function cancelSession(sessionId) {
    return apiJson(sessionUrl(sessionId, "/cancel"), {
      method: "POST",
      body: JSON.stringify({})
    });
  }
  __name(cancelSession, "cancelSession");
  async function cancelAsk(requestKey) {
    return apiJson("/agent-mesh/api/ask/cancel", {
      method: "POST",
      body: JSON.stringify({ requestKey })
    });
  }
  __name(cancelAsk, "cancelAsk");
  async function setSessionModel(sessionId, modelId) {
    return apiJson(sessionUrl(sessionId, "/model"), {
      method: "POST",
      body: JSON.stringify({ modelId })
    });
  }
  __name(setSessionModel, "setSessionModel");
  async function setSessionMode(sessionId, modeId) {
    return apiJson(sessionUrl(sessionId, "/mode"), {
      method: "POST",
      body: JSON.stringify({ modeId })
    });
  }
  __name(setSessionMode, "setSessionMode");
  async function setSessionConfigOption(sessionId, configId, value) {
    return apiJson(sessionUrl(sessionId, "/config-option"), {
      method: "POST",
      body: JSON.stringify({ configId, value })
    });
  }
  __name(setSessionConfigOption, "setSessionConfigOption");
  async function setSessionPermissionPolicy(sessionId, permissionPolicy) {
    return apiJson(sessionUrl(sessionId, "/permission-policy"), {
      method: "POST",
      body: JSON.stringify({ permissionPolicy })
    });
  }
  __name(setSessionPermissionPolicy, "setSessionPermissionPolicy");
  async function decideApproval(approvalId, payload) {
    return apiJson(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      body: JSON.stringify(payload)
    });
  }
  __name(decideApproval, "decideApproval");
  async function saveSettings(settings) {
    return apiJson("/agent-mesh/api/config", {
      method: "POST",
      body: JSON.stringify(settings)
    });
  }
  __name(saveSettings, "saveSettings");
  async function runSkillSync(options) {
    return apiJson("/agent-mesh/api/skills/sync", {
      method: "POST",
      body: JSON.stringify(options)
    });
  }
  __name(runSkillSync, "runSkillSync");
  async function deleteBinding(dshSessionId) {
    return apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
      method: "DELETE"
    });
  }
  __name(deleteBinding, "deleteBinding");

  // packages/dsh-plugin-agent-mesh/ui/src/runtime.ts
  var React;
  var reactReady = false;
  function setReact(value) {
    React = value;
    reactReady = true;
  }
  __name(setReact, "setReact");
  function getReact() {
    if (!reactReady) {
      throw new Error("[agent-mesh] React used before setReact(); the host factory must run first");
    }
    return React;
  }
  __name(getReact, "getReact");
  var h = /* @__PURE__ */ __name(((type, props, ...children) => getReact().createElement(type, props, ...children)), "h");
  var memoComponent = /* @__PURE__ */ __name((fn) => {
    const runtime = getReact();
    return typeof runtime.memo === "function" ? runtime.memo(fn) : fn;
  }, "memoComponent");

  // packages/dsh-plugin-agent-mesh/ui/src/config.ts
  function localizeOption(map, id, fallback) {
    const key = String(id || "");
    return map[key] || map[key.toLowerCase()] || fallback || key;
  }
  __name(localizeOption, "localizeOption");
  function asPermissionPolicy(value) {
    return value === "auto_allow" || value === "read_only" || value === "deny_all" || value === "ask_user" ? value : void 0;
  }
  __name(asPermissionPolicy, "asPermissionPolicy");
  function swarmPermissionFromPolicy(policy) {
    return policy === "read_only" || policy === "deny_all" ? "read_only" : "workspace_full";
  }
  __name(swarmPermissionFromPolicy, "swarmPermissionFromPolicy");
  function flattenConfigOptions(rawOptions) {
    if (!Array.isArray(rawOptions)) return [];
    const out = [];
    for (const entry of rawOptions) {
      if (!entry || typeof entry !== "object") continue;
      if (Array.isArray(entry.options)) {
        const groupLabel = entry.name || entry.group || "";
        for (const child of entry.options) {
          if (!child || typeof child !== "object" || child.value === void 0) continue;
          out.push({
            id: String(child.value),
            label: child.name || String(child.value),
            ...groupLabel ? { group: groupLabel } : {},
            ...child.description ? { description: child.description } : {}
          });
        }
        continue;
      }
      if (entry.value === void 0) continue;
      out.push({
        id: String(entry.value),
        label: entry.name || String(entry.value),
        ...entry.description ? { description: entry.description } : {}
      });
    }
    return out;
  }
  __name(flattenConfigOptions, "flattenConfigOptions");
  function renderSelectOptions(options) {
    const hasGroups = options.some((opt) => opt.group);
    if (!hasGroups) {
      return options.map(
        (opt) => h("option", { key: opt.id, value: opt.id, title: opt.description || void 0 }, opt.label)
      );
    }
    const groups = [];
    const byGroup = /* @__PURE__ */ new Map();
    for (const opt of options) {
      const key = opt.group || "";
      if (!byGroup.has(key)) {
        const bucket = [];
        byGroup.set(key, bucket);
        groups.push([key, bucket]);
      }
      byGroup.get(key).push(opt);
    }
    return groups.map(
      ([groupLabel, items]) => groupLabel ? h(
        "optgroup",
        { key: groupLabel, label: groupLabel },
        ...items.map(
          (opt) => h("option", { key: opt.id, value: opt.id, title: opt.description || void 0 }, opt.label)
        )
      ) : items.map(
        (opt) => h("option", { key: opt.id, value: opt.id, title: opt.description || void 0 }, opt.label)
      )
    );
  }
  __name(renderSelectOptions, "renderSelectOptions");
  function configOptionsOf(caps) {
    return caps?.configOptions || [];
  }
  __name(configOptionsOf, "configOptionsOf");
  function extractCaps(adapter, liveSession) {
    const caps = liveSession ? {
      models: liveSession.models,
      modes: liveSession.modes,
      configOptions: liveSession.configOptions
    } : adapter?.capabilities;
    if (!caps) return { models: null, efforts: null, modes: null };
    let models = null;
    const modelCfg = configOptionsOf(caps).find(
      (o) => o.category === "model" || o.id === "model"
    );
    const modelCfgOptions = modelCfg ? flattenConfigOptions(modelCfg.options) : [];
    if (modelCfg && modelCfgOptions.length > 0) {
      models = {
        source: "config",
        configId: modelCfg.id,
        currentId: String(modelCfg.currentValue || ""),
        options: modelCfgOptions
      };
    } else if (caps.models?.availableModels?.length) {
      models = {
        source: "models",
        currentId: caps.models.currentModelId || "",
        options: caps.models.availableModels.map((m) => ({
          id: m.modelId,
          label: m.name || m.modelId,
          ...m.description ? { description: m.description } : {}
        }))
      };
    }
    let efforts = null;
    const effortCfg = configOptionsOf(caps).find(
      (o) => o.category === "thought_level" || /reason|thought|effort/i.test(String(o.id || ""))
    );
    const effortCfgOptions = effortCfg ? flattenConfigOptions(effortCfg.options) : [];
    if (effortCfg && effortCfgOptions.length > 0) {
      efforts = {
        configId: effortCfg.id,
        label: effortCfg.name || "思考强度",
        currentId: String(effortCfg.currentValue || ""),
        options: effortCfgOptions
      };
    }
    let modes = null;
    if (caps.modes?.availableModes?.length) {
      modes = {
        currentId: caps.modes.currentModeId || "",
        options: caps.modes.availableModes.map((m) => ({
          id: m.id,
          label: m.name || m.id,
          ...m.description ? { description: m.description } : {}
        }))
      };
    }
    return { models, efforts, modes };
  }
  __name(extractCaps, "extractCaps");

  // packages/dsh-plugin-agent-mesh/ui/src/theme.ts
  var STATUS_TONES = {
    idle: "ok",
    running: "warn",
    error: "err",
    closed: "muted",
    active: "ok",
    needs_attention: "warn",
    stopped: "muted",
    ready: "ok",
    disabled: "warn",
    missing: "warn",
    paused: "warn",
    spawning: "warn",
    queued: "warn",
    working: "warn",
    waiting: "muted",
    proposed: "muted",
    failed: "err",
    killed: "muted"
  };
  var STATUS_LABELS = {
    idle: "空闲",
    running: "运行中",
    error: "出错",
    closed: "已关闭",
    active: "进行中",
    needs_attention: "需要关注",
    stopped: "已停止",
    ready: "本机就绪",
    disabled: "已停用",
    missing: "未检测到 CLI",
    paused: "已暂停",
    spawning: "启动中",
    queued: "排队中",
    working: "工作中",
    waiting: "待命",
    proposed: "提案待审",
    failed: "失败",
    killed: "已终止"
  };
  var SSE_DOWN_TEXT = "实时连接已断开，正在自动重连…";
  var RIGHT_TAB_ID = "agent-mesh-chat";
  var BOARD_PANEL_KEY = "agent-mesh";
  var MODE_LABELS = {
    default: "默认",
    auto: "自动",
    plan: "计划模式",
    "accept-edits": "接受编辑",
    acceptedits: "接受编辑",
    dontask: "不询问",
    yolo: "完全访问权限",
    bypass: "完全访问权限",
    "bypass-permissions": "完全访问权限",
    bypasspermissions: "完全访问权限",
    "full-access": "完全访问权限",
    full_access: "完全访问权限",
    "read-only": "只读",
    readonly: "只读",
    architect: "架构",
    ask: "每次询问"
  };
  var PERMISSION_POLICY_OPTIONS = [
    {
      id: "auto_allow",
      label: "完全访问权限",
      shortLabel: "完全访问",
      desc: "自动放行工具读写文件与执行命令"
    },
    {
      id: "ask_user",
      label: "人工审批",
      shortLabel: "每次询问",
      desc: "工具执行前弹出审批确认"
    },
    {
      id: "read_only",
      label: "仅允许只读",
      shortLabel: "仅只读",
      desc: "仅允许读取与检索，拦截修改操作"
    },
    {
      id: "deny_all",
      label: "全部拒绝",
      shortLabel: "全部拒绝",
      desc: "拒绝全部工具执行请求"
    }
  ];
  var EFFORT_LABELS = {
    off: "关闭",
    none: "关闭",
    minimal: "最低",
    low: "低",
    medium: "中",
    high: "高",
    max: "最高",
    xhigh: "极高"
  };
  function cssTemplate() {
    const CSS = `
:root,.am-root{--am-radius-xs:6px;--am-radius-sm:8px;--am-radius-md:12px;--am-radius-lg:16px;--am-radius-pill:999px;--am-text-2xs:10px;--am-text-xs:11px;--am-text-sm:12px;--am-text-md:13px;--am-text-lg:14px;--am-text-xl:16px;--am-space-1:4px;--am-space-2:6px;--am-space-3:8px;--am-space-4:10px;--am-space-5:12px;--am-space-6:16px;--am-space-7:20px}
.am-root{font-family:var(--dsw-font-family-sans,inherit);color:var(--dsw-alias-label-primary,#111827)}
body{
  --am-fill-subtle:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));
  --am-fill-strong:var(--dsw-alias-interactive-bg-active,rgba(128,128,128,.2));
  --am-accent:var(--dsw-alias-state-business-primary,#4d6bfe);
  --am-accent-tint:var(--dsw-alias-state-business-tertiary,rgba(77,107,254,.12));
  --am-ok:#15803d;
  --am-ok-dot:var(--dsw-alias-state-success-primary,#22c55e);
  --am-ok-tint:var(--dsw-alias-state-success-tertiary,rgba(34,197,94,.12));
  --am-warn:#b45309;
  --am-warn-dot:var(--dsw-alias-state-warn-primary,#f59e0b);
  --am-warn-tint:var(--dsw-alias-state-warn-tertiary,rgba(245,158,11,.12));
  --am-danger:var(--dsw-alias-state-error-primary,#dc2626);
  --am-danger-dot:var(--dsw-alias-state-error-secondary,#ef4444);
  --am-danger-tint:color-mix(in srgb,var(--am-danger) 12%,transparent);
  --am-shadow-float:0 8px 28px var(--dsw-alias-bg-mask-2,rgba(0,0,0,.12));
}
body[data-ds-dark-theme]{
  --am-ok:var(--dsw-static-green-400,#4ed17e);
  --am-warn:var(--dsw-static-amber-400,#f7ad31);
  --am-danger:var(--dsw-alias-state-error-primary,#f25a5a);
}
.am-root button,.am-root select,.am-root textarea,.am-root input,.am-inline-tools,.am-inline-tools button,.am-menu,.am-menu button,.am-cfg-card,.am-cfg-card button{font-family:inherit}
.am-inline-tools{display:inline-flex;align-items:center;gap:2px;font-family:var(--dsw-font-family-sans,inherit)}
.am-logo{display:block;flex:none}
.am-logo-fallback{display:inline-flex;align-items:center;justify-content:center;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-weight:600;flex:none}

/* takeover: one transcript + one composer, replacing the resident composer */
.am-mesh{display:flex;flex-direction:column;gap:var(--am-space-4);width:min(calc(var(--dsh-chat-content-width,720px) + 32px),100%);margin:0 auto;height:calc(var(--dsh-conversation-viewport-height,70vh) - 20px);min-height:320px}
 [data-conversation-content]:has(.am-mesh:not(.am-mesh-blank)) [data-slot="conversation.session"]{display:none}
 /* A blank conversation is the composer alone, so switching Agent never moves the box. */
 .am-mesh-blank{height:auto;min-height:0;gap:0;width:min(var(--dsh-composer-card-max-width,912px),100%)}
 .am-mesh-blank > *:not(.am-composer){display:none}
   /* The host hides its own composer bar behind data-chain-overlay-fallback while a takeover is
      elected. A blank conversation keeps that hero chrome (logo, workspace row, plugin options)
      and drops only the input card, so the takeover composer sits exactly where the card was.
      The bar stays mounted (it keeps the draft), merely hidden; the stack keeps its 32px foot
      padding, so the card is pulled back by the 24px the missing bar left behind. */
  [data-conversation-content]:has(.am-mesh-blank) [data-chain-overlay-fallback="conversation.composer"]{display:contents !important}
  [data-conversation-content]:has(.am-mesh-blank) [data-slot="conversation.composer.bar"]{display:none !important}
  [data-conversation-content][data-content-phase="hero"]:has(.am-mesh-blank) .am-mesh-blank{margin-top:-24px;padding-bottom:32px;width:min(calc(var(--dsh-composer-card-max-width,912px) + 2 * var(--dsh-composer-side-clearance,8px)),100%)}
.am-mesh-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);padding:0 var(--am-space-1);min-height:26px}
.am-mesh-id{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-id .am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* left main conversation focused on one swarm member */
.am-focus-bar{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;padding:8px 11px;border-radius:var(--am-radius-md);border:0.5px solid color-mix(in srgb,var(--am-accent) 38%,transparent);background:var(--am-accent-tint);font-size:var(--am-text-sm);color:var(--dsw-alias-label-primary,#111827);flex:none}
.am-focus-main{display:flex;align-items:center;gap:var(--am-space-3);min-width:0;flex:1 1 220px}
.am-focus-face{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex:none;border-radius:var(--am-radius-pill);background:var(--dsw-alias-bg-base,#fff);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));overflow:hidden}
.am-focus-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.am-focus-title{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:600;min-width:0}
.am-focus-meta{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-focus-composer{display:flex;flex-direction:column;gap:var(--am-space-2);padding:10px 14px;border-radius:var(--am-radius-lg);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--am-fill-subtle);flex:none}
.am-focus-note{font-size:var(--am-text-sm);line-height:1.55;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-focus-input{flex:1 1 auto;height:34px;min-width:0;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:inherit;font-size:var(--am-text-md);outline:none}
.am-focus-input:disabled{opacity:1;cursor:not-allowed}
.am-focus-feedback{font-size:var(--am-text-sm);line-height:1.55;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-focus-feedback[data-gate="queued"]{color:var(--am-accent)}
.am-focus-feedback[data-gate="blocked"]{color:var(--am-danger)}
/* folded system prompt wrappers: compact summary by default, original text on demand */
.am-sys-wrap{display:flex;flex-direction:column;margin:6px 0;border-radius:var(--am-radius-md);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--am-fill-subtle);overflow:hidden}
.am-sys-wrap-head{display:flex;align-items:center;min-width:0}
.am-sys-wrap-toggle{display:flex;align-items:center;gap:6px;width:100%;min-width:0;padding:6px 10px;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-size:var(--am-text-xs);line-height:1.4;text-align:left;cursor:pointer}
.am-sys-wrap-toggle:hover{background:var(--am-fill-strong)}
.am-sys-wrap-caret{flex:none}
.am-sys-wrap-title{font-weight:600;white-space:nowrap}
.am-sys-wrap-meta{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-sys-wrap-action{margin-left:auto;flex:none;text-decoration:underline}
.am-sys-wrap-raw{margin:0;padding:8px 10px 10px;max-height:240px;overflow:auto;white-space:pre-wrap;word-break:break-word;border-top:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.3));color:var(--dsw-alias-label-secondary,#4b5563);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:var(--am-text-xs);line-height:1.5}
.am-sys-wrap-text{white-space:pre-wrap}
.am-mesh-body{flex:1;min-height:0;overflow-y:auto;scrollbar-gutter:stable;overscroll-behavior:contain;display:flex;flex-direction:column;gap:var(--am-space-7);padding:4px 6px 10px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26)) transparent}
.am-mesh-body::-webkit-scrollbar{width:8px;height:8px}
.am-mesh-body::-webkit-scrollbar-thumb{border:2px solid transparent;background-clip:content-box;border-radius:var(--am-radius-pill);background-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26))}
.am-mesh-body::-webkit-scrollbar-thumb:hover{background-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.42))}
.am-empty-state{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--am-space-3);margin:auto;padding:36px 20px;text-align:center;animation:am-fade-in .3s ease-out}
.am-empty-face{display:inline-flex;align-items:center;justify-content:center;width:56px;height:56px;margin-bottom:2px;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle)}
.am-empty-title{font-size:var(--am-text-lg);font-weight:600;color:var(--dsw-alias-label-primary,#111827)}
.am-empty-hint{max-width:340px;font-size:var(--am-text-sm);line-height:1.6;color:var(--dsw-alias-label-tertiary,#6b7280)}

.am-msg{font-size:var(--am-text-md);line-height:1.65;word-break:break-word}
.am-msg.user{position:relative;align-self:flex-end;max-width:min(76%,560px);padding:9px 14px;border-radius:16px 16px 5px 16px;background:rgba(128,128,128,.14);background:var(--am-fill-subtle);color:var(--dsw-alias-label-primary,#111827);white-space:pre-wrap;transition:background .16s ease}
.am-msg.user:hover{background:rgba(128,128,128,.22);background:color-mix(in srgb,var(--dsw-alias-label-primary,#111827) 10%,transparent)}
.am-msg.assistant{position:relative;max-width:100%;color:var(--dsw-alias-label-primary,#111827);display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:var(--am-space-4);align-items:start}
.am-msg.error{font-size:var(--am-text-sm);color:var(--am-danger);padding:2px 4px}
.am-md p{margin:0 0 9px}
.am-md p:last-child{margin-bottom:0}
.am-md strong{font-weight:600}
.am-md code{padding:1px 5px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);font:12px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}
.am-md pre{margin:0;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);background:var(--am-fill-subtle);overflow:auto}
.am-md pre code{padding:0;background:transparent;font-size:var(--am-text-sm);line-height:1.5}
.am-md a{color:inherit;text-decoration:underline}
.am-think{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-think-toggle{border:0;background:transparent;padding:0;color:inherit;font-weight:500;font-size:var(--am-text-sm);cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-1)}
.am-think-body{margin-top:4px;padding:var(--am-space-2) var(--am-space-4);border-left:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));white-space:pre-wrap;font-size:var(--am-text-sm)}
.am-tool{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;padding:1px 2px}
.am-tool[data-status="failed"],.am-tool[data-status="error"]{color:var(--am-danger)}

.am-composer,.am-composer *,.am-status-row{box-sizing:border-box}
.am-page,.am-page *,.am-board,.am-board *{box-sizing:border-box}
.am-composer{position:relative;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:28px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));padding:8px 0 0;display:flex;flex-direction:column;gap:12px;box-shadow:0 2px 12px rgba(0,0,0,.04)}
.am-composer > .am-attach-row,.am-composer > .am-queue,.am-composer > .am-error-inline{padding:0 14px}
.am-textarea{width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-lg);line-height:24px;resize:none;outline:none;min-height:36px;max-height:var(--dsh-composer-text-max-height,336px);padding:4px 14px 0;overflow-y:auto}
.am-bar{display:flex;align-items:center;gap:var(--am-space-3);flex-wrap:nowrap;padding:0 var(--am-space-5) var(--am-space-3);min-height:42px}
.am-bar > .am-ctrl-group{flex-wrap:nowrap;min-width:0;flex:1 1 auto}
.am-bar > .am-ctrl-group:last-child{flex:none;margin-left:auto}
.am-status-row{display:flex;align-items:center;justify-content:center;gap:var(--am-space-5);min-height:24px;padding:0 var(--am-space-6) var(--am-space-1);margin-top:-4px}
.am-ctrl-group{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-1)}
.am-ghost-select{height:26px;max-width:144px;min-width:0;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;outline:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-ghost-select:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-ghost-input{height:26px;width:150px;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);outline:none}
.am-ghost-input::placeholder{color:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-send-circle{width:30px;height:30px;border-radius:var(--am-radius-pill);border:0;background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;font-size:var(--am-text-lg)}
.am-send-circle:disabled{opacity:.3;cursor:not-allowed}

.am-btn{height:28px;padding:0 11px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none}
.am-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-btn:disabled{opacity:.45;cursor:not-allowed}
.am-btn[data-on="true"]{background:var(--am-fill-strong);border-color:var(--dsw-alias-label-secondary,#4b5563);color:var(--dsw-alias-label-primary,#111827)}
.am-btn.primary{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-btn.primary:hover:not(:disabled){opacity:.88;background:var(--dsw-alias-label-primary,#111827)}
.am-btn.tiny{height:24px;padding:0 var(--am-space-3);font-size:var(--am-text-sm);border-radius:var(--am-radius-xs)}
.am-btn.danger{color:var(--am-danger);border-color:color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-tool-btn{height:26px;padding:0 8px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none;transition:background .12s,color .12s}
.am-tool-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn[data-on="true"]{background:var(--am-fill-strong);color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn:disabled{opacity:.45;cursor:not-allowed}
.am-tool-btn.icon-only{width:26px;padding:0;justify-content:center}
.am-cfg-trigger-effort{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-cfg-card{position:absolute;left:0;bottom:calc(100% + 8px);z-index:42;min-width:252px;width:max-content;max-width:320px;padding:6px;border-radius:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 10px 30px rgba(0,0,0,.14);display:flex;flex-direction:column;gap:2px}
.am-cfg-card[data-open="down"]{bottom:auto;top:calc(100% + 8px)}
.am-cfg-row{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:36px;padding:6px 10px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-md);font-weight:500;cursor:pointer;text-align:left;white-space:nowrap}
.am-cfg-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-cfg-val{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400;font-size:var(--am-text-sm);max-width:168px;overflow:hidden;text-overflow:ellipsis}
.am-cfg-subhead{display:flex;align-items:center;gap:6px;padding:3px 4px 6px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));margin-bottom:2px;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-cfg-back{display:inline-flex;align-items:center;gap:3px;border:0;background:transparent;padding:2px 6px;border-radius:var(--am-radius-xs);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);cursor:pointer}
.am-cfg-back:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-cfg-list{display:flex;flex-direction:column;gap:1px;max-height:240px;overflow-y:auto}
.am-cfg-group{padding:6px 10px 2px;font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-cfg-opt{display:flex;align-items:flex-start;gap:8px;width:100%;padding:7px 10px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);cursor:pointer;text-align:left}
.am-cfg-opt:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-cfg-opt[data-active="true"]{background:var(--am-fill-strong)}
.am-cfg-opt-icon{margin-top:2px;color:var(--dsw-alias-label-secondary,#4b5563);flex:none}
.am-cfg-opt-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.am-cfg-opt-title{font-weight:500;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-cfg-opt-desc{font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);line-height:1.35;white-space:normal}
.am-dot{width:7px;height:7px;border-radius:var(--am-radius-pill);display:inline-block;flex:none;background:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-dot.ok{background:var(--am-ok-dot)}
.am-dot.warn{background:var(--am-warn-dot)}
.am-dot.err{background:var(--am-danger-dot)}
.am-notice{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-empty-card{width:100%;padding:28px 20px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-1,transparent);text-align:center;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);word-break:break-all;overflow-wrap:anywhere}

/* single agent switcher (composer tool row) */
.am-switch-wrap{position:relative;display:inline-flex;flex:none}
.am-switch{height:26px;padding:0 var(--am-space-3);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-2);white-space:nowrap;flex:none}
.am-switch:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-switch-caret{font-size:var(--am-text-xs);opacity:.6}
.am-menu{position:absolute;left:0;bottom:calc(100% + 6px);z-index:40;min-width:200px;width:max-content;max-width:280px;padding:var(--am-space-2);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:2px}
.am-menu[data-open="down"]{bottom:auto;top:calc(100% + 6px)}
.am-menu-item{display:flex;align-items:center;gap:var(--am-space-3);width:100%;height:34px;padding:0 10px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;text-align:left;white-space:nowrap;transition:background .1s}
.am-menu-item:hover{background:rgba(128,128,128,.11)}
.am-menu-item[data-active="true"]{background:var(--am-accent-tint);box-shadow:inset 2px 0 0 var(--am-accent)}
.am-menu-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-menu-check{margin-left:auto;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);flex:none}
.am-menu-danger{color:var(--am-danger)}
.am-menu-item .am-menu-hint,.am-pop-item .am-menu-hint{margin-left:auto;font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-menu-sep{height:0.5px;margin:4px 2px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.18))}
.am-check{display:flex;align-items:center;gap:var(--am-space-2);padding:5px 8px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;user-select:none;white-space:nowrap}

.am-approval-row{border:0.5px solid color-mix(in srgb,var(--am-warn) 55%,transparent);border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);background:var(--am-warn-tint);display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;font-size:var(--am-text-sm)}
.am-diff-box{margin:0;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--am-fill-subtle);font:11.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;max-height:220px;overflow:auto;white-space:pre-wrap}

/* board / settings */
.am-page{width:100%;max-width:780px;min-width:0;padding:8px 0 36px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-board{width:100%;max-width:1080px;min-width:0;margin:0 auto;padding:24px 28px 48px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-page > *,.am-board > *{width:100%;min-width:0}
.am-head-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-4);width:100%;min-width:0}
.am-head-row > div:first-child{min-width:0;flex:1 1 220px}
.am-h1{margin:0;font-size:var(--am-text-xl);font-weight:600;line-height:26px}
.am-sub{margin:4px 0 0;font-size:var(--am-text-md);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-tabs{display:flex;flex-wrap:wrap;gap:22px;width:100%;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));margin-top:2px}
.am-tab{position:relative;border:0;background:transparent;padding:7px 1px 9px;font-weight:500;font-size:var(--am-text-md);line-height:20px;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer;white-space:nowrap}
.am-tab:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-tab[data-active=true]{color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-tab[data-active=true]::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:var(--am-radius-xs) var(--am-radius-xs) 0 0;background:var(--dsw-alias-label-primary,#111827)}
.am-group-title{margin:0 0 8px;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-list{width:100%;min-width:0;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-md);overflow:hidden;background:var(--dsw-alias-bg-layer-1,transparent)}
.am-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-4);padding:12px 14px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-row:first-child{border-top:0}
.am-row-main{display:flex;align-items:center;gap:var(--am-space-4);min-width:0;flex:1 1 200px}
.am-row-text{min-width:0;flex:1 1 180px}
.am-row-title{display:flex;align-items:center;gap:var(--am-space-2);font-size:var(--am-text-md);font-weight:500;color:var(--dsw-alias-label-primary,#111827)}
.am-row-hint{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-row-actions{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-3);flex:none}
.am-row > .am-select,.am-row > .am-input{width:220px;max-width:100%;flex:none}
.am-switch-toggle{position:relative;width:32px;height:18px;border-radius:var(--am-radius-pill);border:0;background:var(--dsw-alias-border-l2,rgba(128,128,128,.35));cursor:pointer;padding:2px;transition:background .15s;flex:none}
.am-switch-toggle[data-on=true]{background:var(--dsw-alias-label-primary,#111827)}
.am-switch-knob{display:block;width:14px;height:14px;border-radius:var(--am-radius-pill);background:var(--dsw-alias-bg-base,#fff);transition:transform .15s}
.am-switch-toggle[data-on=true] .am-switch-knob{transform:translateX(14px)}
.am-footer-bar{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:var(--am-space-3);width:100%}

/* agent gallery & profile drawer */
.am-roster{display:flex;flex-direction:column;gap:14px;width:100%;min-width:0}
.am-agent-toolbar{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;width:100%}
.am-agent-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(228px,1fr));gap:12px;width:100%;min-width:0}
.am-agent-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border-radius:var(--am-radius-lg);border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-base,#fff);cursor:pointer;transition:border-color .15s,box-shadow .15s,transform .15s,opacity .15s}
.am-agent-card:hover{border-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.48));box-shadow:0 4px 14px rgba(0,0,0,.05)}
.am-agent-card[data-selected="true"]{border-color:var(--am-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--am-accent) 15%,transparent)}
.am-agent-card[data-disabled="true"]{opacity:.68}
.am-agent-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.am-agent-card-id{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 auto}
.am-agent-avatar{width:40px;height:40px;border-radius:var(--am-radius-pill);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));box-shadow:0 2px 6px rgba(0,0,0,.05);display:inline-flex;align-items:center;justify-content:center;flex:none}
.am-agent-card-title{font-size:var(--am-text-md);font-weight:600;color:var(--dsw-alias-label-primary,#111827);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-agent-card-sub{display:flex;align-items:center;gap:6px;margin-top:3px;min-width:0}
.am-agent-summary{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);padding:6px 9px;border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-agent-caps{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.am-agent-card-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto;padding-top:4px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14))}
.am-agent-more-btn{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:4px 2px;font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer}
.am-agent-more-btn:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-profile{width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-lg);padding:18px;display:flex;flex-direction:column;gap:16px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 4px 18px rgba(0,0,0,.04)}
.am-profile-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-5);flex-wrap:wrap}
.am-profile-id{display:flex;align-items:center;gap:12px;min-width:0;flex:1 1 auto}
.am-profile-id > div{min-width:0}
.am-profile-name{margin:0;font-size:var(--am-text-xl);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-profile-meta{display:flex;align-items:center;gap:var(--am-space-3);flex-wrap:wrap;margin-top:3px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-profile-section{display:flex;flex-direction:column;gap:12px}
.am-profile .am-mono{padding:8px 10px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);font-size:var(--am-text-xs);line-height:1.45;min-width:0}
.am-adv-box{border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));padding-top:10px;display:flex;flex-direction:column;gap:10px}
.am-adv-toggle{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:2px 0;font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer;align-self:flex-start}
.am-adv-toggle:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-adv-row{display:flex;align-items:center;gap:8px;width:100%}
.am-adv-row .am-input{flex:1 1 auto}
.am-save-badge{font-size:var(--am-text-xs);color:var(--am-ok);font-weight:500}
.am-pill{display:inline-flex;align-items:center;gap:var(--am-space-1);padding:2px 8px;border-radius:var(--am-radius-pill);font-size:var(--am-text-xs);font-weight:500;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-pill.ok{color:var(--am-ok);border-color:color-mix(in srgb,var(--am-ok) 35%,transparent)}
.am-pill.warn{color:var(--am-warn);border-color:color-mix(in srgb,var(--am-warn) 35%,transparent)}
.am-pill.err{color:var(--am-danger);border-color:color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-defaults{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--am-space-4);width:100%}
@media (max-width:560px){.am-defaults{grid-template-columns:1fr}}
.am-field{display:flex;flex-direction:column;gap:var(--am-space-1);min-width:0;width:100%;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-input,.am-select{height:30px;padding:0 9px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);outline:none;min-width:0}
.am-field > .am-input,.am-field > .am-select{width:100%;max-width:100%}
.am-input:disabled,.am-select:disabled{opacity:.6;cursor:not-allowed}
.am-input:focus,.am-select:focus{border-color:var(--dsw-alias-label-primary,#111827)}
.am-kv{display:grid;grid-template-columns:110px minmax(0,1fr);gap:var(--am-space-2) var(--am-space-5);font-size:var(--am-text-sm)}
.am-kv dt{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-kv dd{margin:0;color:var(--dsw-alias-label-secondary,#4b5563);word-break:break-all}
.am-row-logo{display:inline-flex;align-items:center;justify-content:center;margin-right:5px;flex:none;vertical-align:middle}

/* pixel mascot: which agent is answering */
.am-mascot{display:inline-block;flex:none;background-repeat:no-repeat;background-size:100% 100%;image-rendering:pixelated}
.am-composer-top{position:absolute;left:12px;top:-12px;display:inline-flex;align-items:center;gap:var(--am-space-2);height:24px;padding:0 9px 0 3px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-xs);font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);max-width:72%}
.am-composer-top .am-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.am-msg.assistant .am-msg-body{flex:1;min-width:0;padding-top:1px}
.am-msg.assistant .am-md{overflow-wrap:anywhere}
.am-msg.user .am-attach-row{justify-content:flex-end;margin-top:6px}

/* attachments, mention/command menus, queue */
.am-attach-row{display:flex;flex-wrap:wrap;gap:var(--am-space-2)}
.am-chip{display:inline-flex;align-items:center;gap:var(--am-space-2);max-width:230px;height:24px;padding:0 5px 0 8px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-chip img{width:16px;height:16px;border-radius:var(--am-radius-xs);object-fit:cover;flex:none}
.am-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-chip-x{border:0;background:transparent;color:inherit;cursor:pointer;font-size:var(--am-text-sm);line-height:1;padding:0 2px}
.am-drop{outline:1.5px dashed var(--dsw-alias-label-tertiary,#9ca3af);outline-offset:3px}
.am-pop{position:absolute;left:8px;right:8px;bottom:calc(100% + 6px);z-index:46;max-height:230px;overflow-y:auto;padding:5px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:1px}
.am-pop-item{display:flex;align-items:center;gap:var(--am-space-3);width:100%;padding:var(--am-space-2) var(--am-space-3);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;text-align:left;transition:background .1s}
.am-pop-item:hover{background:rgba(128,128,128,.11)}
.am-pop-item[data-active="true"]{background:var(--am-accent-tint);box-shadow:inset 2px 0 0 var(--am-accent)}
.am-editor{position:relative;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;cursor:text}
.am-editor[data-empty="true"]::before{content:attr(data-placeholder);color:var(--dsw-alias-label-tertiary,#9ca3af);pointer-events:none;position:absolute;left:14px;right:14px;top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-mention-pill{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px 0 6px;margin:0 2px;border-radius:var(--am-radius-pill);border:1px solid color-mix(in srgb,var(--am-accent) 30%,transparent);background:var(--am-accent-tint);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-md);font-weight:500;line-height:20px;vertical-align:-2px;user-select:none;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,box-shadow .12s}
.am-mention-pill:hover{background:color-mix(in srgb,var(--am-accent) 16%,transparent);border-color:color-mix(in srgb,var(--am-accent) 46%,transparent)}
.am-mention-pill[data-open="true"]{border-color:var(--am-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--am-accent) 18%,transparent)}
.am-mention-pill[data-adapter="qoder"]{border-color:rgba(42,219,92,.36);background:rgba(42,219,92,.10)}
.am-mention-pill[data-adapter="qoder"]:hover{background:rgba(42,219,92,.17);border-color:rgba(42,219,92,.52)}
.am-mention-pill[data-adapter="qoder"][data-open="true"]{border-color:#22c55e;box-shadow:0 0 0 2px rgba(42,219,92,.20)}
.am-mention-pill[data-adapter="antigravity"]{border-color:rgba(49,134,255,.34);background:rgba(49,134,255,.10)}
.am-mention-pill[data-adapter="antigravity"]:hover{background:rgba(49,134,255,.16);border-color:rgba(49,134,255,.50)}
.am-mention-pill[data-adapter="antigravity"][data-open="true"]{border-color:#3186FF;box-shadow:0 0 0 2px rgba(49,134,255,.20)}
.am-mention-pill[data-kind="member"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--am-fill-subtle);cursor:default}
.am-mention-pill.in-msg{height:20px;padding:0 6px 0 5px;font-size:var(--am-text-sm);line-height:18px;vertical-align:-2px;cursor:default}
.am-mention-meta{font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);max-width:110px;overflow:hidden;text-overflow:ellipsis}
.am-mention-caret{font-size:10px;opacity:.65;margin-left:1px}
.am-pop-empty{padding:var(--am-space-2) var(--am-space-3);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-queue{display:flex;flex-direction:column;gap:var(--am-space-1)}
.am-queue-row{display:flex;align-items:center;gap:var(--am-space-3);padding:5px 8px;border-radius:var(--am-radius-md);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-queue-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* plan, notices, tool details, usage meter */
.am-plan{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:5px}
.am-plan-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-3);width:100%;border:0;background:transparent;padding:0;font-weight:600;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;text-align:left}
.am-plan-item{display:flex;align-items:flex-start;gap:var(--am-space-2);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-plan-item[data-status="completed"]{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-notice-row{display:flex;align-items:flex-start;gap:var(--am-space-3);padding:6px 9px;border-radius:var(--am-radius-md);font-size:var(--am-text-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));color:var(--dsw-alias-label-secondary,#4b5563)}
.am-notice-row[data-severity="error"]{border-color:color-mix(in srgb,var(--am-danger) 45%,transparent);color:var(--am-danger)}
.am-notice-row[data-severity="warning"]{border-color:color-mix(in srgb,var(--am-warn) 50%,transparent);color:var(--am-warn)}
.am-notice-body{flex:1;min-width:0}
.am-tool-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0}
.am-tool-toggle{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:0 2px;text-decoration:underline}
.am-tool-detail{width:100%;margin:2px 0 0 14px;padding:var(--am-space-2) var(--am-space-3);border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);font-size:var(--am-text-xs);white-space:pre-wrap;max-height:190px;overflow:auto}
/* execution log: the single collapsible area for raw tool calls and thinking */
.am-exec-log{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);padding:var(--am-space-2) var(--am-space-3);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log[data-failed="true"]{border-color:color-mix(in srgb,var(--am-danger) 40%,transparent)}
.am-exec-log-head{display:flex;align-items:center;gap:var(--am-space-2);width:100%;border:0;background:transparent;padding:0;color:inherit;font:inherit;font-size:var(--am-text-sm);cursor:pointer;text-align:left}
.am-exec-log-head:hover .am-exec-log-title{color:var(--dsw-alias-label-primary,#111827)}
.am-exec-log-caret{width:12px;flex:none}
.am-exec-log-title{font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-exec-log-meta{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log-alert{font-weight:600;color:var(--am-danger)}
.am-exec-log-running{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log-body{margin-top:var(--am-space-2);padding-top:var(--am-space-2);border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));display:flex;flex-direction:column;gap:var(--am-space-2);max-height:360px;overflow:auto}
.am-exec-log-body .am-tool{padding:1px 0}
/* transcript turns: spacing carries the hierarchy, one prompt plus its records is one turn */
.am-turn{display:flex;flex-direction:column;gap:var(--am-space-3);min-width:0;animation:am-rise .22s ease-out both}
.am-msg-face{flex:none;display:inline-flex}
.am-typing-label{color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500}
.am-typing-dots{display:inline-flex;align-items:center;gap:3px}
.am-typing-dots span{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.35;animation:am-bounce 1.25s ease-in-out infinite}
.am-typing-dots span:nth-child(2){animation-delay:.15s}
.am-typing-dots span:nth-child(3){animation-delay:.3s}
.am-turn-status{display:flex;align-items:center;gap:var(--am-space-2);min-height:20px;margin-left:calc(22px + var(--am-space-4));font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);animation:am-fade-in .18s ease-out}
.am-turn-status-phase{font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-turn-status-time{font-size:var(--am-text-xs);font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-turn-done{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-height:20px;margin-left:calc(22px + var(--am-space-4));font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);opacity:.82;transition:opacity .15s ease;animation:am-fade-in .22s ease-out}
.am-turn-done:hover{opacity:1}
.am-turn-done-mark{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex:none;border-radius:50%;background:var(--am-ok-tint);color:var(--am-ok);font-size:9px;font-weight:700}
.am-turn-done-title{font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-turn-done[data-state="failed"]{color:var(--am-danger);opacity:.95}
.am-turn-done[data-state="failed"] .am-turn-done-title{color:var(--am-danger)}
.am-turn-done[data-state="failed"] .am-turn-done-mark{background:var(--am-danger-tint);color:var(--am-danger)}
.am-turn-done-sep{opacity:.45}
.am-turn-done-time{font-variant-numeric:tabular-nums}
.am-stream-caret{display:inline-block;width:2px;height:1em;margin-left:2px;vertical-align:-2px;border-radius:1px;background:currentColor;animation:am-caret 1.05s steps(1,end) infinite}
@keyframes am-rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes am-fade-in{from{opacity:0}to{opacity:1}}
@keyframes am-spin{to{transform:rotate(360deg)}}
@keyframes am-bounce{0%,60%,100%{transform:translateY(0);opacity:.35}30%{transform:translateY(-3px);opacity:.9}}
@keyframes am-caret{0%,45%{opacity:.15}50%,100%{opacity:.8}}
.am-meter{display:inline-flex;align-items:center;gap:var(--am-space-2);font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-meter-bar{width:54px;height:4px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);overflow:hidden;flex:none}
.am-meter-fill{height:100%;background:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-pane{height:100%;min-height:0;width:100%}
.am-error-inline{font-size:var(--am-text-sm);color:var(--am-danger)}
.am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}

/* swarm */
.am-swarm{display:flex;flex-direction:column;gap:16px;width:100%;min-width:0}
.am-swarm-start{display:flex;flex-direction:column;gap:12px;width:100%;min-width:0;padding:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-lg);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-swarm-goal{height:auto;min-height:60px;padding:8px 9px;line-height:1.5;resize:vertical}
.am-chip-toggle{height:26px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-sm);font-weight:500;cursor:pointer;white-space:nowrap}
.am-chip-toggle[data-on=true]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-swarm-card{display:flex;flex-direction:column;gap:12px;width:100%;min-width:0;padding:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-lg);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-swarm-head{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--am-space-5);flex-wrap:wrap}
.am-swarm-members{display:flex;flex-direction:column;gap:8px}
.am-member{padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-member-head{display:flex;align-items:flex-start;gap:var(--am-space-4)}
.am-line{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-line[data-kind=blocked]{color:var(--am-warn)}
.am-line[data-kind=waiting]{color:var(--dsw-alias-label-secondary,#4b5563)}
.am-topo{width:100%;max-height:360px;min-height:116px;color:var(--dsw-alias-label-tertiary,#6b7280);display:block;overflow:visible}
.am-topo-node{transition:opacity .15s,transform .15s}
.am-topo-node[data-clickable="true"]{cursor:pointer}
.am-topo-avatar-bg{fill:var(--dsw-alias-bg-base,#ffffff);stroke:rgba(156,163,175,.55);stroke-width:1.8;transition:stroke .15s,stroke-width .15s}
.am-topo-node:hover .am-topo-avatar-bg{stroke-width:2.2}
.am-topo-node[data-state=waiting] .am-topo-avatar-bg{stroke:var(--am-ok-dot)}
.am-topo-node[data-state=working] .am-topo-avatar-bg{stroke:var(--am-warn-dot);stroke-width:2.2}
.am-topo-node[data-state=spawning] .am-topo-avatar-bg{stroke:var(--am-warn-dot)}
.am-topo-node[data-state=queued] .am-topo-avatar-bg{stroke:rgba(107,114,128,.55)}
.am-topo-node[data-state=failed] .am-topo-avatar-bg{stroke:var(--am-danger-dot);stroke-width:2.2}
.am-topo-node[data-state=killed]{opacity:.52}
.am-topo-node[data-state=killed] .am-topo-avatar-bg{stroke:rgba(156,163,175,.45)}
.am-topo-node[data-selected="true"] .am-topo-avatar-bg{stroke-width:2.6}
.am-topo-mascot{image-rendering:pixelated}
.am-topo-name{fill:var(--dsw-alias-label-primary,#111827);font-size:12.5px;font-weight:600}
.am-topo-status{fill:var(--dsw-alias-label-tertiary,#6b7280);font-size:11.5px;font-weight:400}
.am-topo-edge{fill:none;stroke:rgba(128,128,128,.42);stroke-width:1.4;stroke-linecap:round}
.am-topo-edge.peer{stroke-dasharray:3 3;stroke:rgba(128,128,128,.35)}
.am-topo-edge.paused{stroke:var(--am-danger-dot);stroke-dasharray:4 3}
.am-topo-spawn{fill:none;stroke:rgba(128,128,128,.34);stroke-width:1.4;stroke-linecap:round;stroke-dasharray:4 3}
.am-topo-overview{display:flex;flex-direction:column;gap:10px;padding:11px 12px;border-radius:var(--am-radius-lg);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-topo-section{display:flex;flex-direction:column;gap:4px;min-width:0}
.am-topo-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.am-topo-label{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280);letter-spacing:.02em}
.am-topo-goal-text{font-size:var(--am-text-sm);color:var(--dsw-alias-label-primary,#111827);line-height:1.5;white-space:pre-wrap;word-break:break-word}
.am-topo-goal-text[data-clamped="true"]{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.am-topo-charter-text{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);line-height:1.45;white-space:pre-wrap;word-break:break-word;padding:6px 8px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chips{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.am-topo-chip{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 7px;border-radius:var(--am-radius-pill);font-size:11px;font-weight:500;background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chip[data-tone="warn"]{background:var(--am-warn-tint);color:var(--am-warn);border-color:color-mix(in srgb,var(--am-warn) 32%,transparent)}
.am-topo-chip[data-tone="danger"]{background:var(--am-danger-tint);color:var(--am-danger);border-color:color-mix(in srgb,var(--am-danger) 30%,transparent)}
.am-topo-chip[data-tone="ok"]{background:var(--am-ok-tint);color:var(--am-ok);border-color:color-mix(in srgb,var(--am-ok-dot) 28%,transparent)}
.am-topo-roster{display:flex;flex-direction:column;gap:5px;padding-top:8px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item{display:flex;align-items:flex-start;gap:8px;width:100%;padding:6px 8px;border-radius:var(--am-radius-sm);border:0.5px solid transparent;background:transparent;text-align:left;cursor:pointer;transition:background .12s,border-color .12s}
.am-topo-roster-item:hover{background:var(--am-fill-subtle);border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item[data-selected="true"]{background:var(--am-fill-strong);border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-topo-roster-item[data-proposed="true"]{border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.5));opacity:.85}
.am-topo-node[data-state=proposed]{opacity:.72}
.am-topo-node[data-state=proposed] .am-topo-avatar-bg{stroke:rgba(156,163,175,.8);stroke-dasharray:4 3}
.am-proposal-panel{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.42));border-radius:var(--am-radius-md);background:var(--am-fill-subtle)}
.am-proposal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.am-proposal-card{display:flex;flex-direction:column;gap:5px;padding:7px 9px;border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.45));border-radius:var(--am-radius-sm);background:transparent}
.am-proposal-card[data-editing="true"]{border-color:var(--dsw-alias-label-primary,#111827);background:var(--am-fill-subtle)}
.am-proposal-card-head{display:flex;flex-direction:column;gap:5px;cursor:pointer;border-radius:var(--am-radius-xs)}
.am-proposal-card-head:hover{background:var(--am-fill-subtle)}
.am-proposal-editor{display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.38))}
.am-recovered-card{display:flex;flex-direction:column;gap:5px;padding:8px 9px;border:0.5px dashed var(--am-warn);border-radius:var(--am-radius-sm);background:transparent}
.am-topo-roster-item[data-health="missing"],.am-topo-roster-item[data-health="invalid"]{border:0.5px dashed var(--am-danger)}
.am-proposal-brief{font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;white-space:pre-wrap}
.am-tree-row[data-proposed="true"]{border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.48));background:var(--am-fill-subtle);opacity:.88}
.am-topo-roster-dot{width:7px;height:7px;border-radius:50%;margin-top:5px;flex:none}
.am-topo-roster-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.am-topo-roster-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:var(--am-text-xs)}
.am-topo-roster-name{font-weight:600;color:var(--dsw-alias-label-primary,#111827)}
.am-topo-roster-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:11px}
.am-topo-roster-scope{font-size:11.5px;color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-swarm-board{display:flex;flex-direction:column;gap:8px}
.am-post{padding:10px 12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 1px 3px rgba(0,0,0,.03);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:7px}
.am-post[data-kind="result"]{border-left:2.5px solid var(--am-ok-dot)}
.am-post[data-kind="question"]{border-left:2.5px solid var(--am-warn-dot)}
.am-post[data-kind="blocker"]{border-left:2.5px solid var(--am-danger-dot)}
.am-post[data-kind="brief"],.am-post[data-kind="directive"]{border-left:2.5px solid var(--am-accent)}
.am-post[data-urgent=true]{border-color:color-mix(in srgb,var(--am-danger) 50%,transparent);background:var(--am-danger-tint)}
.am-post-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-post-seq{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-post-meta-right{margin-left:auto;display:inline-flex;align-items:center;gap:5px;flex:none}
.am-board-pill{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px 0 5px;border-radius:var(--am-radius-pill);border:1px solid rgba(128,128,128,.24);background:rgba(128,128,128,.08);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;line-height:1;white-space:nowrap;transition:background .12s,border-color .12s}
button.am-board-pill{cursor:pointer}
button.am-board-pill:hover{filter:brightness(.96)}
.am-board-pill[data-adapter="dsh"]{border-color:color-mix(in srgb,var(--am-accent) 30%,transparent);background:var(--am-accent-tint)}
.am-board-pill[data-adapter="qoder"]{border-color:rgba(42,219,92,.36);background:rgba(42,219,92,.11)}
.am-board-pill[data-adapter="antigravity"]{border-color:rgba(49,134,255,.32);background:rgba(49,134,255,.10)}
.am-board-pill[data-adapter="claude"]{border-color:rgba(201,106,75,.34);background:rgba(201,106,75,.10)}
.am-board-pill[data-adapter="codex"]{border-color:rgba(132,102,246,.34);background:rgba(132,102,246,.10)}
.am-board-pill[data-role="host"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--am-fill-subtle);padding:0 8px}
.am-board-pill[data-role="all"]{border-color:rgba(99,102,241,.3);background:rgba(99,102,241,.09);padding:0 8px}
.am-post-kind{display:inline-flex;align-items:center;height:19px;padding:0 6px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:10.5px;font-weight:500;white-space:nowrap}
.am-post-kind[data-kind="result"]{background:var(--am-ok-tint);color:var(--am-ok)}
.am-post-kind[data-kind="question"]{background:var(--am-warn-tint);color:var(--am-warn)}
.am-post-kind[data-kind="blocker"]{background:var(--am-danger-tint);color:var(--am-danger)}
.am-post-kind[data-kind="brief"],.am-post-kind[data-kind="directive"]{background:var(--am-accent-tint);color:var(--am-accent)}
.am-arrow{opacity:.55;font-size:11px}
.am-post-body{white-space:pre-wrap;word-break:break-word;line-height:1.55;color:var(--dsw-alias-label-primary,#111827)}
.am-restores{padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid color-mix(in srgb,var(--am-warn) 50%,transparent);background:var(--am-warn-tint);font-size:var(--am-text-sm);color:var(--am-warn);display:flex;flex-direction:column;gap:2px}

/* swarm composer bar, @Agent slot capsules & popover */
.am-swarm-strip{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-3);padding:7px 11px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));font-size:var(--am-text-sm)}
.am-swarm-strip-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0;flex-wrap:wrap}
.am-swarm-bar{display:flex;flex-direction:column;gap:6px;padding:6px 14px 4px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-swarm-bar-top{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-2);flex-wrap:wrap;font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-slot-row{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2)}
.am-slot-chip{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 6px 0 7px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;max-width:100%}
.am-slot-chip[data-open="true"]{border-color:var(--dsw-alias-label-primary,#111827)}
.am-slot-btn{display:inline-flex;align-items:center;gap:5px;border:0;background:transparent;padding:0;color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.am-slot-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-slot-pop{position:absolute;left:12px;right:12px;bottom:calc(100% + 6px);z-index:45;padding:12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 14px 36px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:10px}
.am-slot-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--am-text-sm);font-weight:600}
.am-slot-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%}
.am-effort-pills{display:flex;flex-wrap:wrap;gap:4px}
.am-pop-section{padding:4px 8px 2px;font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280)}

/* right-side swarm dock */
.am-dock{display:flex;flex-direction:column;height:100%;min-height:0;width:100%;padding:10px 12px 12px;gap:10px;box-sizing:border-box}
.am-dock *{box-sizing:border-box}
.am-dock-modebar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none}
.am-seg{display:inline-flex;padding:2px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);gap:2px}
.am-seg-btn{height:24px;padding:0 10px;border:0;border-radius:var(--am-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap}
.am-seg-btn[data-active="true"]{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);box-shadow:0 1px 2px rgba(0,0,0,.08)}
.am-dock-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;flex:none}
.am-dock-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px}
.am-dock-tabs{display:flex;gap:14px;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));flex:none}
.am-dock-tabs .am-tab{padding:5px 1px 7px;font-size:var(--am-text-sm)}
.am-tree-row{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,transparent)}
.am-tree-row[data-depth="1"]{margin-left:14px;border-left:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35))}
.am-tree-row[data-depth="2"]{margin-left:28px;border-left:2px solid rgba(59,130,246,.45)}
.am-tree-row[data-selected="true"]{border-color:var(--dsw-alias-label-primary,#111827)}
.am-tree-row[data-clickable="true"]{cursor:pointer;transition:background .12s,border-color .12s}
.am-tree-row[data-clickable="true"]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.06));border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.36))}
.am-tree-row-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.am-tree-row-actions{display:inline-flex;align-items:center;gap:4px;flex:none}
.am-member-strip{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;flex:none}
.am-member-pill{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap;flex:none}
.am-member-pill[data-active="true"]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#fff)}
.am-board-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:none}
.am-tag{display:inline-flex;align-items:center;padding:1px 6px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:10.5px;font-weight:500;white-space:nowrap}
.am-code-wrap{position:relative;margin:0 0 8px}
.am-code-wrap pre{margin:0}
.am-code-copy{position:absolute;top:6px;right:6px;height:22px;padding:0 7px;border-radius:var(--am-radius-xs);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);cursor:pointer;opacity:.75;transition:opacity .12s}
.am-code-copy:hover{opacity:1;color:var(--dsw-alias-label-primary,#111827)}
/* #5 direct-manipulation work graph: green gate badge, in-place node cards, full-canvas reuse */
.am-gate-badge{display:inline-flex;align-items:center;height:18px;padding:0 7px;border-radius:var(--am-radius-pill);border:0.5px solid color-mix(in srgb,var(--am-ok-dot) 55%,transparent);background:var(--am-ok-tint);color:var(--am-ok);font-size:10.5px;font-weight:600;white-space:nowrap}
.am-tree-row[data-paused="true"]{border-style:dashed;border-color:color-mix(in srgb,var(--am-warn) 45%,transparent);background:var(--am-warn-tint)}
.am-line[data-kind="paused"]{color:var(--am-warn)}
.am-node-cards{display:flex;flex-direction:column;gap:6px}
/* #6 unified attention inbox: top-of-workbench triage bar + collapsible drawer */
.am-inbox{display:flex;flex-direction:column;gap:6px;flex:none;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));border-radius:var(--am-radius-md);background:var(--am-fill-subtle);padding:6px 8px}
.am-inbox[data-empty="true"]{background:transparent;border-style:dashed;opacity:.85}
.am-inbox-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.am-inbox-toggle{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;border:0;background:transparent;padding:2px 0;color:var(--dsw-alias-label-primary,#111827);cursor:pointer;font:inherit;text-align:left}
.am-inbox-badge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:var(--am-radius-pill);background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-xs);font-weight:700}
.am-inbox-badge[data-empty="true"]{background:var(--am-fill-subtle);color:var(--dsw-alias-label-tertiary,#6b7280);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32))}
.am-inbox-title{font-size:var(--am-text-sm);font-weight:600}
.am-inbox-chip{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:10.5px;font-weight:500;white-space:nowrap}
.am-inbox-chip[data-kind="permission"]{color:#b91c1c;border-color:rgba(185,28,28,.35)}
.am-inbox-chip[data-kind="blocker"]{color:#b45309;border-color:rgba(180,83,9,.35)}
.am-inbox-chip[data-kind="deliverable"]{color:#15803d;border-color:rgba(21,128,61,.3)}
.am-inbox-chip[data-empty="true"]{opacity:.55}
.am-inbox-hint{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-inbox-drawer{display:none;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto;padding:2px 1px 0}
.am-inbox[data-open="true"] .am-inbox-drawer{display:flex}
.am-inbox-empty{padding:8px 4px;font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-inbox-item{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));background:var(--dsw-alias-bg-base,#fff)}
.am-inbox-item-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.am-inbox-subject{font-size:var(--am-text-sm);font-weight:600}
.am-inbox-vendor{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-inbox-kind{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:var(--am-radius-xs);font-size:10.5px;font-weight:600;background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);white-space:nowrap}
.am-inbox-kind[data-tone="err"]{color:#b91c1c;background:rgba(185,28,28,.1)}
.am-inbox-kind[data-tone="warn"]{color:#b45309;background:rgba(180,83,9,.12)}
.am-inbox-kind[data-tone="ok"]{color:#15803d;background:rgba(21,128,61,.1)}
.am-inbox-requester,.am-inbox-time{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap}
.am-inbox-time{margin-left:auto}
.am-inbox-item-title{font-size:var(--am-text-sm);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-inbox-item-summary{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.am-inbox-actions{display:flex;flex-wrap:wrap;gap:4px}
.am-inbox-host-dot{width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-border-l2,rgba(128,128,128,.4));flex:none}
.am-workbench-full{height:auto;min-height:520px;max-height:calc(100vh - 220px)}
.am-workbench-full .am-dock-body{max-height:calc(100vh - 320px)}
.am-scroll-wrap{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
.am-scroll-bottom{position:absolute;left:50%;bottom:10px;z-index:10;transform:translateX(-50%);display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.08);transition:transform .15s ease,background .15s ease}
.am-scroll-bottom:hover{transform:translateX(-50%) translateY(-1px);background:var(--am-fill-subtle)}
.am-typing{display:inline-flex;align-items:center;gap:7px;min-height:20px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);padding:0}
.am-typing-pulse{display:inline-block;width:9px;height:9px;flex:none;border-radius:var(--am-radius-pill);border:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.38));border-top-color:var(--dsw-alias-label-secondary,#4b5563);animation:am-spin .9s linear infinite}
@media (prefers-reduced-motion:reduce){.am-turn,.am-turn-done,.am-turn-status{animation:none}.am-typing-pulse{animation-duration:2.6s}.am-stream-caret{animation:none;opacity:.65}.am-scroll-bottom{transition:none}}
@media (max-width:720px){.am-mesh{gap:var(--am-space-2)}.am-mesh-body{gap:18px;padding:4px 2px 8px}.am-msg.user{max-width:88%}.am-msg.assistant{column-gap:var(--am-space-3)}.am-turn{gap:var(--am-space-2)}}
@media (max-width:560px){.am-bar{flex-wrap:wrap;row-gap:6px;padding:0 var(--am-space-3) var(--am-space-2);min-height:36px}.am-bar > .am-ctrl-group{flex:1 1 auto}.am-bar > .am-ctrl-group:last-child{flex:none;margin-left:auto}.am-bar .am-tool-btn,.am-bar .am-switch{padding:0 6px}.am-code-copy{display:none}}
@media (max-width:480px){.am-msg.user{max-width:92%;padding:8px 12px;border-radius:14px 14px 5px 14px}.am-msg.assistant{grid-template-columns:minmax(0,1fr)}.am-msg.assistant .am-msg-face{display:none}.am-turn-status,.am-turn-done{margin-left:0}.am-turn-done{font-size:var(--am-text-2xs);gap:4px}}
`;
    return CSS;
  }
  __name(cssTemplate, "cssTemplate");

  // packages/dsh-plugin-agent-mesh/ui/src/stream-reveal.ts
  var DEFAULT_OPTIONS = {
    catchupMs: 180,
    velocityTauMs: 90,
    minCps: 26,
    maxCps: 260,
    burstBacklog: 60,
    burstCps: 520,
    snapBacklog: 1200,
    maxFrameMs: 64,
    reducedMotion: false
  };
  var FIRST_FRAME_MS = 1e3 / 60;
  var EXTENDING_MARK = /\p{M}/u;
  var REGIONAL_INDICATOR_START = 127462;
  var REGIONAL_INDICATOR_END = 127487;
  var ZWJ = 8205;
  function codePointSize(cp) {
    return cp > 65535 ? 2 : 1;
  }
  __name(codePointSize, "codePointSize");
  function isRegionalIndicator(cp) {
    return cp >= REGIONAL_INDICATOR_START && cp <= REGIONAL_INDICATOR_END;
  }
  __name(isRegionalIndicator, "isRegionalIndicator");
  function isExtendingCodePoint(cp) {
    if (cp === ZWJ) return true;
    if (cp >= 127995 && cp <= 127999) return true;
    if (cp >= 917536 && cp <= 917631) return true;
    return EXTENDING_MARK.test(String.fromCodePoint(cp));
  }
  __name(isExtendingCodePoint, "isExtendingCodePoint");
  function codePointBefore(text, index) {
    const low = text.charCodeAt(index - 1);
    if (low >= 56320 && low <= 57343 && index >= 2) {
      const high = text.charCodeAt(index - 2);
      if (high >= 55296 && high <= 56319) {
        return (high - 55296) * 1024 + (low - 56320) + 65536;
      }
    }
    return low;
  }
  __name(codePointBefore, "codePointBefore");
  function regionalIndicatorsBefore(text, index) {
    let count = 0;
    let cursor = index;
    while (cursor >= 2) {
      const pairStart = text.charCodeAt(cursor - 2);
      const pairEnd = text.charCodeAt(cursor - 1);
      if (pairStart < 55296 || pairStart > 56319 || pairEnd < 56320 || pairEnd > 57343) break;
      const cp = (pairStart - 55296) * 1024 + (pairEnd - 56320) + 65536;
      if (!isRegionalIndicator(cp)) break;
      count += 1;
      cursor -= 2;
    }
    return count;
  }
  __name(regionalIndicatorsBefore, "regionalIndicatorsBefore");
  function safeRevealIndex(text, index) {
    const limit = text.length;
    let cursor = Math.max(0, Math.min(index, limit));
    while (cursor > 0 && cursor < limit) {
      const previousCode = text.charCodeAt(cursor - 1);
      if (previousCode >= 55296 && previousCode <= 56319) {
        cursor += 1;
        continue;
      }
      if (previousCode === ZWJ) {
        cursor += codePointSize(text.codePointAt(cursor));
        continue;
      }
      const nextCodePoint = text.codePointAt(cursor);
      if (isExtendingCodePoint(nextCodePoint)) {
        cursor += codePointSize(nextCodePoint);
        continue;
      }
      const previousCodePoint = codePointBefore(text, cursor);
      if (isRegionalIndicator(previousCodePoint) && isRegionalIndicator(nextCodePoint) && regionalIndicatorsBefore(text, cursor) % 2 === 1) {
        cursor += codePointSize(nextCodePoint);
        continue;
      }
      break;
    }
    return cursor;
  }
  __name(safeRevealIndex, "safeRevealIndex");
  function resolveOptions(options) {
    if (!options) return DEFAULT_OPTIONS;
    return {
      catchupMs: options.catchupMs ?? DEFAULT_OPTIONS.catchupMs,
      velocityTauMs: options.velocityTauMs ?? DEFAULT_OPTIONS.velocityTauMs,
      minCps: options.minCps ?? DEFAULT_OPTIONS.minCps,
      maxCps: options.maxCps ?? DEFAULT_OPTIONS.maxCps,
      burstBacklog: options.burstBacklog ?? DEFAULT_OPTIONS.burstBacklog,
      burstCps: options.burstCps ?? DEFAULT_OPTIONS.burstCps,
      snapBacklog: options.snapBacklog ?? DEFAULT_OPTIONS.snapBacklog,
      maxFrameMs: options.maxFrameMs ?? DEFAULT_OPTIONS.maxFrameMs,
      reducedMotion: options.reducedMotion ?? DEFAULT_OPTIONS.reducedMotion
    };
  }
  __name(resolveOptions, "resolveOptions");
  function createRevealModel(text = "") {
    const target = String(text ?? "");
    return { target, shown: target.length, velocity: 0, carry: 0, lastTickAt: 0 };
  }
  __name(createRevealModel, "createRevealModel");
  function revealPush(model, text) {
    const target = String(text ?? "");
    if (target === model.target) return;
    if (!target.startsWith(model.target)) {
      model.target = target;
      model.shown = target.length;
      model.velocity = 0;
      model.carry = 0;
      return;
    }
    model.target = target;
  }
  __name(revealPush, "revealPush");
  function revealBacklog(model) {
    return Math.max(0, model.target.length - model.shown);
  }
  __name(revealBacklog, "revealBacklog");
  function revealText(model) {
    return model.target.slice(0, model.shown);
  }
  __name(revealText, "revealText");
  function revealAdvance(model, now, options) {
    const resolved = resolveOptions(options);
    const backlog = revealBacklog(model);
    if (backlog === 0) {
      model.velocity = 0;
      model.carry = 0;
      model.lastTickAt = now;
      return 0;
    }
    const frameMs = model.lastTickAt === 0 ? FIRST_FRAME_MS : now - model.lastTickAt;
    model.lastTickAt = now;
    if (resolved.reducedMotion || backlog >= resolved.snapBacklog) {
      const reveal = model.target.length - model.shown;
      model.shown = model.target.length;
      model.velocity = 0;
      model.carry = 0;
      return reveal;
    }
    const dt = Math.max(0, Math.min(frameMs, resolved.maxFrameMs));
    if (dt <= 0) return 0;
    const backlogPerSecond = backlog / resolved.catchupMs * 1e3;
    const ceiling = backlog >= resolved.burstBacklog ? resolved.burstCps : resolved.maxCps;
    const targetVelocity = Math.max(resolved.minCps, Math.min(ceiling, backlogPerSecond));
    model.velocity += (targetVelocity - model.velocity) * (1 - Math.exp(-dt / resolved.velocityTauMs));
    model.carry += model.velocity * dt / 1e3;
    const whole = Math.floor(model.carry);
    if (whole <= 0) {
      if (backlog >= 2) {
        model.carry = 0;
        const next2 = safeRevealIndex(model.target, model.shown + 1);
        const advanced2 = next2 - model.shown;
        model.shown = next2;
        return advanced2;
      }
      return 0;
    }
    model.carry -= whole;
    const next = safeRevealIndex(model.target, Math.min(model.target.length, model.shown + whole));
    const advanced = next - model.shown;
    model.shown = next;
    return advanced;
  }
  __name(revealAdvance, "revealAdvance");
  var revealEntries = /* @__PURE__ */ new Map();
  var frameRequest = null;
  var lastFrameNow = 0;
  var MAX_REVEAL_ENTRIES = 256;
  function prefersReducedMotion() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches === true;
  }
  __name(prefersReducedMotion, "prefersReducedMotion");
  function pageHidden() {
    return typeof document !== "undefined" && document.hidden === true;
  }
  __name(pageHidden, "pageHidden");
  function entryFor(scope) {
    const existing = revealEntries.get(scope);
    if (existing) return existing;
    if (revealEntries.size >= MAX_REVEAL_ENTRIES) {
      for (const [key, entry] of revealEntries) {
        if (entry.subscribers.size > 0) continue;
        revealEntries.delete(key);
        if (revealEntries.size < MAX_REVEAL_ENTRIES) break;
      }
    }
    const created = { model: createRevealModel(""), subscribers: /* @__PURE__ */ new Set() };
    revealEntries.set(scope, created);
    return created;
  }
  __name(entryFor, "entryFor");
  function settle(entry) {
    entry.model.shown = entry.model.target.length;
    entry.model.velocity = 0;
    entry.model.carry = 0;
  }
  __name(settle, "settle");
  function hasWatchedBacklog(entry) {
    return entry.subscribers.size > 0 && revealBacklog(entry.model) > 0;
  }
  __name(hasWatchedBacklog, "hasWatchedBacklog");
  function scheduleRevealFrame() {
    if (frameRequest !== null) return;
    if (typeof requestAnimationFrame !== "function") return;
    frameRequest = requestAnimationFrame((now) => {
      frameRequest = null;
      tickStreamReveal(now);
    });
  }
  __name(scheduleRevealFrame, "scheduleRevealFrame");
  function tickStreamReveal(now = Date.now()) {
    const frameNow = now <= lastFrameNow ? lastFrameNow + FIRST_FRAME_MS : now;
    lastFrameNow = frameNow;
    for (const entry of revealEntries.values()) {
      if (!hasWatchedBacklog(entry)) continue;
      const advanced = revealAdvance(entry.model, frameNow, {
        reducedMotion: prefersReducedMotion()
      });
      if (advanced === 0) continue;
      for (const listener of [...entry.subscribers]) listener();
    }
    if (typeof requestAnimationFrame === "function") {
      for (const entry of revealEntries.values()) {
        if (hasWatchedBacklog(entry)) {
          scheduleRevealFrame();
          return;
        }
      }
    }
  }
  __name(tickStreamReveal, "tickStreamReveal");
  function pushStreamText(scope, text) {
    if (!scope) return;
    const entry = entryFor(scope);
    const previous = entry.model.target;
    revealPush(entry.model, text);
    const replaced = !entry.model.target.startsWith(previous);
    if (replaced || entry.subscribers.size === 0 || prefersReducedMotion() || pageHidden()) {
      settle(entry);
      return;
    }
    if (revealBacklog(entry.model) >= DEFAULT_OPTIONS.snapBacklog) {
      settle(entry);
      return;
    }
    scheduleRevealFrame();
  }
  __name(pushStreamText, "pushStreamText");
  function seedStreamText(scope, text) {
    if (!scope) return;
    const raw = String(text ?? "");
    const entry = entryFor(scope);
    if (raw === entry.model.target) return;
    if (!raw.startsWith(entry.model.target)) {
      entry.model = createRevealModel(raw);
      return;
    }
    entry.model.target = raw;
    if (entry.subscribers.size === 0) {
      settle(entry);
    } else if (hasWatchedBacklog(entry)) {
      scheduleRevealFrame();
    }
  }
  __name(seedStreamText, "seedStreamText");
  function readStreamText(scope) {
    const entry = revealEntries.get(scope);
    if (!entry) return "";
    return revealText(entry.model);
  }
  __name(readStreamText, "readStreamText");
  function streamBacklog(scope) {
    const entry = revealEntries.get(scope);
    return entry ? revealBacklog(entry.model) : 0;
  }
  __name(streamBacklog, "streamBacklog");
  function subscribeStream(scope, listener) {
    if (!scope) return () => void 0;
    const entry = entryFor(scope);
    entry.subscribers.add(listener);
    if (hasWatchedBacklog(entry)) scheduleRevealFrame();
    return () => {
      entry.subscribers.delete(listener);
      if (entry.subscribers.size === 0) {
        settle(entry);
      }
    };
  }
  __name(subscribeStream, "subscribeStream");
  function resetStreamReveal() {
    revealEntries.clear();
    lastFrameNow = 0;
    if (frameRequest !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frameRequest);
    }
    frameRequest = null;
  }
  __name(resetStreamReveal, "resetStreamReveal");
  var streamReveal = {
    create: createRevealModel,
    push: revealPush,
    advance: revealAdvance,
    text: revealText,
    backlog: revealBacklog,
    safeIndex: safeRevealIndex,
    tick: tickStreamReveal,
    pushText: pushStreamText,
    seed: seedStreamText,
    read: readStreamText,
    streamBacklog,
    subscribe: subscribeStream,
    reset: resetStreamReveal
  };

  // packages/dsh-plugin-agent-mesh/ui/src/host.ts
  var appCtx = null;
  var injectedSessionsSvc = null;
  var injectedWorkspacesSvc = null;
  var injectedUiWorkspaceSvc = null;
  var injectedLayoutSvc = null;
  function setAppCtx(ctx) {
    appCtx = ctx;
  }
  __name(setAppCtx, "setAppCtx");
  function setInjectedSessionsSvc(value) {
    injectedSessionsSvc = value;
  }
  __name(setInjectedSessionsSvc, "setInjectedSessionsSvc");
  function setInjectedWorkspacesSvc(value) {
    injectedWorkspacesSvc = value;
  }
  __name(setInjectedWorkspacesSvc, "setInjectedWorkspacesSvc");
  function setInjectedUiWorkspaceSvc(value) {
    injectedUiWorkspaceSvc = value;
  }
  __name(setInjectedUiWorkspaceSvc, "setInjectedUiWorkspaceSvc");
  function setInjectedLayoutSvc(value) {
    injectedLayoutSvc = value;
  }
  __name(setInjectedLayoutSvc, "setInjectedLayoutSvc");
  function getSessionsService(ctx) {
    return ctx?.get?.("sessions") || ctx?.sessions || injectedSessionsSvc || appCtx?.get?.("sessions") || appCtx?.sessions || null;
  }
  __name(getSessionsService, "getSessionsService");
  function getWorkspacesService(ctx) {
    return ctx?.get?.("workspaces") || ctx?.workspaces || injectedWorkspacesSvc || appCtx?.get?.("workspaces") || appCtx?.workspaces || null;
  }
  __name(getWorkspacesService, "getWorkspacesService");
  function getUiWorkspaceService(ctx) {
    return ctx?.get?.("uiWorkspace") || ctx?.uiWorkspace || injectedUiWorkspaceSvc || appCtx?.get?.("uiWorkspace") || appCtx?.uiWorkspace || null;
  }
  __name(getUiWorkspaceService, "getUiWorkspaceService");
  function getLayoutService(ctx) {
    return ctx?.get?.("layout") || ctx?.layout || injectedLayoutSvc || appCtx?.get?.("layout") || appCtx?.layout || null;
  }
  __name(getLayoutService, "getLayoutService");

  // packages/dsh-plugin-agent-mesh/ui/src/marks.ts
  var DEEPSEEK_MARK = "M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z";
  var ANTIGRAVITY_MARK = "M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z";
  var QODER_WEDGE = "M23.376 14.458v-4.056c0-2.304-1.003-4.154-2.748-5.075L11.612.574l-.046.086-.045.086c1.68.886 2.644 2.673 2.644 4.902v4.056a7.928 7.928 0 01-.014.454l-.005.061c-.005.081-.01.164-.018.245a4.897 4.897 0 01-.011.1l-.01.076c-.008.068-.015.135-.025.203l-.018.113-.01.058a9.99 9.99 0 01-.098.513l-.007.03a7.209 7.209 0 01-.074.294l-.024.086c-.027.099-.056.197-.087.296l-.027.085a9.592 9.592 0 01-.111.323l-.033.085-.018.046c-.032.082-.064.166-.098.248-.019.048-.04.096-.061.145l-.007.017a6 6 0 01-.084.187c-.024.056-.05.11-.077.165-.03.061-.058.122-.089.182a9.423 9.423 0 01-.176.332c-.03.056-.062.111-.094.167-.031.053-.062.108-.095.16-.033.055-.066.11-.101.164-.033.053-.065.104-.1.155-.034.055-.07.107-.111.169l-.099.144a15.193 15.193 0 01-.34.457c-.04.05-.08.102-.121.151l-.107.128-.007.008a6.987 6.987 0 01-.262.298l-.149.16-.116.12a9.562 9.562 0 01-.204.198l-.03.03-.072.069a9.05 9.05 0 01-.263.235l-.025.022-.029.026-.042.035a11.7 11.7 0 01-.22.18l-.07.055-.018.013a8.904 8.904 0 01-.194.146c-.029.02-.057.042-.086.063a7.7 7.7 0 01-.22.152l-.057.04a8.865 8.865 0 01-.293.185l-.062.037a10.424 10.424 0 01-.307.173l-.037.02-.196.103-.108.052-.012.006a6.196 6.196 0 01-.315.143c-.065.028-.13.054-.196.08l-.035.014-.086.034c-.07.026-.143.05-.215.075l-.039.014-.064.023a8.056 8.056 0 01-.323.097l-.63.173a7.285 7.285 0 01-.33.08l-.07.015c-.053.012-.104.023-.157.032l-.065.011-.085.015a2.332 2.332 0 01-.194.027l-.085.01a4.715 4.715 0 01-.16.018l-.034.003a4.861 4.861 0 01-.246.016h-.033a2.714 2.714 0 01-.155.005h-.106a3.384 3.384 0 01-.225-.007H4.86l-.15-.012-.066-.006a5.586 5.586 0 01-.187-.02l-.04-.005a5.14 5.14 0 01-.219-.035l-.054-.01a6.943 6.943 0 01-.347-.082l-.03-.008-.038-.01a5.034 5.034 0 01-.269-.086l-.063-.023a4.216 4.216 0 01-.188-.073l-.071-.031-.016-.007a4.959 4.959 0 01-.16-.074l-.026-.013a.164.164 0 00-.014-.007l-.671-.351.486.486h.016l8.995 4.742.093.048.03.014.02.01c.056.026.111.052.169.076l.016.008.073.032.195.076.022.008a.718.718 0 01.03.012l.014.004a4.693 4.693 0 00.323.1l.027.007c.073.02.147.038.22.055l.018.004.027.006.066.013.088.016c.075.014.15.026.226.038l.042.004c.064.009.128.016.193.022l.126.012.06.003.05.002.098.005c.046.002.094.002.14.003h.12c.05 0 .1-.002.161-.005h.033l.07-.004a6.17 6.17 0 00.184-.014l.033-.003a.753.753 0 00.058-.005l.108-.012.081-.01.08-.01.129-.021.082-.014.071-.012c.054-.01.107-.021.16-.033l.066-.013.059-.013c.096-.022.192-.046.287-.073l.63-.172a7.354 7.354 0 00.397-.122l.04-.015c.075-.025.149-.051.222-.078.032-.011.062-.024.093-.037l.03-.012c.067-.027.135-.054.2-.082l.128-.056.195-.09.021-.01.102-.05c.068-.034.135-.069.202-.105l.037-.02.073-.038c.08-.044.16-.092.24-.139l.026-.015a8.086 8.086 0 00.322-.2l.065-.045 1.98.902a1.748 1.748 0 002.472-1.59v-7.33l.004.004z";
  var QODER_RING = "M11.617.576a3.904 3.904 0 00-.093-.047c-.016-.009-.033-.016-.05-.024a5.854 5.854 0 00-.166-.077l-.09-.04a4.094 4.094 0 00-.194-.074c-.017-.006-.035-.015-.053-.02l-.013-.005a5.18 5.18 0 00-.277-.088l-.07-.019a4.034 4.034 0 00-.219-.053c-.015-.003-.03-.008-.044-.012L10.253.1l-.057-.011a5.177 5.177 0 00-.225-.036L9.928.047a5.972 5.972 0 00-.191-.022L9.669.02a1.33 1.33 0 00-.058-.005L9.515.009a4.058 4.058 0 00-.111-.005C9.354 0 9.304 0 9.254 0h-.109c-.052 0-.106.004-.16.004L8.884.01A5.32 5.32 0 008.7.022l-.083.006h-.008c-.05.005-.1.013-.15.019l-.12.014c-.056.008-.112.018-.169.028-.037.006-.074.011-.11.018a7.054 7.054 0 00-.572.133l-.63.172c-.111.031-.22.064-.33.1-.037.011-.072.025-.108.037a12.91 12.91 0 00-.345.126c-.067.027-.133.054-.2.083l-.128.055a11.916 11.916 0 00-.318.15 7.376 7.376 0 00-.311.163c-.082.045-.16.092-.24.14a9.424 9.424 0 00-.35.218l-.016.01-.06.04a9.242 9.242 0 00-.51.37 12.54 12.54 0 00-.315.254l-.043.034-.01.007-.045.041c-.09.078-.18.158-.268.24l-.106.101c-.07.067-.139.135-.207.204l-.056.054-.063.067-.153.164-.12.133-.148.17c-.024.03-.049.057-.073.086l-.043.053a5.96 5.96 0 00-.123.155l-.118.151c-.04.053-.08.106-.118.16l-.075.101-.038.056-.107.155-.11.164a9.91 9.91 0 00-.168.265c-.012.02-.023.043-.037.063a12.43 12.43 0 00-.192.335l-.09.168c-.019.034-.04.07-.057.105-.011.022-.02.043-.032.065l-.092.188-.08.167a19.15 19.15 0 00-.083.192c-.017.038-.035.076-.05.115-.008.016-.014.034-.021.051-.035.083-.067.167-.1.253l-.051.134c-.04.11-.077.22-.113.33l-.02.057c0 .002 0 .005-.002.007l-.008.026c-.032.1-.06.2-.09.301l-.023.089c-.027.1-.052.2-.075.301l-.007.03a7.63 7.63 0 00-.057.267l-.008.048c-.015.074-.026.148-.038.223L.082 8.4c-.011.078-.02.156-.029.234-.006.051-.013.103-.017.154a6.57 6.57 0 00-.02.26c-.003.044-.007.086-.009.13-.004.128-.007.257-.007.386v4.056c0 1.478.42 2.741 1.138 3.692A4.75 4.75 0 002.73 18.67l9.015 4.753c-1.656-.874-2.728-2.685-2.73-5.051v-4.056c0-.13.004-.26.01-.39.002-.043.006-.085.01-.128.005-.088.01-.174.019-.261l.017-.155c.01-.077.018-.155.029-.234l.026-.164c.013-.074.025-.15.039-.223.02-.105.04-.21.064-.313l.008-.031c.023-.1.048-.201.075-.301l.023-.088c.028-.1.058-.202.09-.302l.008-.025.021-.063c.036-.11.073-.22.113-.33l.052-.134c.031-.085.065-.169.1-.253.022-.056.047-.111.07-.166a13.856 13.856 0 01.164-.358c.03-.063.06-.126.092-.188l.088-.172a9.22 9.22 0 01.187-.338l.096-.164c.034-.057.069-.112.104-.168l.1-.159a10.49 10.49 0 01.567-.786l.123-.155.116-.139c.05-.057.098-.115.148-.171a14.092 14.092 0 01.272-.297 9.706 9.706 0 01.432-.425c.088-.083.177-.163.268-.241l.054-.048a10.08 10.08 0 01.553-.435l.092-.068c.075-.053.15-.105.226-.156.019-.013.038-.028.06-.04a9.18 9.18 0 01.362-.227c.08-.047.16-.094.241-.139l.11-.058a7.643 7.643 0 01.521-.256l.126-.056a7.509 7.509 0 01.546-.208l.107-.037c.11-.036.22-.069.33-.1l.63-.172c.095-.026.191-.05.287-.072l.097-.02c.062-.014.125-.029.187-.04l.114-.018c.055-.01.11-.02.166-.028.04-.006.08-.01.12-.014.053-.007.105-.014.157-.019l.083-.006c.061-.005.123-.01.184-.013.034-.003.067-.003.101-.004l.16-.006h.11a3.187 3.187 0 01.261.008l.153.01.067.007c.064.006.128.013.192.022l.043.005a5.232 5.232 0 01.281.047l.141.03c.073.016.146.035.218.053l.07.019c.094.026.187.055.278.087l.067.025a4.326 4.326 0 01.449.19l.143.072L11.617.576z";
  var blob = /* @__PURE__ */ __name((d, fill, blur) => `<g filter="url(#b${blur})"><path d="${d}" fill="${fill}"/></g>`, "blob");
  var ANTIGRAVITY_COLOURS = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs>' + [1.117, 5.4, 4.591, 4.363, 3.954, 3.531, 3.159, 2.669, 3.303].map(
      (blur) => `<filter id="b${blur}" x="-100%" y="-100%" width="300%" height="300%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${blur}"/></filter>`
    ).join("") + `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="1" width="24" height="23"><path d="${ANTIGRAVITY_MARK}" fill="#fff"/></mask></defs><g mask="url(#m)">` + blob(
      "M-1.018-3.992c-.408 3.591 2.686 6.89 6.91 7.37 4.225.48 7.98-2.043 8.387-5.633.408-3.59-2.686-6.89-6.91-7.37-4.225-.479-7.98 2.043-8.387 5.633z",
      "#FFE432",
      1.117
    ) + blob(
      "M15.269 7.747c1.058 4.557 5.691 7.374 10.348 6.293 4.657-1.082 7.575-5.653 6.516-10.21-1.058-4.556-5.691-7.374-10.348-6.292-4.657 1.082-7.575 5.653-6.516 10.21z",
      "#FC413D",
      5.4
    ) + blob(
      "M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z",
      "#00B95C",
      4.591
    ) + blob(
      "M-7.608 14.703c3.352 3.424 9.126 3.208 12.896-.483 3.77-3.69 4.108-9.459.756-12.883C2.69-2.087-3.083-1.871-6.853 1.82c-3.77 3.69-4.108 9.458-.755 12.883z",
      "#00B95C",
      4.591
    ) + blob(
      "M9.932 27.617c1.04 4.482 5.384 7.303 9.7 6.3 4.316-1.002 6.971-5.448 5.93-9.93-1.04-4.483-5.384-7.304-9.7-6.301-4.316 1.002-6.971 5.448-5.93 9.93z",
      "#3186FF",
      4.363
    ) + blob(
      "M2.572-8.185C.392-3.329 2.778 2.472 7.9 4.771c5.122 2.3 11.042.227 13.222-4.63 2.18-4.855-.205-10.656-5.327-12.955-5.122-2.3-11.042-.227-13.222 4.63z",
      "#FBBC04",
      3.954
    ) + blob(
      "M-3.267 38.686c-5.277-2.072 3.742-19.117 5.984-24.83 2.243-5.712 8.34-8.664 13.616-6.592 5.278 2.071 11.533 13.482 9.29 19.195-2.242 5.713-23.613 14.298-28.89 12.227z",
      "#3186FF",
      3.531
    ) + blob(
      "M28.71 17.471c-1.413 1.649-5.1.808-8.236-1.878-3.135-2.687-4.531-6.201-3.118-7.85 1.412-1.649 5.1-.808 8.235 1.878s4.532 6.2 3.119 7.85z",
      "#749BFF",
      3.159
    ) + blob(
      "M18.163 9.077c5.81 3.93 12.502 4.19 14.946.577 2.443-3.612-.287-9.727-6.098-13.658-5.81-3.931-12.502-4.19-14.946-.577-2.443 3.612.287 9.727 6.098 13.658z",
      "#FC413D",
      2.669
    ) + blob(
      "M-.915 2.684c-1.44 3.473-.97 6.967 1.05 7.804 2.02.837 4.824-1.3 6.264-4.772 1.44-3.473.97-6.967-1.05-7.804-2.02-.837-4.824 1.3-6.264 4.772z",
      "#FFEE48",
      3.303
    ) + "</g></svg>"
  );
  var MARKS = {
    dsh: { d: DEEPSEEK_MARK, fill: "#4D6BFE" },
    qoder: {
      paths: [
        { d: QODER_WEDGE, fill: "#2ADB5C" },
        { d: QODER_RING, fill: "currentColor" }
      ]
    },
    antigravity: { image: ANTIGRAVITY_COLOURS }
  };
  function AgentLogo(props) {
    const id = props.adapterId === "dsh-native" ? "dsh" : props.adapterId;
    const size = props.size || 16;
    const mark = MARKS[id];
    if (!mark) {
      return h(
        "span",
        { className: "am-logo-fallback", style: { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.6)) } },
        String(id || "?").slice(0, 1).toUpperCase()
      );
    }
    return h(
      "svg",
      { className: "am-logo", width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true, focusable: "false" },
      mark.image ? h("image", { href: mark.image, width: 24, height: 24 }) : mark.paths ? mark.paths.map((part, index) => h("path", { key: index, d: part.d, fill: part.fill })) : h("path", { d: mark.d, fill: mark.fill })
    );
  }
  __name(AgentLogo, "AgentLogo");
  var rgb = /* @__PURE__ */ __name((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), "rgb");
  var mix = /* @__PURE__ */ __name((a, b, t) => {
    const to = rgb(b);
    return "#" + rgb(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }, "mix");
  var band = /* @__PURE__ */ __name((t, steps = 4) => Math.round(Math.max(0, Math.min(1, t)) * (steps - 1)) / (steps - 1), "band");
  var grad = /* @__PURE__ */ __name((stops, t) => {
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        return mix(
          stops[i - 1][1],
          stops[i][1],
          (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0])
        );
      }
    }
    return stops[stops.length - 1][1];
  }, "grad");
  var rect = /* @__PURE__ */ __name((x0, y0, x1, y1) => (x, y) => x > x0 && x < x1 + 1 && y > y0 && y < y1 + 1, "rect");
  var any = /* @__PURE__ */ __name((...masks) => (x, y) => masks.some((m) => m(x, y)), "any");
  function paint(n, draw) {
    const grid = Array.from({ length: n }, () => Array(n).fill(null));
    const set = /* @__PURE__ */ __name((x, y, colour) => {
      if (x >= 0 && y >= 0 && x < n && y < n) grid[y][x] = colour;
    }, "set");
    draw({
      shape(mask, fill, line) {
        const inside = /* @__PURE__ */ __name((x, y) => x >= 0 && y >= 0 && x < n && y < n && mask(x + 0.5, y + 0.5), "inside");
        for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
            if (!inside(x, y)) continue;
            const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
            set(x, y, edge && line ? line : typeof fill === "function" ? fill(x, y) : fill);
          }
        }
      },
      px(colour, points) {
        for (const [x, y] of points) set(x, y, colour);
      },
      block(colour, x, y, w, h2) {
        for (let j = 0; j < h2; j++) for (let i = 0; i < w; i++) set(x + i, y + j, colour);
      }
    });
    return grid;
  }
  __name(paint, "paint");
  function fromMask(rows, colour) {
    const n = rows[0].length;
    const top = Math.floor((n - rows.length) / 2);
    return Array.from(
      { length: n },
      (_, y) => [...rows[y - top] ?? ".".repeat(n)].map((ch, x) => ch === "#" ? colour(x, y) : null)
    );
  }
  __name(fromMask, "fromMask");
  var SPRITES = {
    // Clawd (Claude)
    claude: /* @__PURE__ */ __name(() => paint(20, (s) => {
      s.shape(
        (x, y) => any(rect(3, 5, 16, 13), rect(1, 9, 2, 10), rect(17, 9, 18, 10))(x, y) && !(y < 6 && (x < 4 || x > 16)),
        (_x, y) => y >= 13 ? "#c96a4b" : y < 6 ? "#e58d6f" : "#d97757"
      );
      s.shape(
        any(rect(4, 14, 5, 15), rect(7, 14, 8, 15), rect(11, 14, 12, 15), rect(14, 14, 15, 15)),
        "#c96a4b"
      );
      s.block("#3b2a24", 6, 8, 2, 2);
      s.block("#3b2a24", 12, 8, 2, 2);
      s.px("#fff4ee", [
        [6, 8],
        [12, 8]
      ]);
      s.block("#f0a08c", 4, 11, 2, 1);
      s.block("#f0a08c", 14, 11, 2, 1);
    }), "claude"),
    // Codex cloud
    codex: /* @__PURE__ */ __name(() => paint(20, (s) => {
      const cloud = /* @__PURE__ */ __name((x, y) => Math.hypot(x - 10, y - 10) <= 8 + 1.6 * Math.abs(Math.cos(4 * Math.atan2(y - 10, x - 10))) ** 0.45, "cloud");
      s.shape(cloud, (x, y) => mix("#a8c6ff", "#8466f6", band((x + y - 4) / 30, 5)), "#6a56e2");
      s.px("#ffffff", [
        [5, 7],
        [6, 7],
        [6, 8],
        [7, 8],
        [7, 9],
        [8, 9],
        [7, 10],
        [8, 10],
        [6, 11],
        [7, 11],
        [5, 12],
        [6, 12]
      ]);
      s.block("#ffffff", 10, 12, 5, 1);
    }), "codex"),
    // Antigravity arch
    antigravity: /* @__PURE__ */ __name(() => fromMask(
      [
        "................................",
        "..............####..............",
        "............########............",
        "...........##########...........",
        "...........##########...........",
        "..........############..........",
        "..........############..........",
        ".........##############.........",
        ".........##############.........",
        ".........##############.........",
        ".........##############.........",
        "........################........",
        "........################........",
        "........################........",
        ".......##################.......",
        ".......##################.......",
        ".......########..########.......",
        "......#######......#######......",
        "......######........######......",
        "......#####..........#####......",
        ".....#####............#####.....",
        ".....#####............#####.....",
        ".....####..............####.....",
        "....####................####....",
        "...#####................#####...",
        "...####..................####...",
        "..####....................####..",
        ".####......................####.",
        "..##........................##..",
        "................................"
      ],
      (x, y) => {
        const left = [
          [2, "#ff5a3a"],
          [7, "#fbbc04"],
          [12.5, "#34a853"],
          [18, "#1a9be0"],
          [23, "#3b82f6"]
        ];
        const right = [
          [2, "#ff5a3a"],
          [7, "#ef4444"],
          [12.5, "#c84aa6"],
          [18, "#8b5cf6"],
          [23, "#3b82f6"]
        ];
        const t = Math.min(1, Math.max(0, (x + 0.5 - 11) / 10));
        return mix(grad(left, y + 0.5), grad(right, y + 0.5), t * t * (3 - 2 * t));
      }
    ), "antigravity"),
    // DeepSeek whale
    dsh: /* @__PURE__ */ __name(() => fromMask(
      [
        "................................",
        ".............####....##.........",
        "......##########.....###......#.",
        ".....############....####..####.",
        "....##############...##########.",
        "...################...########..",
        "..##################...######...",
        "..###################..#####....",
        "..##...###############.###......",
        "..##......#######..#######......",
        "..##.......#######..######......",
        "..##.........#####...#####......",
        "..##.........######..####.......",
        "..###.........###########.......",
        "..###..........##########.......",
        "...###..........########........",
        "...####.........#######.........",
        "....###....###...######.........",
        ".....####...###...#####.........",
        "......###########..######.......",
        ".......############.............",
        ".........########...............",
        "................................"
      ],
      () => "#4d6bfe"
    ), "dsh"),
    // MiniMax M
    minimax: /* @__PURE__ */ __name(() => fromMask(
      [
        "....................",
        "....................",
        ".....###....###.....",
        "....#####..#####....",
        "....##.##..##.##....",
        "....##.##..##.##....",
        "..####.##..##.####..",
        ".#####.##..##.#####.",
        ".##.##.##..##.##.##.",
        ".##.##.##..##.##.##.",
        ".##.##.##..##.##.##.",
        ".##.##.##..##.##.##.",
        ".##.##.##..##.##.##.",
        ".###...##..##...###.",
        "..##...######...##..",
        ".......######.......",
        "........####........",
        "....................",
        "....................",
        "...................."
      ],
      (x, y) => {
        const base = mix("#eb2c6b", "#fb5a45", band((x - 1) / 17, 6));
        return y <= 3 ? mix(base, "#ff9bb3", 0.22) : base;
      }
    ), "minimax"),
    // Qoder duck
    qoder: /* @__PURE__ */ __name(() => paint(20, (s) => {
      const duck = /* @__PURE__ */ __name((x, y) => Math.hypot(x - 12.5, y - 7.5) <= 4 || Math.hypot((x - 9) / 7.5, (y - 13.5) / 4.5) <= 1 || x >= 1.5 && x <= 3.6 && y >= 10 && y <= 12.6, "duck");
      s.shape(duck, (_x, y) => y < 6 ? "#ffe566" : y > 15 ? "#f7b500" : "#ffd034", "#c98a00");
      s.shape((x, y) => Math.hypot((x - 8) / 3.6, (y - 13.6) / 2.1) <= 1, "#f2a900");
      s.block("#ff8a1f", 16, 7, 3, 2);
      s.block("#2b2118", 13, 6, 2, 2);
      s.px("#ffffff", [[13, 6]]);
    }), "qoder")
  };
  var mascotUrls = /* @__PURE__ */ new Map();
  function pixelMascotUrl(adapterId) {
    const sprite = SPRITES[adapterId];
    if (!sprite || typeof document === "undefined") return null;
    const cached = mascotUrls.get(adapterId);
    if (cached) return cached;
    const grid = sprite();
    const n = grid.length;
    const k = Math.ceil(320 / n);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = n * k;
    const context = canvas.getContext("2d");
    if (!context) return null;
    grid.forEach(
      (row, y) => row.forEach((colour, x) => {
        if (!colour) return;
        context.fillStyle = colour;
        context.fillRect(x * k, y * k, k, k);
      })
    );
    const url = canvas.toDataURL("image/png");
    mascotUrls.set(adapterId, url);
    return url;
  }
  __name(pixelMascotUrl, "pixelMascotUrl");
  function AgentFace(props) {
    const url = pixelMascotUrl(props.adapterId);
    const size = props.size || 20;
    if (!url) return h(AgentLogo, { adapterId: props.adapterId, size });
    return h("span", {
      className: `am-mascot${props.className ? ` ${props.className}` : ""}`,
      title: props.title || displayAdapterName(props.adapterId),
      style: { width: size, height: size, backgroundImage: `url(${url})` }
    });
  }
  __name(AgentFace, "AgentFace");
  function AgentMeshNavIcon(props) {
    const size = props && props.size || 16;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("circle", { cx: 8, cy: 3.2, r: 1.6 }),
      h("circle", { cx: 3.5, cy: 12.2, r: 1.6 }),
      h("circle", { cx: 12.5, cy: 12.2, r: 1.6 }),
      h("path", { d: "M7 4.7L4.4 10.6M9 4.7l2.6 5.9M5.2 12.2h5.6" })
    );
  }
  __name(AgentMeshNavIcon, "AgentMeshNavIcon");
  function displayAdapterName(id, title) {
    if (id === "qoder") return "Qoder CLI";
    if (id === "antigravity") return "Antigravity";
    if (id === "dsh") return "DeepSeek Harness";
    if (id === "codex") return "Codex";
    if (id === "claude") return "Claude Code";
    return title || id;
  }
  __name(displayAdapterName, "displayAdapterName");
  function FolderIcon(props) {
    const size = props && props.size || 14;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("path", { d: "M2.2 4.4c0-.66.54-1.2 1.2-1.2h3l1.3 1.4h4.9c.66 0 1.2.54 1.2 1.2v5.8c0 .66-.54 1.2-1.2 1.2H3.4c-.66 0-1.2-.54-1.2-1.2V4.4Z" })
    );
  }
  __name(FolderIcon, "FolderIcon");
  function BranchIcon(props) {
    const size = props && props.size || 14;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("circle", { cx: 4.5, cy: 3.5, r: 1.5 }),
      h("circle", { cx: 4.5, cy: 12.5, r: 1.5 }),
      h("circle", { cx: 11.5, cy: 5.5, r: 1.5 }),
      h("path", { d: "M4.5 5v6M11.5 7c0 2.2-1.8 3.5-7 3.5" })
    );
  }
  __name(BranchIcon, "BranchIcon");
  function ShieldIcon(props) {
    const size = props && props.size || 14;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("path", { d: "M8 2.2 12.8 4v3.8c0 2.8-1.9 4.9-4.8 6-2.9-1.1-4.8-3.2-4.8-6V4L8 2.2Z" })
    );
  }
  __name(ShieldIcon, "ShieldIcon");

  // packages/dsh-plugin-agent-mesh/ui/src/skill-catalog-state.ts
  var CATALOG_RETRY_MS = 6e4;
  var CONFIDENCE_RANK = {
    confirmed: 0,
    expected: 1,
    "scan-only": 2
  };
  var SCOPE_RANK = { project: 0, global: 1 };
  var catalogByKey = /* @__PURE__ */ new Map();
  var loadingKeys = /* @__PURE__ */ new Set();
  var attemptedAt = /* @__PURE__ */ new Map();
  var notifyCatalogChanged = null;
  function bindSkillCatalogNotifier(fn) {
    notifyCatalogChanged = fn;
  }
  __name(bindSkillCatalogNotifier, "bindSkillCatalogNotifier");
  function normalizeCatalogCwd(cwd) {
    const raw = String(cwd || "").trim();
    if (!raw) return "";
    const slashed = raw.replace(/\//g, "\\");
    const drive = /^[A-Za-z]:\\/.exec(slashed);
    const head = drive ? `${drive[0][0].toUpperCase()}:\\` : "";
    const parts = [];
    for (const part of slashed.slice(head.length).split("\\")) {
      if (!part || part === ".") continue;
      if (part === "..") {
        parts.pop();
        continue;
      }
      parts.push(part);
    }
    const joined = parts.join("\\");
    if (head) return `${head}${joined}`;
    return slashed.startsWith("\\") ? `\\${joined}` : joined;
  }
  __name(normalizeCatalogCwd, "normalizeCatalogCwd");
  function skillCatalogKey(adapterId, cwd) {
    return `${adapterId}@${normalizeCatalogCwd(cwd)}`;
  }
  __name(skillCatalogKey, "skillCatalogKey");
  function readSkillCatalog(adapterId, cwd) {
    const normalizedCwd = normalizeCatalogCwd(cwd);
    if (!adapterId || !normalizedCwd) return null;
    return catalogByKey.get(skillCatalogKey(adapterId, normalizedCwd)) || null;
  }
  __name(readSkillCatalog, "readSkillCatalog");
  function catalogUrl(adapterId, cwd) {
    const params = new URLSearchParams({ adapterId, cwd });
    return `/agent-mesh/api/skills/catalog?${params.toString()}`;
  }
  __name(catalogUrl, "catalogUrl");
  async function ensureSkillCatalog(adapterId, cwd) {
    const normalizedCwd = normalizeCatalogCwd(cwd);
    if (!adapterId || !normalizedCwd) return null;
    const key = skillCatalogKey(adapterId, normalizedCwd);
    const cached = catalogByKey.get(key);
    if (cached && cached.updatedAt !== null) return cached;
    if (loadingKeys.has(key)) return cached ?? null;
    const attempted = attemptedAt.get(key) || 0;
    if (attempted > 0 && Date.now() - attempted < CATALOG_RETRY_MS) return cached ?? null;
    loadingKeys.add(key);
    attemptedAt.set(key, Date.now());
    try {
      const entry = await apiJson(catalogUrl(adapterId, normalizedCwd));
      catalogByKey.set(key, entry);
      notifyCatalogChanged?.();
      return entry;
    } catch (error) {
      console.warn("[agent-mesh] skill catalog unavailable:", error);
      return null;
    } finally {
      loadingKeys.delete(key);
    }
  }
  __name(ensureSkillCatalog, "ensureSkillCatalog");
  async function refreshSkillCatalog(adapterId, cwd) {
    const normalizedCwd = normalizeCatalogCwd(cwd);
    if (!adapterId || !normalizedCwd) return null;
    const key = skillCatalogKey(adapterId, normalizedCwd);
    loadingKeys.add(key);
    try {
      await apiJson("/agent-mesh/api/skills/catalog/refresh", {
        method: "POST",
        body: JSON.stringify({ adapterId, cwd: normalizedCwd })
      });
      const entry = await apiJson(catalogUrl(adapterId, normalizedCwd));
      catalogByKey.set(key, entry);
      attemptedAt.delete(key);
      notifyCatalogChanged?.();
      return entry;
    } catch (error) {
      console.warn("[agent-mesh] skill catalog refresh failed:", error);
      return null;
    } finally {
      loadingKeys.delete(key);
    }
  }
  __name(refreshSkillCatalog, "refreshSkillCatalog");
  function useSkillCatalog(adapterId, cwd) {
    React.useEffect(() => {
      if (!adapterId || !cwd) return;
      void ensureSkillCatalog(adapterId, cwd);
    }, [adapterId, cwd]);
    return readSkillCatalog(adapterId, cwd);
  }
  __name(useSkillCatalog, "useSkillCatalog");
  function stripSkillPrefix(rawName) {
    return String(rawName || "").replace(/^[\s$/]+/, "").trim();
  }
  __name(stripSkillPrefix, "stripSkillPrefix");
  function commandLabel(item) {
    const display = String(item.displayName || "") || stripSkillPrefix(String(item.rawName || ""));
    return display || `/${item.name}`;
  }
  __name(commandLabel, "commandLabel");
  function commandInsertText(item) {
    const text = skillInvokeText(String(item.rawName || "")) || `/${item.name}`;
    return `${text} `;
  }
  __name(commandInsertText, "commandInsertText");
  function skillInvokeText(rawName) {
    const raw = String(rawName || "").trim();
    if (!raw) return "";
    return /^[$/]/.test(raw) ? raw : `/${raw}`;
  }
  __name(skillInvokeText, "skillInvokeText");
  function matchCommandItems(items, query) {
    const needle = String(query || "").toLowerCase();
    if (!needle) return items.slice();
    return items.filter((item) => {
      const names = [item.displayName, item.rawName, item.name].filter(
        (value) => typeof value === "string" && value.length > 0
      );
      return names.some((name) => {
        const lower = name.toLowerCase();
        return lower.startsWith(needle) || stripSkillPrefix(name).toLowerCase().startsWith(needle);
      });
    });
  }
  __name(matchCommandItems, "matchCommandItems");
  function commandRank(item) {
    const confidence = item.confidence ? CONFIDENCE_RANK[item.confidence] ?? 3 : 3;
    const scope = item.originScope ? SCOPE_RANK[item.originScope] ?? 0 : 0;
    return confidence * 10 + scope;
  }
  __name(commandRank, "commandRank");
  function sortCommandItems(items) {
    return items.slice().sort((a, b) => commandRank(a) - commandRank(b) || commandLabel(a).localeCompare(commandLabel(b)));
  }
  __name(sortCommandItems, "sortCommandItems");
  function catalogCommandItem(skill, advertisesCommands) {
    const rawName = String(skill.rawName || "");
    return {
      name: rawName,
      rawName,
      displayName: String(skill.displayName || "") || stripSkillPrefix(rawName),
      description: skill.description || "",
      // A CLI that never advertises commands cannot confirm anything; a server bug must not paint
      // a scan-only find as a confirmed skill.
      confidence: advertisesCommands ? skill.confidence : "scan-only",
      originScope: skill.originScope
    };
  }
  __name(catalogCommandItem, "catalogCommandItem");
  function sessionCommandItem(command) {
    const rawName = String(command.name || "");
    return { ...command, name: rawName, rawName, displayName: stripSkillPrefix(rawName) };
  }
  __name(sessionCommandItem, "sessionCommandItem");
  function skillComposerCommands(entry, sessionCommands) {
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    const advertisesCommands = entry?.advertisesCommands !== false;
    for (const skill of entry && Array.isArray(entry.skills) ? entry.skills : []) {
      const item = catalogCommandItem(skill, advertisesCommands);
      const key = String(item.rawName || "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
    const merged = sortCommandItems(items);
    for (const command of sessionCommands || []) {
      const key = String(command.name || "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(sessionCommandItem(command));
    }
    return merged;
  }
  __name(skillComposerCommands, "skillComposerCommands");
  var SKILL_CONFIDENCE_LABELS = {
    confirmed: "已确认",
    expected: "预计",
    "scan-only": "仅目录"
  };
  var SKILL_SCOPE_LABELS = {
    global: "全局",
    project: "项目"
  };
  var CONFIDENCE_TONES = {
    confirmed: { color: "#15803d", border: "rgba(34,197,94,.45)", background: "rgba(34,197,94,.12)" },
    expected: { color: "#b45309", border: "rgba(245,158,11,.50)", background: "rgba(245,158,11,.12)" },
    "scan-only": { color: "#6b7280", border: "rgba(128,128,128,.34)", background: "transparent" }
  };
  function skillTagStyle(confidence) {
    const tone = CONFIDENCE_TONES[confidence] || CONFIDENCE_TONES["scan-only"];
    return {
      marginLeft: "6px",
      padding: "0 5px",
      borderRadius: "999px",
      border: `0.5px solid ${tone.border}`,
      background: tone.background,
      color: tone.color,
      fontSize: "11px",
      fontWeight: "600",
      lineHeight: "16px",
      flex: "none"
    };
  }
  __name(skillTagStyle, "skillTagStyle");
  var SKILL_SCOPE_STYLE = {
    marginLeft: "4px",
    fontSize: "11px",
    color: "var(--dsw-alias-label-tertiary,#6b7280)",
    flex: "none"
  };
  var RAW_NAME_STYLE = {
    marginLeft: "6px",
    fontSize: "11px",
    fontFamily: "ui-monospace,SFMono-Regular,Consolas,monospace",
    color: "var(--dsw-alias-label-tertiary,#6b7280)",
    flex: "none"
  };
  var STATUS_ROW_STYLE = {
    display: "flex",
    alignItems: "center",
    gap: "8px"
  };
  var REFRESH_STYLE = {
    marginLeft: "auto",
    fontSize: "11px"
  };
  function skillCatalogStatusNode(adapterId, cwd) {
    const entry = readSkillCatalog(adapterId, cwd);
    if (!entry) return null;
    const count = Array.isArray(entry.skills) ? entry.skills.length : 0;
    if (entry.updatedAt === null) {
      return h(
        "div",
        { className: "am-pop-empty", style: STATUS_ROW_STYLE },
        h("span", null, "未采集：尚未缓存该 CLI 的 Skill 清单"),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            style: REFRESH_STYLE,
            onClick: /* @__PURE__ */ __name(() => void refreshSkillCatalog(adapterId, cwd), "onClick")
          },
          "刷新"
        )
      );
    }
    if (entry.advertisesCommands === false) {
      return h(
        "div",
        { className: "am-pop-empty", style: STATUS_ROW_STYLE },
        `该 CLI 不通告命令，仅目录扫描可列（${count} 项）`
      );
    }
    if (count === 0) {
      return h("div", { className: "am-pop-empty", style: STATUS_ROW_STYLE }, "已确认：当前无可用 Skill");
    }
    return null;
  }
  __name(skillCatalogStatusNode, "skillCatalogStatusNode");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-shared.ts
  var SWARM_COORDINATOR = "coordinator";
  function depthLabel(depth) {
    return depth === 0 ? "协调者" : depth === 1 ? "成员" : "子 Agent";
  }
  __name(depthLabel, "depthLabel");
  var AUTONOMY_LABELS = {
    autonomous: "全自动",
    supervised: "受控 · 提案待批",
    manual_step: "手动 · 批准停驻"
  };
  function autonomyLabel(mode) {
    return AUTONOMY_LABELS[mode || "autonomous"] || AUTONOMY_LABELS.autonomous;
  }
  __name(autonomyLabel, "autonomyLabel");

  // packages/dsh-plugin-agent-mesh/ui/src/store.ts
  function memberVersionKey(swarmId, memberName) {
    return `${swarmId}:${memberName}`;
  }
  __name(memberVersionKey, "memberVersionKey");
  function memberVersionTranscriptKey(swarmId, memberName, version) {
    return `${memberVersionKey(swarmId, memberName)}:${version}`;
  }
  __name(memberVersionTranscriptKey, "memberVersionTranscriptKey");
  function findSwarmMember(swarms, swarmId, memberName) {
    const detail = swarms.find((entry) => entry.swarm.id === swarmId);
    return detail?.members.find((member) => member.name === memberName) ?? null;
  }
  __name(findSwarmMember, "findSwarmMember");
  function findSwarmCoordinator(detail) {
    return detail.members.find((member) => member.role === "coordinator") ?? detail.members.find((member) => member.name === SWARM_COORDINATOR) ?? null;
  }
  __name(findSwarmCoordinator, "findSwarmCoordinator");
  var store = {
    adapters: [],
    settings: null,
    sessions: [],
    pendingApprovals: [],
    bindings: {},
    targetBySession: /* @__PURE__ */ new Map(),
    workspaceModeByKey: /* @__PURE__ */ new Map(),
    boundSessionByPair: /* @__PURE__ */ new Map(),
    messagesByPair: /* @__PURE__ */ new Map(),
    selectedModelByPair: /* @__PURE__ */ new Map(),
    selectedEffortByPair: /* @__PURE__ */ new Map(),
    selectedModeByPair: /* @__PURE__ */ new Map(),
    selectedPermissionByPair: /* @__PURE__ */ new Map(),
    busyPairs: /* @__PURE__ */ new Set(),
    diffByPair: /* @__PURE__ */ new Map(),
    probingIds: /* @__PURE__ */ new Set(),
    autoProbedOnce: /* @__PURE__ */ new Set(),
    prewarmedAt: /* @__PURE__ */ new Map(),
    nudgedIds: /* @__PURE__ */ new Set(),
    seenInList: /* @__PURE__ */ new Set(),
    recentlyCreatedDshIds: /* @__PURE__ */ new Map(),
    closingSessionIds: /* @__PURE__ */ new Set(),
    closingSwarmIds: /* @__PURE__ */ new Set(),
    deletingBindingIds: /* @__PURE__ */ new Set(),
    clearingBindingIds: /* @__PURE__ */ new Set(),
    sessionsLoaded: false,
    /**
     * ACP session id -> commands (skills included). Keyed by session, not pair: an
     * `available_commands_update` arrives right after `session/new`, before any DSH conversation
     * is bound, so a pair-keyed store drops the frame and the `/` menu stays empty.
     */
    commandsBySession: /* @__PURE__ */ new Map(),
    usageByPair: /* @__PURE__ */ new Map(),
    tokenTotalsByPair: /* @__PURE__ */ new Map(),
    planByPair: /* @__PURE__ */ new Map(),
    noticesByPair: /* @__PURE__ */ new Map(),
    queueByPair: /* @__PURE__ */ new Map(),
    statsByPair: /* @__PURE__ */ new Map(),
    splitSessionId: null,
    rightPaneMode: "chat",
    rightSwarmId: null,
    rightSwarmTab: "graph",
    rightInspectMember: null,
    memberFocusBySession: /* @__PURE__ */ new Map(),
    swarmDraftBySession: /* @__PURE__ */ new Map(),
    composerDrafts: /* @__PURE__ */ new Map(),
    heroAnchors: /* @__PURE__ */ new Map(),
    sessionFeedBySessionId: /* @__PURE__ */ new Map(),
    hydratedFeedSessions: /* @__PURE__ */ new Set(),
    memberVersionSelection: /* @__PURE__ */ new Map(),
    memberVersionTranscripts: /* @__PURE__ */ new Map(),
    memberVersionLoading: /* @__PURE__ */ new Set(),
    memberVersionErrors: /* @__PURE__ */ new Map(),
    transcriptsLoaded: false,
    transcriptsLoading: null,
    swarms: [],
    inbox: null,
    recovered: [],
    swarmWarnings: /* @__PURE__ */ new Map(),
    activityBySession: /* @__PURE__ */ new Map(),
    listeners: /* @__PURE__ */ new Set(),
    refCount: 0,
    es: null,
    lastError: "",
    sseState: "connecting",
    notifyTimer: null,
    notifyRaf: null,
    notify() {
      for (const fn of this.listeners) {
        try {
          fn();
        } catch (error) {
          this.lastError = describeError(error, "界面更新失败");
          console.error("[agent-mesh] store listener failed:", error);
        }
      }
    },
    /** Coalesces SSE-driven updates to animation-frame cadence (60fps) for smooth streaming. */
    scheduleNotify() {
      if (this.notifyRaf || this.notifyTimer) return;
      if (typeof requestAnimationFrame === "function") {
        this.notifyRaf = requestAnimationFrame(() => {
          this.notifyRaf = null;
          this.notify();
        });
        return;
      }
      this.notifyTimer = setTimeout(() => {
        this.notifyTimer = null;
        this.notify();
      }, 16);
    },
    prewarmAgent(adapterId, cwd) {
      if (!adapterId) return;
      const effectiveCwd = cwd || this.settings?.defaultCwd || "";
      if (!effectiveCwd) return;
      const adapter = this.adapters.find((a) => a.id === adapterId);
      if (adapter && (!adapter.found || !adapter.enabled)) return;
      const key = `${adapterId}:${effectiveCwd}`;
      const last = this.prewarmedAt.get(key) || 0;
      if (Date.now() - last < 15e3) return;
      this.prewarmedAt.set(key, Date.now());
      void apiJson("/agent-mesh/api/prewarm", {
        method: "POST",
        body: JSON.stringify({ adapterId, cwd: effectiveCwd })
      }).catch(() => {
      });
    },
    setError(text) {
      if (this.lastError === text) return;
      this.lastError = text;
      this.notify();
    },
    reportError(error, fallback) {
      this.setError(describeError(error, fallback));
    },
    /** Patches one session in place; false when the session is not in the current snapshot. */
    patchSession(sessionId, patch) {
      let hit = false;
      this.sessions = this.sessions.map((view) => {
        if (view.session?.id !== sessionId) return view;
        hit = true;
        return { ...view, session: { ...view.session, ...patch } };
      });
      return hit;
    },
    /** Replaces (or appends) one session view; the lifecycle events already carry it. */
    mergeSessionView(view) {
      if (!view?.session?.id) return false;
      const index = this.sessions.findIndex((item) => item.session?.id === view.session.id);
      if (index < 0) {
        this.sessions = [...this.sessions, view];
        return true;
      }
      const next = this.sessions.slice();
      next[index] = view;
      this.sessions = next;
      return true;
    },
    /** The mesh session bound to a DSH session, preferring the adapter it currently targets. */
    coordinatorDefault(dshSessionId) {
      if (!dshSessionId) return "";
      const target = this.targetBySession.get(dshSessionId);
      if (target) {
        const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
        if (bound) return bound;
      }
      for (const [pair, sessionId] of this.boundSessionByPair.entries()) {
        if (pair.startsWith(`${dshSessionId}:`)) return sessionId;
      }
      return "";
    },
    /** The newest prompt the user sent through Agent Mesh in this DSH session. */
    lastUserPrompt(dshSessionId) {
      if (!dshSessionId) return "";
      const target = this.targetBySession.get(dshSessionId);
      const pairs = [...this.messagesByPair.keys()].filter(
        (pair) => pair.startsWith(`${dshSessionId}:`)
      );
      const preferred = target ? `${dshSessionId}:${target}` : "";
      if (preferred && pairs.includes(preferred)) {
        pairs.splice(pairs.indexOf(preferred), 1);
        pairs.unshift(preferred);
      }
      for (const pair of pairs) {
        const hit = (this.messagesByPair.get(pair) || []).filter((message) => message.role === "user" && message.text).pop();
        if (hit) return hit.text;
      }
      return "";
    },
    /** Swarm start failures are written for the user; the sanitised hint would hide the reason. */
    reportServerError(error, fallback) {
      const raw = error instanceof Error ? error.message : String(error ?? "");
      this.setError(raw ? `${fallback}：${raw}` : fallback);
    },
    subscribe(fn) {
      this.listeners.add(fn);
      this.retain();
      return () => {
        this.listeners.delete(fn);
        this.release();
      };
    },
    retain() {
      this.refCount += 1;
      if (this.refCount === 1) {
        if (typeof EventSource !== "undefined") {
          this.connectSse();
        } else {
          void this.refreshState();
        }
      }
    },
    release() {
      this.refCount = Math.max(0, this.refCount - 1);
      if (this.refCount === 0 && this.es) {
        this.es.close();
        this.es = null;
      }
      if (this.refCount === 0 && this.notifyTimer) {
        clearTimeout(this.notifyTimer);
        this.notifyTimer = null;
      }
      if (this.refCount === 0 && this.notifyRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.notifyRaf);
        this.notifyRaf = null;
      }
    },
    applySnapshot(data) {
      if (Array.isArray(data.adapters)) this.adapters = data.adapters;
      if (data.settings) this.settings = data.settings;
      if (Array.isArray(data.sessions)) {
        this.sessions = data.sessions;
        this.sessionsLoaded = true;
      }
      if (Array.isArray(data.pendingApprovals)) this.pendingApprovals = data.pendingApprovals;
      if (data.inbox) this.inbox = data.inbox;
      if (Array.isArray(data.recovered)) this.recovered = data.recovered;
      if (data.bindings) {
        this.bindings = data.bindings;
        for (const id of [...this.targetBySession.keys()]) {
          if (!this.bindings[id]) this.targetBySession.delete(id);
        }
        for (const [dshId, b] of Object.entries(this.bindings)) {
          if (b.adapterId) this.targetBySession.set(dshId, b.adapterId);
          const pair = `${dshId}:${b.adapterId}`;
          if (b.acpSessionId && !this.boundSessionByPair.has(pair)) {
            const live = this.sessions.find(
              (v) => v.session?.id === b.acpSessionId && v.session.status !== "closed"
            );
            if (live) this.boundSessionByPair.set(pair, b.acpSessionId);
          }
          if (b.modelId && !this.selectedModelByPair.has(pair)) {
            this.selectedModelByPair.set(pair, b.modelId);
          }
          if (b.reasoningEffort && !this.selectedEffortByPair.has(pair)) {
            this.selectedEffortByPair.set(pair, b.reasoningEffort);
          }
          if (b.modeId && !this.selectedModeByPair.has(pair)) {
            this.selectedModeByPair.set(pair, b.modeId);
          }
          if (b.permissionPolicy && !this.selectedPermissionByPair.has(pair)) {
            this.selectedPermissionByPair.set(pair, b.permissionPolicy);
          }
        }
      }
      syncTakeover();
      keepRowsVisible();
      pruneDeadBindings();
      this.syncSessionDerived();
      this.notify();
    },
    syncSessionDerived() {
      for (const view of this.sessions) {
        const session = view.session;
        if (!session || session.status === "closed") continue;
        if (Array.isArray(session.availableCommands)) {
          this.commandsBySession.set(session.id, session.availableCommands);
        }
        const pair = this.findPairByBoundSession(session.id);
        if (!pair) continue;
        if (session.usage) this.usageByPair.set(pair, session.usage);
        if (Array.isArray(session.plan)) this.planByPair.set(pair, session.plan);
      }
    },
    enqueue(pair, item) {
      const list = this.queueByPair.get(pair) || [];
      this.queueByPair.set(pair, [...list, item]);
      this.notify();
    },
    dequeue(pair, id) {
      const list = this.queueByPair.get(pair) || [];
      this.queueByPair.set(pair, list.filter((item) => item.id !== id));
      this.notify();
    },
    dismissNotice(pair, id) {
      const list = this.noticesByPair.get(pair) || [];
      this.noticesByPair.set(
        pair,
        list.filter((item) => item.id !== id)
      );
      this.notify();
    },
    bumpStats(pair, patch) {
      const prev = this.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
      this.statsByPair.set(pair, { ...prev, ...patch });
      this.notify();
    },
    async refreshState() {
      try {
        this.applySnapshot(await apiJson("/agent-mesh/api/state?lite=1"));
      } catch (error) {
        this.reportError(error, "读取状态失败");
      }
    },
    /** One request for every swarm; the detail is inlined, so there is no per-swarm follow-up. */
    async refreshSwarms() {
      try {
        const data = await apiJson("/agent-mesh/api/swarms");
        this.swarms = data.swarms || [];
        this.recovered = data.recovered || [];
        this.pruneSwarmFocus();
        this.notify();
      } catch (error) {
        this.reportError(error, "读取协同失败");
      }
    },
    /**
     * One plain GET, never a poll: SSE pushes every later projection, this only primes a panel
     * that was opened while no swarm event was flowing.
     */
    async refreshInbox() {
      try {
        this.inbox = await apiJson("/agent-mesh/api/inbox");
        this.notify();
      } catch (error) {
        this.reportError(error, "读取注意力收件箱失败");
      }
    },
    async startSwarm(input) {
      const detail = await apiJson("/agent-mesh/api/swarms", {
        method: "POST",
        body: JSON.stringify(input)
      });
      this.upsertSwarm(detail);
      this.notify();
      return detail;
    },
    /**
     * Explicit cold resume of one interrupted swarm. The POST is the only thing that mounts it:
     * the scan itself never starts a process, and the returned detail replaces the recovered row.
     */
    async resumeRecoveredSwarm(swarmId) {
      const detail = await apiJson(
        `/agent-mesh/api/swarms/recovered/${encodeURIComponent(swarmId)}/resume`,
        { method: "POST", body: JSON.stringify({}) }
      );
      this.recovered = this.recovered.filter((entry) => entry.swarmId !== swarmId);
      this.upsertSwarm(detail);
      this.setRightPaneState({ mode: "swarm", swarmId: detail.swarm.id, tab: "graph", memberName: null });
      this.notify();
      return detail;
    },
    async swarmAction(swarmId, suffix, payload) {
      return apiJson(`/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}${suffix}`, {
        method: "POST",
        body: JSON.stringify(payload ?? {})
      });
    },
    async spawnSwarmMember(swarmId, payload) {
      const result = await apiJson(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members`,
        {
          method: "POST",
          body: JSON.stringify(payload)
        }
      );
      if (this.sseState !== "open") await this.refreshSwarms();
      return result;
    },
    /** Persists one operator edit of a proposed ghost card (#4). */
    async updateSwarmProposal(swarmId, memberName, patch) {
      const data = await apiJson(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
        { method: "PATCH", body: JSON.stringify(patch) }
      );
      return data.member;
    },
    /** Single-card delete of one proposed ghost; the endpoint is proposed-only by design. */
    async deleteSwarmProposal(swarmId, memberName) {
      return apiJson(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
        { method: "DELETE" }
      );
    },
    getSwarmDraft(sessionId) {
      return this.swarmDraftBySession.get(sessionId) || {
        active: false,
        permissionCeiling: "workspace_full",
        slots: []
      };
    },
    setSwarmDraft(sessionId, patch) {
      if (!sessionId) return;
      const prev = this.getSwarmDraft(sessionId);
      this.swarmDraftBySession.set(sessionId, { ...prev, ...patch });
      this.notify();
    },
    addSwarmSlot(sessionId, adapterId, options = {}) {
      if (!sessionId || !adapterId) return null;
      const prev = this.getSwarmDraft(sessionId);
      if (options.reuseExisting) {
        const existing = prev.slots.find((slot2) => slot2.adapterId === adapterId);
        if (existing) {
          this.ensureProbed(adapterId);
          return existing;
        }
      }
      const ceiling = prev.permissionCeiling || "workspace_full";
      const globalPermission = swarmPermissionFromPolicy(this.settings?.defaultPermissionPolicy);
      const permission = ceiling === "read_only" || globalPermission === "read_only" ? "read_only" : "workspace_full";
      const slot = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        adapterId,
        name: "",
        model: "",
        reasoningEffort: "",
        permission,
        workspaceMode: permission === "read_only" ? "inherit" : ""
      };
      this.swarmDraftBySession.set(sessionId, {
        ...prev,
        active: true,
        slots: [...prev.slots, slot]
      });
      this.ensureProbed(adapterId);
      this.notify();
      return slot;
    },
    updateSwarmSlot(sessionId, slotId, patch) {
      if (!sessionId) return;
      const prev = this.getSwarmDraft(sessionId);
      this.swarmDraftBySession.set(sessionId, {
        ...prev,
        slots: prev.slots.map((slot) => slot.id === slotId ? { ...slot, ...patch } : slot)
      });
      this.notify();
    },
    removeSwarmSlot(sessionId, slotId) {
      if (!sessionId) return;
      const prev = this.getSwarmDraft(sessionId);
      this.swarmDraftBySession.set(sessionId, {
        ...prev,
        slots: prev.slots.filter((slot) => slot.id !== slotId)
      });
      this.notify();
    },
    findSwarmForSession(dshSessionId) {
      if (!dshSessionId) return null;
      const candidateIds = /* @__PURE__ */ new Set();
      const target = this.targetBySession.get(dshSessionId);
      if (target) {
        const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
        if (bound) candidateIds.add(bound);
      }
      for (const [pair, sid] of this.boundSessionByPair.entries()) {
        if (pair.startsWith(`${dshSessionId}:`)) candidateIds.add(sid);
      }
      if (candidateIds.size === 0) return null;
      return this.swarms.find(
        (entry) => candidateIds.has(entry.coordinatorSessionId) || (entry.members || []).some((m) => m.sessionId && candidateIds.has(m.sessionId))
      ) || null;
    },
    focusedSwarmMember(dshSessionId) {
      const detail = this.findSwarmForSession(dshSessionId);
      if (!detail) return null;
      const coordinator = findSwarmCoordinator(detail);
      const focus = this.memberFocusBySession.get(dshSessionId);
      if (!focus || focus.swarmId !== detail.swarm.id) return coordinator;
      const member = detail.members.find((item) => item.name === focus.memberName);
      if (!member || member.role === "coordinator" || member.name === SWARM_COORDINATOR) {
        return coordinator;
      }
      return member;
    },
    focusedMemberName(dshSessionId) {
      return this.focusedSwarmMember(dshSessionId)?.name || "";
    },
    focusSwarmMember(dshSessionId, memberName) {
      const detail = this.findSwarmForSession(dshSessionId);
      if (!detail || !memberName) return false;
      const member = detail.members.find((item) => item.name === memberName);
      if (!member) return false;
      const isCoordinator = member.role === "coordinator" || member.name === SWARM_COORDINATOR;
      if (isCoordinator) {
        this.memberFocusBySession.delete(dshSessionId);
      } else {
        this.memberFocusBySession.set(dshSessionId, {
          swarmId: detail.swarm.id,
          memberName: member.name
        });
      }
      this.notify();
      if (!isCoordinator && member.sessionId) void this.loadSessionHistory(member.sessionId);
      return true;
    },
    clearSwarmFocus(dshSessionId) {
      if (this.memberFocusBySession.delete(dshSessionId)) this.notify();
    },
    pruneSwarmFocus() {
      let changed = false;
      for (const [dshSessionId, focus] of [...this.memberFocusBySession.entries()]) {
        const detail = this.swarms.find((entry) => entry.swarm.id === focus.swarmId);
        const member = detail?.members.find((item) => item.name === focus.memberName);
        if (!detail || !member || member.role === "coordinator" || member.name === SWARM_COORDINATOR) {
          this.memberFocusBySession.delete(dshSessionId);
          changed = true;
        }
      }
      return changed;
    },
    setRightPaneState(patch) {
      if (patch.mode) this.rightPaneMode = patch.mode;
      if (patch.dshSessionId !== void 0) this.splitSessionId = patch.dshSessionId;
      if (patch.swarmId !== void 0) this.rightSwarmId = patch.swarmId;
      if (patch.tab) this.rightSwarmTab = patch.tab;
      if (patch.memberName !== void 0) this.rightInspectMember = patch.memberName;
      this.notify();
    },
    appendSessionFeed(sessionId, te) {
      if (!sessionId || !te) return;
      const list = this.sessionFeedBySessionId.get(sessionId) || [];
      const pushItem = /* @__PURE__ */ __name((item) => {
        const last = list[list.length - 1];
        if (last && (item.role === "assistant" || item.role === "thought") && last.role === item.role && last.streaming) {
          const grew = { ...last, text: last.text + item.text };
          const updated = [...list.slice(0, -1), grew];
          this.sessionFeedBySessionId.set(sessionId, updated);
          if (item.role === "assistant") {
            pushStreamText(`feed:${sessionId}\0${grew.id}`, grew.text);
            return;
          }
        } else {
          const created = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            ...item
          };
          const next = [
            ...list,
            created
          ];
          if (created.role === "assistant" && created.streaming) {
            for (let index = 0; index < next.length - 1; index += 1) {
              const record = next[index];
              if (record.role === "assistant" && record.streaming) {
                next[index] = { ...record, streaming: false };
              }
            }
            pushStreamText(`feed:${sessionId}\0${created.id}`, created.text);
          }
          if (next.length > 120) next.splice(0, next.length - 120);
          this.sessionFeedBySessionId.set(sessionId, next);
        }
        this.scheduleNotify();
      }, "pushItem");
      if (te.type === "thought_delta") {
        pushItem({ role: "thought", text: te.text, streaming: true });
      } else if (te.type === "text_delta") {
        pushItem({ role: "assistant", text: te.text, streaming: true });
      } else if (te.type === "tool_call") {
        pushItem({
          role: "tool",
          text: te.title || te.kind || "工具调用",
          toolCallId: te.toolCallId,
          status: te.status,
          kind: te.kind,
          ...te.content ? { content: te.content } : {}
        });
      } else if (te.type === "tool_update") {
        const idx = list.findIndex((m) => m.role === "tool" && m.toolCallId === te.toolCallId);
        if (idx >= 0) {
          const next = [...list];
          next[idx] = {
            ...next[idx],
            ...te.title ? { text: te.title } : {},
            ...te.status ? { status: te.status } : {},
            ...te.content ? { content: te.content } : {}
          };
          this.sessionFeedBySessionId.set(sessionId, next);
          this.scheduleNotify();
        }
      } else if (te.type === "permission_requested") {
        pushItem({ role: "tool", text: `等待授权：${te.title}`, status: "pending" });
      }
    },
    async loadSessionHistory(sessionId) {
      if (!sessionId || this.hydratedFeedSessions.has(sessionId)) return;
      this.hydratedFeedSessions.add(sessionId);
      try {
        const view = await apiJson(sessionUrl(sessionId, ""));
        const events = view?.session?.recentEvents;
        if (Array.isArray(events) && events.length > 0 && (this.sessionFeedBySessionId.get(sessionId)?.length || 0) === 0) {
          for (const te of events) {
            this.trackActivity(sessionId, te);
            this.appendSessionFeed(sessionId, te);
          }
        }
        if (view?.session?.plan && Array.isArray(view.session.plan)) {
          const prev = this.activityBySession.get(sessionId) || {};
          this.activityBySession.set(sessionId, { ...prev, plan: view.session.plan });
        }
        this.notify();
      } catch {
        this.hydratedFeedSessions.delete(sessionId);
      }
    },
    /** Selected historical version, or the member's active version when none is pinned. */
    selectedMemberVersion(swarmId, memberName) {
      const member = findSwarmMember(this.swarms, swarmId, memberName);
      return this.memberVersionSelection.get(memberVersionKey(swarmId, memberName)) ?? member?.activeVersion ?? 1;
    },
    /**
     * Pins the read-only view of one member to a historical version. Selecting the active version
     * clears the pin and restores the live feed; no ACP call is ever made from this path.
     */
    selectMemberVersion(swarmId, memberName, version) {
      const member = findSwarmMember(this.swarms, swarmId, memberName);
      if (!member || !Number.isInteger(version) || version < 1) return;
      const activeVersion = member.activeVersion ?? 1;
      if (!(member.sessionHistory ?? []).some((entry) => entry.version === version)) return;
      const key = memberVersionKey(swarmId, memberName);
      if (version === activeVersion) this.memberVersionSelection.delete(key);
      else this.memberVersionSelection.set(key, version);
      this.notify();
      if (version !== activeVersion) {
        void this.loadMemberVersion(swarmId, memberName, version);
      } else if (member.sessionId) {
        void this.loadSessionHistory(member.sessionId);
      }
    },
    /** Read-only projection for the activity tab; null while the active (live) version is selected. */
    memberHistoryView(swarmId, memberName) {
      const member = findSwarmMember(this.swarms, swarmId, memberName);
      if (!member) return null;
      const selectedVersion = this.selectedMemberVersion(swarmId, memberName);
      if (selectedVersion === (member.activeVersion ?? 1)) return null;
      const meta = (member.sessionHistory ?? []).find((entry) => entry.version === selectedVersion);
      if (!meta) return null;
      const key = memberVersionTranscriptKey(swarmId, memberName, selectedVersion);
      const transcript = this.memberVersionTranscripts.get(key);
      return {
        version: selectedVersion,
        sessionId: transcript?.sessionId ?? meta.sessionId,
        worktreeCommit: transcript?.worktreeCommit ?? meta.worktreeCommit,
        reason: transcript?.reason ?? meta.reason,
        createdAt: transcript?.createdAt ?? meta.createdAt,
        loading: this.memberVersionLoading.has(key),
        error: this.memberVersionErrors.get(key) || "",
        events: transcript?.events ?? []
      };
    },
    async loadMemberVersion(swarmId, memberName, version) {
      const key = memberVersionTranscriptKey(swarmId, memberName, version);
      if (this.memberVersionTranscripts.has(key) || this.memberVersionLoading.has(key)) return;
      this.memberVersionLoading.add(key);
      this.memberVersionErrors.delete(key);
      this.notify();
      try {
        const data = await apiJson(
          `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/versions/${version}`
        );
        this.memberVersionTranscripts.set(key, data);
      } catch (error) {
        this.memberVersionErrors.set(key, describeError(error, "读取历史版本失败"));
      } finally {
        this.memberVersionLoading.delete(key);
        this.notify();
      }
    },
    /**
     * Every state snapshot is lite, and lite strips binding messages. A page that was reloaded or
     * reopened therefore starts with no transcript in memory while the conversation still sits on
     * disk. Pulls the saved transcripts once so the pairs that have none can be restored.
     */
    hydrateTranscripts() {
      if (this.transcriptsLoaded) return Promise.resolve();
      if (this.transcriptsLoading) return this.transcriptsLoading;
      const run = (async () => {
        try {
          const data = await apiJson(
            "/agent-mesh/api/bindings"
          );
          if (mergeSavedTranscripts(this, data.bindings || {})) this.notify();
          this.transcriptsLoaded = true;
        } catch (error) {
          console.warn("[agent-mesh] could not restore saved transcripts:", error);
        } finally {
          this.transcriptsLoading = null;
        }
      })();
      this.transcriptsLoading = run;
      return run;
    },
    /** Restores one empty conversation from disk; a DSH-native session has no saved transcript. */
    ensureTranscript(pair) {
      if (!pair) return;
      const split = pair.lastIndexOf(":");
      const dshSessionId = split > 0 ? pair.slice(0, split) : "";
      if (!dshSessionId || !this.isExternal(dshSessionId)) return;
      if ((this.messagesByPair.get(pair)?.length ?? 0) > 0) return;
      if (this.transcriptsLoaded) return;
      void this.hydrateTranscripts();
    },
    upsertSwarm(detail) {
      if (!detail?.swarm?.id) return;
      const index = this.swarms.findIndex((entry) => entry.swarm.id === detail.swarm.id);
      if (index < 0) {
        this.swarms = [...this.swarms, detail];
        return;
      }
      const next = this.swarms.slice();
      next[index] = detail;
      this.swarms = next;
    },
    patchSwarm(swarmId, patch) {
      const index = this.swarms.findIndex((entry) => entry.swarm.id === swarmId);
      if (index < 0) return false;
      const next = this.swarms.slice();
      next[index] = { ...next[index], ...patch };
      this.swarms = next;
      return true;
    },
    patchSwarmMember(swarmId, member) {
      const entry = this.swarms.find((item) => item.swarm.id === swarmId);
      if (!entry || !member?.name) return false;
      const index = entry.members.findIndex((item) => item.name === member.name);
      const members = index < 0 ? [...entry.members, member] : entry.members.map((item, position) => position === index ? member : item);
      return this.patchSwarm(swarmId, { members });
    },
    /** Merges a swarm event into the snapshot; false when the swarm is unknown. */
    applySwarmEvent(ev) {
      if (ev.type === "swarm_inbox") {
        this.inbox = ev.inbox;
        this.scheduleNotify();
        return true;
      }
      const swarmId = ev.swarmId;
      const entry = this.swarms.find((item) => item.swarm.id === swarmId);
      if (ev.type === "swarm_started") {
        const coldResume = ev.coldResume ?? entry?.coldResume;
        const worktreeHealth = ev.worktreeHealth ?? entry?.worktreeHealth;
        this.upsertSwarm({
          swarm: ev.swarm,
          members: ev.members || [],
          budget: ev.budget,
          edges: entry?.edges || [],
          board: entry?.board || [],
          pendingRestores: entry?.pendingRestores || [],
          joinGroups: entry?.joinGroups || [],
          coordinatorSessionId: ev.coordinatorSessionId,
          filePath: entry?.filePath || "",
          ...coldResume ? { coldResume } : {},
          ...worktreeHealth ? { worktreeHealth } : {}
        });
        this.scheduleNotify();
        return true;
      }
      if (!entry) return false;
      if (ev.type === "swarm_member_state") {
        if (!this.patchSwarmMember(swarmId, ev.member)) return false;
      } else if (ev.type === "swarm_member_rollover") {
        if (!this.patchSwarmMember(swarmId, ev.member)) return false;
        const key = memberVersionKey(swarmId, ev.member.name);
        this.memberVersionSelection.delete(key);
        for (const transcriptKey of Array.from(this.memberVersionTranscripts.keys())) {
          if (transcriptKey.startsWith(`${key}:`)) this.memberVersionTranscripts.delete(transcriptKey);
        }
      } else if (ev.type === "swarm_board_posted") {
        const seen = new Set(entry.board.map((post) => post.seq));
        const added = [ev.message, ...ev.breakerMessages || []].filter(
          (post) => post && !seen.has(post.seq)
        );
        this.patchSwarm(swarmId, {
          board: [...entry.board, ...added],
          swarm: { ...entry.swarm, boardHeadSeq: ev.boardHeadSeq ?? entry.swarm.boardHeadSeq }
        });
      } else if (ev.type === "swarm_autonomy") {
        this.patchSwarm(swarmId, { swarm: ev.swarm });
      } else if (ev.type === "swarm_budget") {
        this.patchSwarm(swarmId, {
          budget: ev.budget,
          swarm: { ...entry.swarm, status: ev.status, attentionReason: ev.attentionReason }
        });
      } else if (ev.type === "swarm_restores") {
        this.patchSwarm(swarmId, { pendingRestores: ev.pendingRestores || [] });
      } else if (ev.type === "swarm_warning") {
        const list = this.swarmWarnings.get(swarmId) || [];
        this.swarmWarnings.set(swarmId, [...list, ev.message].slice(-3));
      } else if (ev.type === "swarm_shutdown") {
        this.swarms = this.swarms.filter((item) => item.swarm.id !== swarmId);
        this.swarmWarnings.delete(swarmId);
      }
      this.pruneSwarmFocus();
      this.scheduleNotify();
      return true;
    },
    async refreshSkills(scope = "global", projectDir = "") {
      try {
        const params = new URLSearchParams({ scope });
        if (projectDir) params.set("projectDir", projectDir);
        this.skillsReport = await apiJson(
          `/agent-mesh/api/skills/status?${params.toString()}`
        );
        this.notify();
      } catch (error) {
        this.reportError(error, "读取 Skill 状态失败");
      }
    },
    async probeAdapter(adapterId, cwd = "") {
      if (this.probingIds.has(adapterId)) return null;
      this.probingIds.add(adapterId);
      this.notify();
      try {
        const report = await apiJson(
          `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`,
          {
            method: "POST",
            body: JSON.stringify(cwd ? { cwd } : {})
          }
        );
        await this.refreshState();
        return report;
      } catch (error) {
        this.reportError(error, "探测失败");
        return null;
      } finally {
        this.probingIds.delete(adapterId);
        this.notify();
      }
    },
    ensureProbed(adapterId) {
      if (!adapterId) return;
      const adapter = this.adapters.find((a) => a.id === adapterId);
      if (!adapter || !adapter.found || !adapter.enabled) return;
      if (adapter.capabilities || this.autoProbedOnce.has(adapterId)) return;
      this.autoProbedOnce.add(adapterId);
      void this.probeAdapter(adapterId);
    },
    connectSse() {
      if (typeof EventSource === "undefined" || this.es) return;
      const es = new EventSource("/agent-mesh/api/events?lite=1");
      this.es = es;
      this.sseState = "connecting";
      es.onopen = () => {
        this.sseState = "open";
        if (this.lastError === SSE_DOWN_TEXT) this.setError("");
        this.scheduleNotify();
      };
      es.onerror = () => {
        this.sseState = "error";
        this.setError(SSE_DOWN_TEXT);
      };
      es.onmessage = (msg) => {
        let ev;
        try {
          ev = JSON.parse(msg.data);
        } catch (error) {
          this.reportError(error, "收到无法解析的实时事件");
          return;
        }
        try {
          if (ev.type === "snapshot") {
            const hasInlineSwarms = Array.isArray(ev.swarms) && (ev.swarms.length === 0 || Array.isArray(ev.swarms[0]?.board));
            if (hasInlineSwarms) {
              this.swarms = ev.swarms;
            }
            this.applySnapshot(ev);
            if (!hasInlineSwarms) void this.refreshSwarms();
            return;
          }
          if (ev.type === "capabilities_updated" && ev.adapterId && ev.capabilities) {
            this.adapters = this.adapters.map(
              (a) => a.id === ev.adapterId ? { ...a, capabilities: ev.capabilities } : a
            );
            this.scheduleNotify();
            return;
          }
          if (ev.type === "bindings_updated") {
            this.applySnapshot({ bindings: ev.bindings || {} });
            return;
          }
          if (ev.type === "approval_requested") {
            if (!this.pendingApprovals.some((a) => a.id === ev.approval.id)) {
              this.pendingApprovals = [...this.pendingApprovals, ev.approval];
              this.scheduleNotify();
            }
            return;
          }
          if (ev.type === "approval_resolved") {
            this.pendingApprovals = this.pendingApprovals.filter(
              (a) => a.id !== ev.approvalId
            );
            this.scheduleNotify();
            return;
          }
          if (ev.type === "turn_event") {
            this.appendTurnEvent(ev.sessionId, ev.event);
            return;
          }
          if (ev.type === "swarm_inbox") {
            this.inbox = ev.inbox ?? this.inbox;
            this.scheduleNotify();
            return;
          }
          if (typeof ev.type === "string" && ev.type.startsWith("swarm_")) {
            if (!this.applySwarmEvent(ev)) void this.refreshSwarms();
            return;
          }
          if (ev.type === "session_status" || ev.type === "session_closed" || ev.type === "session_spawned") {
            if (ev.view && this.mergeSessionView(ev.view)) {
              if (ev.type === "session_closed") {
                this.activityBySession.delete(ev.view.session.id);
                this.clearBoundSession(ev.view.session.id);
              }
              this.syncSessionDerived();
              this.scheduleNotify();
              return;
            }
            if (ev.type === "session_spawned") {
              void this.refreshState();
              return;
            }
            const status = ev.type === "session_closed" ? "closed" : ev.status;
            if (ev.type === "session_closed" && ev.sessionId) {
              this.activityBySession.delete(ev.sessionId);
              this.clearBoundSession(ev.sessionId);
            }
            if (this.patchSession(ev.sessionId, { status })) this.scheduleNotify();
            else void this.refreshState();
            return;
          }
          if (ev.type === "config_updated" && ev.settings) {
            this.settings = ev.settings;
            this.scheduleNotify();
            return;
          }
          if (ev.type === "session_merged" || ev.type === "config_updated") {
            void this.refreshState();
          }
        } catch (error) {
          this.reportError(error, "处理实时事件失败");
        }
      };
    },
    findPairByBoundSession(acpSessionId) {
      for (const [pair, sid] of this.boundSessionByPair.entries()) {
        if (sid === acpSessionId) return pair;
      }
      return null;
    },
    clearBoundSession(acpSessionId) {
      if (!acpSessionId) return;
      for (const [pair, sid] of [...this.boundSessionByPair.entries()]) {
        if (sid === acpSessionId) this.boundSessionByPair.delete(pair);
      }
    },
    findDshSessionByAcpSession(acpSessionId) {
      if (!acpSessionId) return "";
      for (const [dshId, binding] of Object.entries(this.bindings)) {
        if (binding?.acpSessionId === acpSessionId) return dshId;
      }
      const pair = this.findPairByBoundSession(acpSessionId);
      if (pair) {
        const splitAt = pair.lastIndexOf(":");
        if (splitAt > 0) return pair.slice(0, splitAt);
      }
      return "";
    },
    appendMessage(pair, item) {
      const list = this.messagesByPair.get(pair) || [];
      const last = list[list.length - 1];
      if (last && (item.role === "assistant" || item.role === "thought") && last.role === item.role && last.streaming) {
        const grew = { ...last, text: last.text + item.text };
        const updated = [...list.slice(0, -1), grew];
        this.messagesByPair.set(pair, updated);
        if (item.role === "assistant") {
          pushStreamText(`chat:${pair}\0${grew.id}`, grew.text);
          return;
        }
      } else {
        const created = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ...item
        };
        const next = [
          ...list,
          created
        ];
        if (created.role === "assistant" && created.streaming) {
          for (let index = 0; index < next.length - 1; index += 1) {
            const record = next[index];
            if (record.role === "assistant" && record.streaming) {
              next[index] = { ...record, streaming: false };
            }
          }
          pushStreamText(`chat:${pair}\0${created.id}`, created.text);
        }
        if (next.length > 150) next.splice(0, next.length - 150);
        this.messagesByPair.set(pair, next);
      }
      this.scheduleNotify();
    },
    /** Latest tool call and plan per session, including sessions no DSH conversation is bound to. */
    trackActivity(sessionId, te) {
      if (!sessionId || !te) return;
      const prev = this.activityBySession.get(sessionId) || {};
      let next = null;
      if (te.type === "tool_call" || te.type === "tool_update") {
        next = {
          ...prev,
          lastTool: {
            id: te.toolCallId,
            title: te.title || prev.lastTool?.title || "",
            status: te.status || prev.lastTool?.status || ""
          }
        };
      } else if (te.type === "plan") {
        next = { ...prev, plan: te.entries || [] };
      } else if (te.type === "plan_cleared") {
        next = { ...prev, plan: null };
      }
      if (!next) return;
      this.activityBySession.set(sessionId, next);
      this.scheduleNotify();
    },
    appendTurnEvent(acpSessionId, te) {
      this.trackActivity(acpSessionId, te);
      this.appendSessionFeed(acpSessionId, te);
      if (!te) return;
      if (te.type === "commands_update") {
        this.commandsBySession.set(acpSessionId, te.commands || []);
        this.scheduleNotify();
        return;
      }
      const pair = this.findPairByBoundSession(acpSessionId);
      if (!pair) return;
      if (te.type === "thought_delta") {
        this.appendMessage(pair, { role: "thought", text: te.text, streaming: true });
      } else if (te.type === "text_delta") {
        this.appendMessage(pair, { role: "assistant", text: te.text, streaming: true });
      } else if (te.type === "tool_call") {
        this.appendMessage(pair, {
          role: "tool",
          text: te.title,
          toolCallId: te.toolCallId,
          status: te.status,
          kind: te.kind,
          ...te.content ? { content: te.content } : {}
        });
      } else if (te.type === "tool_update") {
        const list = this.messagesByPair.get(pair) || [];
        const index = list.findIndex((m) => m.role === "tool" && m.toolCallId === te.toolCallId);
        if (index >= 0) {
          const next = [...list];
          next[index] = {
            ...next[index],
            ...te.title ? { text: te.title } : {},
            ...te.status ? { status: te.status } : {},
            ...te.content ? { content: te.content } : {}
          };
          this.messagesByPair.set(pair, next);
          this.scheduleNotify();
        }
      } else if (te.type === "permission_requested") {
        this.appendMessage(pair, { role: "tool", text: `等待授权：${te.title}`, status: "pending" });
      } else if (te.type === "usage") {
        this.usageByPair.set(pair, {
          used: te.used,
          size: te.size,
          cost: te.cost ?? null,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
        this.scheduleNotify();
      } else if (te.type === "plan") {
        this.planByPair.set(pair, te.entries || []);
        this.scheduleNotify();
      } else if (te.type === "plan_cleared") {
        this.planByPair.delete(pair);
        this.scheduleNotify();
      } else if (te.type === "notice") {
        const list = this.noticesByPair.get(pair) || [];
        this.noticesByPair.set(pair, [
          ...list,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            severity: te.severity,
            title: te.title,
            description: te.description
          }
        ]);
        this.scheduleNotify();
      } else if (te.type === "config_update") {
        void this.refreshState();
      }
    },
    targetFor(sessionId) {
      return this.targetBySession.get(sessionId) || "dsh";
    },
    isExternal(sessionId) {
      return this.targetBySession.has(sessionId);
    },
    externalIds() {
      const ids = [];
      for (const [id, adapterId] of this.targetBySession.entries()) {
        if (adapterId) ids.push(id);
      }
      return ids;
    },
    messageCount(sessionId) {
      let total = 0;
      for (const [pair, list] of this.messagesByPair.entries()) {
        if (pair.startsWith(`${sessionId}:`)) total += list.length;
      }
      return total;
    },
    getWorkspaceMode(key) {
      return this.workspaceModeByKey.get(key) || this.bindings[key]?.workspaceMode || this.settings?.defaultWorkspaceMode || "inherit";
    },
    setWorkspaceMode(key, mode) {
      this.workspaceModeByKey.set(key, mode);
      this.notify();
    },
    async setTarget(sessionId, adapterId, options = {}) {
      if (!sessionId || sessionId === "__hero__") return;
      if (adapterId === "dsh" && !options.takeover) {
        const binding = this.bindings[sessionId];
        const boundIds = collectAcpSessionsForDsh(sessionId);
        this.targetBySession.delete(sessionId);
        clearBoundPairsForDsh(sessionId);
        syncTakeover();
        this.notify();
        for (const acpId of boundIds) {
          const view = this.sessions.find((v) => v.session?.id === acpId);
          if (!this.sessionsLoaded || view && view.session?.status !== "closed") {
            await closeAcpSessionSafe(acpId, {
              worktree: Boolean(view?.worktree) || binding?.workspaceMode === "worktree"
            }).catch((error) => this.reportError(error, "关闭会话失败"));
          }
        }
        try {
          await deleteBinding(sessionId);
        } catch (error) {
          this.reportError(error, "解除绑定失败");
        }
        if (this.sseState !== "open") await this.refreshState();
        return;
      }
      markDshSessionTouched(sessionId);
      const cwd = resolveSessionCwd(appCtx, sessionId);
      this.targetBySession.set(sessionId, adapterId);
      syncTakeover();
      this.notify();
      this.prewarmAgent(adapterId, cwd);
      await persistBinding(sessionId, adapterId, {
        title: displayAdapterName(adapterId),
        cwd,
        workspaceMode: this.getWorkspaceMode(sessionId)
      });
      if (this.messageCount(sessionId) === 0) {
        await renameDshSession(sessionId, displayAdapterName(adapterId));
      }
      if (this.sseState !== "open") await this.refreshState();
    }
  };
  bindSkillCatalogNotifier(() => store.notify());
  function mergeSavedTranscripts(target, records) {
    let restored = false;
    for (const [dshSessionId, record] of Object.entries(records)) {
      const adapterId = record?.adapterId;
      const messages = Array.isArray(record?.messages) ? record.messages : [];
      if (!dshSessionId || !adapterId || messages.length === 0) continue;
      const pair = `${dshSessionId}:${adapterId}`;
      if ((target.messagesByPair.get(pair)?.length ?? 0) > 0) continue;
      target.messagesByPair.set(
        pair,
        messages.map((message) => ({ ...message }))
      );
      restored = true;
    }
    return restored;
  }
  __name(mergeSavedTranscripts, "mergeSavedTranscripts");
  function shallowEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (!Object.is(a[i], b[i])) return false;
      }
      return true;
    }
    return false;
  }
  __name(shallowEqual, "shallowEqual");
  function useMeshStore(selector) {
    const [, setTick] = React.useState(0);
    const selRef = React.useRef(null);
    const prevRef = React.useRef(null);
    selRef.current = selector || null;
    const current = typeof selector === "function" ? selector(store) : store;
    prevRef.current = current;
    React.useEffect(
      () => store.subscribe(() => {
        if (typeof selRef.current === "function") {
          const next = selRef.current(store);
          if (shallowEqual(prevRef.current, next)) return;
          prevRef.current = next;
        }
        setTick((n) => n + 1);
      }),
      []
    );
    return current;
  }
  __name(useMeshStore, "useMeshStore");

  // packages/dsh-plugin-agent-mesh/ui/src/composer-draft.ts
  var FIELD_SELECTOR = 'textarea, [contenteditable="true"]';
  function isVisible(field) {
    const rect2 = field.getBoundingClientRect();
    return rect2.width > 0 && rect2.height > 0;
  }
  __name(isVisible, "isVisible");
  function fieldText(field) {
    if (field instanceof HTMLTextAreaElement) return field.value;
    return field.innerText || field.textContent || "";
  }
  __name(fieldText, "fieldText");
  function readComposerDraft(start) {
    if (!start || typeof start.querySelectorAll !== "function") return "";
    for (let node = start; node; node = node.parentElement) {
      const field = Array.from(node.querySelectorAll(FIELD_SELECTOR)).find(isVisible);
      if (field) return fieldText(field);
    }
    return "";
  }
  __name(readComposerDraft, "readComposerDraft");
  function readComposerBar(start) {
    if (!start || typeof start.closest !== "function") return null;
    const bar = start.closest('[data-slot="conversation.composer.bar"]');
    if (!bar) return null;
    for (let box = bar; box; box = box.firstElementChild) {
      const rect2 = box.getBoundingClientRect();
      if (rect2.height > 0) return { top: rect2.top, height: rect2.height };
    }
    return null;
  }
  __name(readComposerBar, "readComposerBar");
  function focusEditorAtEnd(editor) {
    if (typeof window === "undefined") return;
    const selection = window.getSelection?.();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  __name(focusEditorAtEnd, "focusEditorAtEnd");

  // packages/dsh-plugin-agent-mesh/ui/src/components/editor.ts
  function matchMentionTrigger(beforeText) {
    const source = String(beforeText || "");
    const match = /(?:^|[^A-Za-z0-9._%+-])@([^\s@]*)$/.exec(source);
    if (!match) return null;
    const query = match[1];
    return {
      query,
      atOffset: source.length - query.length - 1
    };
  }
  __name(matchMentionTrigger, "matchMentionTrigger");
  function resolveSwarmSlots(slots) {
    const list = Array.isArray(slots) ? slots : [];
    const countByAdapter = /* @__PURE__ */ new Map();
    const usedNames = /* @__PURE__ */ new Set();
    for (const slot of list) {
      if (!slot?.adapterId) continue;
      countByAdapter.set(slot.adapterId, (countByAdapter.get(slot.adapterId) || 0) + 1);
      if (slot.name && slot.name.trim()) {
        usedNames.add(slot.name.trim().toLowerCase());
      }
    }
    const seqByAdapter = /* @__PURE__ */ new Map();
    const labelById = /* @__PURE__ */ new Map();
    const tokenById = /* @__PURE__ */ new Map();
    const slotsPayload = [];
    for (const slot of list) {
      if (!slot?.adapterId) continue;
      const baseTitle = displayAdapterName(slot.adapterId);
      const total = countByAdapter.get(slot.adapterId) || 1;
      const idx = (seqByAdapter.get(slot.adapterId) || 0) + 1;
      seqByAdapter.set(slot.adapterId, idx);
      let effectiveName = (slot.name || "").trim();
      let displayLabel = effectiveName || (total > 1 ? `${baseTitle} #${idx}` : baseTitle);
      if (!effectiveName && total > 1) {
        let n = idx;
        while (usedNames.has(`${slot.adapterId}-${n}`.toLowerCase())) n += 1;
        effectiveName = `${slot.adapterId}-${n}`;
        usedNames.add(effectiveName.toLowerCase());
      }
      const promptToken = effectiveName ? `@${effectiveName}` : `@${baseTitle}`;
      labelById.set(slot.id, displayLabel);
      tokenById.set(slot.id, promptToken);
      slotsPayload.push({
        adapterId: slot.adapterId,
        ...effectiveName ? { name: effectiveName } : {},
        ...slot.model ? { model: slot.model } : {},
        ...slot.reasoningEffort ? { reasoningEffort: slot.reasoningEffort } : {},
        ...slot.permission ? { permission: slot.permission } : {},
        ...slot.workspaceMode ? { workspaceMode: slot.workspaceMode } : {}
      });
    }
    return { slotsPayload, labelById, tokenById };
  }
  __name(resolveSwarmSlots, "resolveSwarmSlots");
  function buildSlotMetaSummary(slot, adapters) {
    if (!slot) return "";
    const adapter = (adapters || []).find((a) => a.id === slot.adapterId);
    const caps = extractCaps(adapter, null);
    const parts = [];
    if (slot.model) {
      const hit = caps.models?.options?.find((m) => m.id === slot.model);
      parts.push(hit?.label || slot.model);
    }
    if (slot.reasoningEffort) {
      parts.push(localizeOption(EFFORT_LABELS, slot.reasoningEffort, slot.reasoningEffort));
    }
    if (slot.permission === "read_only") parts.push("只读");
    return parts.join(" · ");
  }
  __name(buildSlotMetaSummary, "buildSlotMetaSummary");
  function createLogoDomElement(adapterId, size = 14) {
    if (typeof document === "undefined") return null;
    const id = adapterId === "dsh-native" ? "dsh" : adapterId;
    const mark = MARKS[id];
    if (!mark) {
      const span = document.createElement("span");
      span.className = "am-logo-fallback";
      span.style.width = `${size}px`;
      span.style.height = `${size}px`;
      span.style.fontSize = `${Math.max(9, Math.round(size * 0.6))}px`;
      span.textContent = String(id || "?").slice(0, 1).toUpperCase();
      return span;
    }
    const SVG_NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "am-logo");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (mark.image) {
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("href", mark.image);
      img.setAttribute("width", "24");
      img.setAttribute("height", "24");
      svg.appendChild(img);
    } else if (mark.paths) {
      for (const part of mark.paths) {
        const p = document.createElementNS(SVG_NS, "path");
        p.setAttribute("d", part.d);
        p.setAttribute("fill", part.fill);
        svg.appendChild(p);
      }
    } else if (mark.d) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", mark.d);
      p.setAttribute("fill", mark.fill);
      svg.appendChild(p);
    }
    return svg;
  }
  __name(createLogoDomElement, "createLogoDomElement");
  function createMentionPillElement(opts) {
    if (typeof document === "undefined") return null;
    const span = document.createElement("span");
    span.className = "am-mention-pill";
    span.setAttribute("contenteditable", "false");
    span.setAttribute("data-kind", opts.kind || "adapter");
    span.setAttribute("data-adapter", opts.adapterId || "dsh");
    if (opts.slotId) span.setAttribute("data-slot-id", opts.slotId);
    if (opts.memberName) span.setAttribute("data-member-name", opts.memberName);
    span.setAttribute("data-open", String(Boolean(opts.open)));
    span.title = opts.title || (opts.kind === "member" ? `已选协同成员：@${opts.memberName || opts.label}` : `已选智能体：${opts.label}（点击配置模型、推理强度与权限）`);
    const logo = createLogoDomElement(opts.adapterId || "dsh", 14);
    if (logo) span.appendChild(logo);
    const labelEl = document.createElement("span");
    labelEl.className = "am-mention-label";
    labelEl.textContent = opts.label || "";
    span.appendChild(labelEl);
    const metaEl = document.createElement("span");
    metaEl.className = "am-mention-meta";
    if (opts.meta) {
      metaEl.textContent = `· ${opts.meta}`;
    } else {
      metaEl.style.display = "none";
    }
    span.appendChild(metaEl);
    if (opts.kind !== "member") {
      const caretEl = document.createElement("span");
      caretEl.className = "am-mention-caret";
      caretEl.textContent = "▾";
      span.appendChild(caretEl);
    }
    return span;
  }
  __name(createMentionPillElement, "createMentionPillElement");
  function updateMentionPillElement(el, opts) {
    if (!el) return;
    el.setAttribute("data-open", String(Boolean(opts.open)));
    if (opts.title) el.title = opts.title;
    const labelEl = el.querySelector(".am-mention-label");
    if (labelEl && typeof opts.label === "string") {
      labelEl.textContent = opts.label;
    }
    const metaEl = el.querySelector(".am-mention-meta");
    if (metaEl) {
      if (opts.meta) {
        metaEl.textContent = `· ${opts.meta}`;
        metaEl.style.display = "";
      } else {
        metaEl.textContent = "";
        metaEl.style.display = "none";
      }
    }
  }
  __name(updateMentionPillElement, "updateMentionPillElement");
  function serializeEditorNode(root, slots, adapters) {
    if (!root) return { text: "", segments: [], activeSlotIds: /* @__PURE__ */ new Set() };
    const { labelById, tokenById } = resolveSwarmSlots(slots);
    const slotById = new Map((slots || []).map((slot) => [slot.id, slot]));
    const activeSlotIds = /* @__PURE__ */ new Set();
    const segments = [];
    const textParts = [];
    const pushText = /* @__PURE__ */ __name((str) => {
      if (!str) return;
      textParts.push(str);
      const prev = segments[segments.length - 1];
      if (prev && prev.type === "text") prev.text += str;
      else segments.push({ type: "text", text: str });
    }, "pushText");
    const walk = /* @__PURE__ */ __name((node) => {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) {
          pushText(child.nodeValue || "");
          continue;
        }
        if (child.nodeType !== 1) continue;
        const el = child;
        if (el.classList && el.classList.contains("am-mention-pill")) {
          const kind = el.getAttribute("data-kind") || "adapter";
          const adapterId = el.getAttribute("data-adapter") || "dsh";
          if (kind === "member") {
            const memberName = el.getAttribute("data-member-name") || "";
            const label = `@${memberName}`;
            textParts.push(label);
            segments.push({ type: "member", memberName, adapterId, label });
          } else {
            const slotId = el.getAttribute("data-slot-id") || "";
            if (slotId) activeSlotIds.add(slotId);
            const slot = slotById.get(slotId);
            const label = slotId && labelById.get(slotId) || el.querySelector?.(".am-mention-label")?.textContent || displayAdapterName(adapterId);
            const token = slotId && tokenById.get(slotId) || `@${displayAdapterName(adapterId)}`;
            const meta = slot ? buildSlotMetaSummary(slot, adapters) : "";
            textParts.push(token);
            segments.push({ type: "agent", slotId, adapterId, label, meta });
          }
          continue;
        }
        const tag = el.tagName;
        if (tag === "BR") {
          pushText("\n");
          continue;
        }
        const isBlock = tag === "DIV" || tag === "P";
        if (isBlock && textParts.length > 0 && !textParts[textParts.length - 1].endsWith("\n")) {
          pushText("\n");
        }
        walk(child);
      }
    }, "walk");
    walk(root);
    const rawText = textParts.join("").replace(/\u00a0/g, " ");
    return { text: rawText, segments, activeSlotIds };
  }
  __name(serializeEditorNode, "serializeEditorNode");
  function getCaretTriggerInfo(root) {
    if (typeof window === "undefined" || !root) return null;
    const sel = window.getSelection?.();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!root.contains(range.startContainer)) return null;
    let textNode = null;
    let offset = 0;
    if (range.startContainer.nodeType === 3) {
      textNode = range.startContainer;
      offset = range.startOffset;
    } else if (range.startContainer.nodeType === 1 && range.startOffset > 0) {
      const prev = range.startContainer.childNodes[range.startOffset - 1];
      if (prev && prev.nodeType === 3) {
        textNode = prev;
        offset = (prev.nodeValue || "").length;
      }
    }
    if (!textNode) return null;
    const beforeInNode = (textNode.nodeValue || "").slice(0, offset).replace(/\u00a0/g, " ");
    const mention = matchMentionTrigger(beforeInNode);
    if (mention) {
      return {
        kind: "mention",
        query: mention.query,
        node: textNode,
        startOffset: mention.atOffset,
        endOffset: offset
      };
    }
    const hasPills = Boolean(root.querySelector?.(".am-mention-pill"));
    if (!hasPills) {
      const fullBefore = (root.textContent || "").slice(0, offset).replace(/\u00a0/g, " ");
      if (fullBefore === beforeInNode) {
        const command = /^\/([\w:.-]*)$/.exec(beforeInNode);
        if (command) {
          return {
            kind: "command",
            query: command[1].toLowerCase(),
            node: textNode,
            startOffset: 0,
            endOffset: offset
          };
        }
      }
    }
    return null;
  }
  __name(getCaretTriggerInfo, "getCaretTriggerInfo");
  function parseMentionedMembers(text, members) {
    const source = String(text || "");
    if (!source) return [];
    const found = [];
    if (/(?:^|[^A-Za-z0-9._%+-])@(?:all|全体)(?=$|[^A-Za-z0-9_-])/i.test(source)) {
      found.push("all");
    }
    const sorted = [...members || []].sort((a, b) => b.name.length - a.name.length);
    for (const member of sorted) {
      const escaped = member.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?:^|[^A-Za-z0-9._%+-])@${escaped}(?=$|[^A-Za-z0-9_-])`, "i");
      if (re.test(source) && !found.includes(member.name)) {
        found.push(member.name);
      }
    }
    return found;
  }
  __name(parseMentionedMembers, "parseMentionedMembers");
  function sortMembersTree(members) {
    const list = Array.isArray(members) ? members : [];
    const byName = new Map(list.map((m) => [m.name, m]));
    const children = /* @__PURE__ */ new Map();
    const roots = [];
    for (const member of list) {
      if (member.spawnedBy && byName.has(member.spawnedBy)) {
        const bucket = children.get(member.spawnedBy) || [];
        bucket.push(member);
        children.set(member.spawnedBy, bucket);
      } else {
        roots.push(member);
      }
    }
    const order = /* @__PURE__ */ __name((a, b) => (a.depth || 0) - (b.depth || 0) || (a.state === "killed" ? 1 : 0) - (b.state === "killed" ? 1 : 0) || a.name.localeCompare(b.name), "order");
    roots.sort(order);
    const out = [];
    const visit = /* @__PURE__ */ __name((node) => {
      out.push(node);
      const kids = (children.get(node.name) || []).slice().sort(order);
      for (const kid of kids) visit(kid);
    }, "visit");
    for (const root of roots) visit(root);
    return out;
  }
  __name(sortMembersTree, "sortMembersTree");

  // packages/dsh-plugin-agent-mesh/ui/src/components/board.ts
  var POST_KIND_LABELS = {
    brief: "任务书",
    directive: "指令",
    handoff: "交接",
    question: "提问",
    blocker: "阻塞",
    review_request: "请求评审",
    result: "结果",
    ack: "确认",
    status_update: "进展"
  };
  function BoardAgentCapsule(props) {
    const { name, adapterId, onClick } = props;
    const isHost = !name;
    const isAll = name === "all";
    const label = isHost ? "你" : `@${name}`;
    const tag = onClick ? "button" : "span";
    return h(
      tag,
      {
        ...onClick ? { type: "button", onClick } : {},
        className: "am-board-pill",
        "data-adapter": !isHost && !isAll ? adapterId || "" : "",
        "data-role": isHost ? "host" : isAll ? "all" : "member",
        title: onClick ? `点击筛选 ${label} 的相关留言` : adapterId ? `${label} · ${displayAdapterName(adapterId)}` : label
      },
      !isHost && !isAll && adapterId ? h(AgentFace, { adapterId, size: 14 }) : null,
      h("span", null, label)
    );
  }
  __name(BoardAgentCapsule, "BoardAgentCapsule");
  function SwarmStartForm() {
    const s = useMeshStore();
    const sessions = s.sessions.filter((view) => view.session?.status !== "closed");
    const current = appCtx?.get?.("sessions")?.list?.getSnapshot?.()?.current;
    const preferred = s.coordinatorDefault(current);
    const [picked, setPicked] = React.useState("");
    const [excluded, setExcluded] = React.useState([]);
    const [draftGoal, setDraftGoal] = React.useState(null);
    const [autonomyMode, setAutonomyMode] = React.useState("autonomous");
    const pickAutonomy = /* @__PURE__ */ __name((value) => {
      if (value === "autonomous" || value === "supervised" || value === "manual_step") {
        setAutonomyMode(value);
      }
    }, "pickAutonomy");
    const [pending, setPending] = React.useState(false);
    const adapters = s.adapters.filter((adapter) => adapter.found && adapter.enabled);
    const defaultAdapterOption = adapters[0] ? `adapter:${adapters[0].id}` : "";
    const coordinatorChoice = picked || preferred || sessions[0]?.session?.id || defaultAdapterOption;
    const allowed = adapters.map((adapter) => adapter.id).filter((id) => !excluded.includes(id));
    const goal = draftGoal ?? s.lastUserPrompt(current);
    const submit = /* @__PURE__ */ __name(async () => {
      if (!coordinatorChoice || !goal.trim() || allowed.length === 0 || pending) return;
      setPending(true);
      try {
        const isNewAdapter = coordinatorChoice.startsWith("adapter:");
        const payload = isNewAdapter ? {
          coordinatorAdapterId: coordinatorChoice.slice("adapter:".length),
          ...resolveSessionCwd(appCtx, current) ? { cwd: resolveSessionCwd(appCtx, current) } : {},
          goal: goal.trim(),
          allowedAdapters: allowed,
          autonomyMode
        } : {
          coordinatorSessionId: coordinatorChoice,
          goal: goal.trim(),
          allowedAdapters: allowed,
          autonomyMode
        };
        await s.startSwarm(payload);
        setDraftGoal("");
      } catch (error) {
        s.reportServerError(error, "发起协同失败");
      } finally {
        setPending(false);
      }
    }, "submit");
    if (sessions.length === 0 && adapters.length === 0) {
      return h(
        "div",
        { className: "am-empty-card" },
        "尚未检测到可用的 Agent CLI，请先在「智能体」中检查配置。"
      );
    }
    return h(
      "div",
      { className: "am-swarm-start" },
      h(
        "label",
        { className: "am-field" },
        "协调者",
        h(
          "select",
          {
            className: "am-select",
            value: coordinatorChoice,
            title: "统筹这次协同的会话或新建 Agent",
            onChange: /* @__PURE__ */ __name((event) => setPicked(event.target.value), "onChange")
          },
          ...sessions.map(
            (view) => h(
              "option",
              { key: view.session.id, value: view.session.id },
              `${displayAdapterName(view.session.adapterId)} · ${view.session.id.slice(0, 8)}${view.session.id === preferred ? " · 当前会话" : ""}`
            )
          ),
          ...adapters.map(
            (adapter) => h(
              "option",
              { key: `adapter:${adapter.id}`, value: `adapter:${adapter.id}` },
              `新建 · ${displayAdapterName(adapter.id, adapter.title)}`
            )
          )
        )
      ),
      h(
        "label",
        { className: "am-field" },
        "自主度",
        h(
          "select",
          {
            className: "am-select",
            "data-role": "autonomy",
            value: autonomyMode,
            title: "决定成员派发是直接开工，还是先落成需要你审查的灰色提案",
            onChange: /* @__PURE__ */ __name((event) => pickAutonomy(event.target.value), "onChange")
          },
          h("option", { value: "autonomous" }, `${AUTONOMY_LABELS.autonomous}（直接开工）`),
          h("option", { value: "supervised" }, `${AUTONOMY_LABELS.supervised}（批准后启动）`),
          h("option", { value: "manual_step" }, `${AUTONOMY_LABELS.manual_step}（批准后停驻）`)
        )
      ),
      h(
        "div",
        { className: "am-field" },
        "允许参与",
        h(
          "div",
          { className: "am-ctrl-group" },
          ...adapters.map(
            (adapter) => h(
              "button",
              {
                key: adapter.id,
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(!excluded.includes(adapter.id)),
                title: `${displayAdapterName(adapter.id)} · ${adapter.command || ""}`,
                onClick: /* @__PURE__ */ __name(() => setExcluded(
                  (prev) => prev.includes(adapter.id) ? prev.filter((id) => id !== adapter.id) : [...prev, adapter.id]
                ), "onClick")
              },
              displayAdapterName(adapter.id)
            )
          )
        )
      ),
      h(
        "label",
        { className: "am-field" },
        "目标",
        h("textarea", {
          className: "am-input am-swarm-goal",
          rows: 3,
          value: goal,
          placeholder: "这次协同要完成什么",
          onChange: /* @__PURE__ */ __name((event) => setDraftGoal(event.target.value), "onChange")
        })
      ),
      h(
        "div",
        { className: "am-footer-bar" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn primary",
            disabled: !coordinatorChoice || !goal.trim() || allowed.length === 0 || Boolean(pending),
            title: "默认允许成员在各自工作区内读写文件与执行命令",
            onClick: /* @__PURE__ */ __name(() => void submit(), "onClick")
          },
          pending ? "发起中…" : "发起协同"
        )
      )
    );
  }
  __name(SwarmStartForm, "SwarmStartForm");

  // packages/dsh-plugin-agent-mesh/ui/src/components/common.ts
  function StatusPill(props) {
    const tone = props.tone || STATUS_TONES[props.status || ""] || "muted";
    const label = props.label || STATUS_LABELS[props.status || ""] || String(props.status || "");
    return h(
      "span",
      { className: `am-pill ${tone}`, title: props.title || label },
      h("span", { className: `am-dot ${tone}` }),
      props.dotOnly ? null : label
    );
  }
  __name(StatusPill, "StatusPill");
  function NoticeRows(props) {
    const list = props.notices || [];
    if (list.length === 0) return null;
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "4px" } },
      ...list.map(
        (notice) => h(
          "div",
          {
            key: notice.id,
            className: "am-notice-row",
            "data-severity": notice.severity || "info"
          },
          h(
            "div",
            { className: "am-notice-body" },
            h("strong", null, notice.title),
            notice.description ? h("div", null, notice.description) : null
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-chip-x",
              title: "忽略",
              onClick: /* @__PURE__ */ __name(() => props.onDismiss(notice.id), "onClick")
            },
            "×"
          )
        )
      )
    );
  }
  __name(NoticeRows, "NoticeRows");
  function UsageMeter(props) {
    const fmt = /* @__PURE__ */ __name((value) => {
      const count = Number(value) || 0;
      return count >= 1e3 ? `${(count / 1e3).toFixed(count >= 1e5 ? 0 : 1)}k` : String(count);
    }, "fmt");
    const usage = props.usage;
    const totals = props.totals;
    const stats = props.stats;
    const totalText = totals ? ` · 累计 ${fmt(totals.totalTokens)} tokens（入 ${fmt(totals.inputTokens)} / 出 ${fmt(totals.outputTokens)}）` : "";
    if (usage && usage.size > 0) {
      const pct = Math.min(100, Math.round(usage.used / usage.size * 100));
      return h(
        "span",
        {
          className: "am-meter",
          title: `上下文 ${usage.used} / ${usage.size} tokens${usage.cost ? ` · ${usage.cost.amount} ${usage.cost.currency}` : ""}${totalText}`
        },
        h(
          "span",
          { className: "am-meter-bar" },
          h("span", { className: "am-meter-fill", style: { width: `${pct}%` } })
        ),
        h("span", null, `${fmt(usage.used)} / ${fmt(usage.size)}`)
      );
    }
    const parts = [];
    if (stats?.turns) parts.push(`${stats.turns} 轮`);
    if (stats?.sentChars) parts.push(`发 ${fmt(stats.sentChars)} 字`);
    if (stats?.recvChars) parts.push(`收 ${fmt(stats.recvChars)} 字`);
    if (parts.length === 0 && !totals) return null;
    return h(
      "span",
      { className: "am-meter", title: `该 Agent 未上报上下文用量${totalText}` },
      h("span", null, parts.length ? `用量未上报 · ${parts.join(" · ")}` : "用量未上报")
    );
  }
  __name(UsageMeter, "UsageMeter");
  function useDismissPopover(open, setOpen, wrapRef) {
    React.useEffect(() => {
      if (!open) return void 0;
      const onDoc = /* @__PURE__ */ __name((event) => {
        if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
      }, "onDoc");
      const onKey = /* @__PURE__ */ __name((event) => {
        if (event.key === "Escape") setOpen(false);
      }, "onKey");
      document.addEventListener("mousedown", onDoc);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("mousedown", onDoc);
        document.removeEventListener("keydown", onKey);
      };
    }, [open]);
  }
  __name(useDismissPopover, "useDismissPopover");
  var shorten = /* @__PURE__ */ __name((value, max) => {
    const text = String(value ?? "");
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }, "shorten");
  function ErrorRow() {
    const lastError = useMeshStore((s) => s.lastError);
    if (!lastError) return null;
    return h(
      "div",
      { className: "am-error-inline", role: "alert" },
      lastError,
      h(
        "button",
        { type: "button", className: "am-chip-x", title: "关闭", onClick: /* @__PURE__ */ __name(() => store.setError(""), "onClick") },
        "×"
      )
    );
  }
  __name(ErrorRow, "ErrorRow");

  // packages/dsh-plugin-agent-mesh/ui/src/components/switches.ts
  function WorktreeToggle(props) {
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    const on = props.mode === "worktree";
    useDismissPopover(open, setOpen, wrapRef);
    const options = [
      {
        id: "inherit",
        title: "当前目录",
        desc: "直接在当前工作区读写文件，不新建分支",
        icon: h(FolderIcon, { size: 14 })
      },
      {
        id: "worktree",
        title: "独立工作树",
        desc: "创建隔离 Git 分支与工作树，完成后可 Diff / 合并",
        icon: h(BranchIcon, { size: 14 })
      }
    ];
    return h(
      "div",
      { className: "am-switch-wrap", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          "data-on": String(on),
          title: on ? "新会话使用独立 Git 工作树（仅作用于当前会话，不改变 Swarm 成员）" : "新会话直接使用当前目录（仅作用于当前会话，不改变 Swarm 成员）",
          onClick: /* @__PURE__ */ __name(() => setOpen((v) => !v), "onClick")
        },
        on ? h(BranchIcon, { size: 14 }) : h(FolderIcon, { size: 14 }),
        h("span", null, on ? "独立工作树" : "当前目录"),
        h("span", { className: "am-switch-caret" }, open ? "▴" : "▾")
      ),
      open ? h(
        "div",
        { className: "am-cfg-card", "data-open": props.openDirection || "up", role: "menu" },
        ...options.map(
          (opt) => h(
            "button",
            {
              key: opt.id,
              type: "button",
              role: "menuitem",
              className: "am-cfg-opt",
              "data-active": String((props.mode || "inherit") === opt.id),
              "data-value": opt.id,
              onClick: /* @__PURE__ */ __name(() => {
                setOpen(false);
                props.onChange(opt.id);
              }, "onClick")
            },
            h("span", { className: "am-cfg-opt-icon" }, opt.icon),
            h(
              "span",
              { className: "am-cfg-opt-body" },
              h("span", { className: "am-cfg-opt-title" }, opt.title),
              h("span", { className: "am-cfg-opt-desc" }, opt.desc)
            ),
            (props.mode || "inherit") === opt.id ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
          )
        )
      ) : null
    );
  }
  __name(WorktreeToggle, "WorktreeToggle");
  function ModelConfigSwitch(props) {
    const {
      caps,
      isProbing,
      currentModelId,
      currentEffortId,
      currentModeId,
      onModelChange,
      onEffortChange,
      onModeChange
    } = props;
    const [open, setOpen] = React.useState(false);
    const [view, setView] = React.useState("root");
    const wrapRef = React.useRef(null);
    useDismissPopover(open, setOpen, wrapRef);
    const hasModels = Boolean(caps?.models && caps.models.options.length > 0);
    const hasEfforts = Boolean(caps?.efforts && caps.efforts.options.length > 0);
    const hasModes = Boolean(caps?.modes && caps.modes.options.length > 0);
    if (!hasModels && !hasEfforts && !hasModes) {
      return isProbing ? h("span", { className: "am-notice" }, "读取模型中…") : null;
    }
    const activeModelOpt = hasModels ? caps.models.options.find((o) => o.id === currentModelId) || caps.models.options[0] : null;
    const activeEffortOpt = hasEfforts ? caps.efforts.options.find((o) => o.id === currentEffortId) || caps.efforts.options[0] : null;
    const activeModeOpt = hasModes ? caps.modes.options.find((o) => o.id === currentModeId) || caps.modes.options[0] : null;
    const modelLabel = activeModelOpt ? activeModelOpt.label || activeModelOpt.id : "默认模型";
    const effortLabel = activeEffortOpt ? localizeOption(EFFORT_LABELS, activeEffortOpt.id, activeEffortOpt.label) : "";
    const modeLabel = activeModeOpt ? localizeOption(MODE_LABELS, activeModeOpt.id, activeModeOpt.label) : "";
    const toggleOpen = /* @__PURE__ */ __name(() => {
      setOpen((prev) => {
        if (!prev) setView("root");
        return !prev;
      });
    }, "toggleOpen");
    const renderModelOptions = /* @__PURE__ */ __name(() => {
      const grouped = /* @__PURE__ */ new Map();
      const ungrouped = [];
      for (const opt of caps.models.options) {
        if (opt.group) {
          if (!grouped.has(opt.group)) grouped.set(opt.group, []);
          grouped.get(opt.group).push(opt);
        } else {
          ungrouped.push(opt);
        }
      }
      const renderItem = /* @__PURE__ */ __name((opt) => h(
        "button",
        {
          key: opt.id,
          type: "button",
          role: "menuitem",
          className: "am-cfg-opt",
          "data-active": String(opt.id === (activeModelOpt?.id || "")),
          "data-value": opt.id,
          onClick: /* @__PURE__ */ __name(() => {
            setOpen(false);
            setView("root");
            onModelChange(opt.id);
          }, "onClick")
        },
        h(
          "span",
          { className: "am-cfg-opt-body" },
          h("span", { className: "am-cfg-opt-title" }, opt.label || opt.id),
          opt.description ? h("span", { className: "am-cfg-opt-desc" }, opt.description) : null
        ),
        opt.id === (activeModelOpt?.id || "") ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
      ), "renderItem");
      const rows = ungrouped.map(renderItem);
      for (const [groupName, items] of grouped.entries()) {
        rows.push(h("div", { key: `g:${groupName}`, className: "am-cfg-group" }, groupName));
        for (const item of items) rows.push(renderItem(item));
      }
      return rows;
    }, "renderModelOptions");
    return h(
      "div",
      { className: "am-switch-wrap", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          title: "模型与推理设置（仅作用于当前会话，不改变 Swarm 成员）",
          onClick: toggleOpen
        },
        h("span", null, hasModels ? shorten(modelLabel, 24) : hasModes ? modeLabel : "配置"),
        hasEfforts && effortLabel ? h("span", { className: "am-cfg-trigger-effort" }, effortLabel) : null,
        h("span", { className: "am-switch-caret" }, open ? "▾" : "⌃")
      ),
      open ? h(
        "div",
        { className: "am-cfg-card", role: "menu", "aria-label": "模型与推理设置" },
        view === "root" ? h(
          React.Fragment,
          null,
          hasModels ? h(
            "button",
            {
              type: "button",
              className: "am-cfg-row",
              onClick: /* @__PURE__ */ __name(() => setView("model"), "onClick")
            },
            h("span", null, "模型"),
            h(
              "span",
              { className: "am-cfg-val" },
              h("span", null, modelLabel),
              h("span", { "aria-hidden": true }, "›")
            )
          ) : null,
          hasEfforts ? h(
            "button",
            {
              type: "button",
              className: "am-cfg-row",
              onClick: /* @__PURE__ */ __name(() => setView("effort"), "onClick")
            },
            h("span", null, "推理等级"),
            h(
              "span",
              { className: "am-cfg-val" },
              h("span", null, effortLabel),
              h("span", { "aria-hidden": true }, "›")
            )
          ) : null,
          hasModes ? h(
            "button",
            {
              type: "button",
              className: "am-cfg-row",
              onClick: /* @__PURE__ */ __name(() => setView("mode"), "onClick")
            },
            h("span", null, "运行模式"),
            h(
              "span",
              { className: "am-cfg-val" },
              h("span", null, modeLabel),
              h("span", { "aria-hidden": true }, "›")
            )
          ) : null
        ) : null,
        view === "model" && hasModels ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-cfg-subhead" },
            h(
              "button",
              { type: "button", className: "am-cfg-back", onClick: /* @__PURE__ */ __name(() => setView("root"), "onClick") },
              "‹"
            ),
            h("span", null, "选择模型")
          ),
          h("div", { className: "am-cfg-list" }, ...renderModelOptions())
        ) : null,
        view === "effort" && hasEfforts ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-cfg-subhead" },
            h(
              "button",
              { type: "button", className: "am-cfg-back", onClick: /* @__PURE__ */ __name(() => setView("root"), "onClick") },
              "‹"
            ),
            h("span", null, "推理等级")
          ),
          h(
            "div",
            { className: "am-cfg-list" },
            ...caps.efforts.options.map(
              (opt) => h(
                "button",
                {
                  key: opt.id,
                  type: "button",
                  role: "menuitem",
                  className: "am-cfg-opt",
                  "data-active": String(opt.id === (activeEffortOpt?.id || "")),
                  "data-value": opt.id,
                  onClick: /* @__PURE__ */ __name(() => {
                    setOpen(false);
                    setView("root");
                    onEffortChange(opt.id);
                  }, "onClick")
                },
                h(
                  "span",
                  { className: "am-cfg-opt-body" },
                  h(
                    "span",
                    { className: "am-cfg-opt-title" },
                    localizeOption(EFFORT_LABELS, opt.id, opt.label)
                  ),
                  opt.description ? h("span", { className: "am-cfg-opt-desc" }, opt.description) : null
                ),
                opt.id === (activeEffortOpt?.id || "") ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
              )
            )
          )
        ) : null,
        view === "mode" && hasModes ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-cfg-subhead" },
            h(
              "button",
              { type: "button", className: "am-cfg-back", onClick: /* @__PURE__ */ __name(() => setView("root"), "onClick") },
              "‹"
            ),
            h("span", null, "运行模式")
          ),
          h(
            "div",
            { className: "am-cfg-list" },
            ...caps.modes.options.map(
              (m) => h(
                "button",
                {
                  key: m.id,
                  type: "button",
                  role: "menuitem",
                  className: "am-cfg-opt",
                  "data-active": String(m.id === (activeModeOpt?.id || "")),
                  "data-value": m.id,
                  onClick: /* @__PURE__ */ __name(() => {
                    setOpen(false);
                    setView("root");
                    onModeChange(m.id);
                  }, "onClick")
                },
                h(
                  "span",
                  { className: "am-cfg-opt-body" },
                  h(
                    "span",
                    { className: "am-cfg-opt-title" },
                    localizeOption(MODE_LABELS, m.id, m.label)
                  ),
                  m.description ? h("span", { className: "am-cfg-opt-desc" }, m.description) : null
                ),
                m.id === (activeModeOpt?.id || "") ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
              )
            )
          )
        ) : null
      ) : null
    );
  }
  __name(ModelConfigSwitch, "ModelConfigSwitch");
  function PermissionSwitch(props) {
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    useDismissPopover(open, setOpen, wrapRef);
    const current = PERMISSION_POLICY_OPTIONS.find((p) => p.id === props.value) || PERMISSION_POLICY_OPTIONS[1];
    return h(
      "div",
      { className: "am-switch-wrap", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          "data-permission": current.id,
          title: `工具执行权限：${current.label}（仅作用于当前会话，不改变 Swarm 成员）`,
          onClick: /* @__PURE__ */ __name(() => setOpen((v) => !v), "onClick")
        },
        h(ShieldIcon, { size: 14 }),
        h("span", null, current.shortLabel),
        h("span", { className: "am-switch-caret" }, open ? "▴" : "▾")
      ),
      open ? h(
        "div",
        { className: "am-cfg-card", role: "menu", "aria-label": "工具执行权限" },
        ...PERMISSION_POLICY_OPTIONS.map(
          (p) => h(
            "button",
            {
              key: p.id,
              type: "button",
              role: "menuitem",
              className: "am-cfg-opt",
              "data-active": String(p.id === current.id),
              "data-value": p.id,
              onClick: /* @__PURE__ */ __name(() => {
                setOpen(false);
                props.onChange(p.id);
              }, "onClick")
            },
            h(
              "span",
              { className: "am-cfg-opt-body" },
              h("span", { className: "am-cfg-opt-title" }, p.label),
              p.desc ? h("span", { className: "am-cfg-opt-desc" }, p.desc) : null
            ),
            p.id === current.id ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
          )
        )
      ) : null
    );
  }
  __name(PermissionSwitch, "PermissionSwitch");
  function AgentSwitch(props) {
    const adapters = useMeshStore((s) => s.adapters);
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    const external = adapters.filter((a) => a.found && a.enabled && a.id !== "dsh");
    const current = props.current || "dsh";
    React.useEffect(() => {
      if (!open) return void 0;
      const onDoc = /* @__PURE__ */ __name((event) => {
        if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
      }, "onDoc");
      const onKey = /* @__PURE__ */ __name((event) => {
        if (event.key === "Escape") setOpen(false);
      }, "onKey");
      document.addEventListener("mousedown", onDoc);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("mousedown", onDoc);
        document.removeEventListener("keydown", onKey);
      };
    }, [open]);
    if (external.length === 0) return null;
    const options = [
      { id: "dsh", title: displayAdapterName("dsh") },
      ...external.map((a) => ({ id: a.id, title: displayAdapterName(a.id, a.title) }))
    ];
    return h(
      "div",
      { className: "am-switch-wrap", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-switch",
          title: "切换对话的 Agent",
          onClick: /* @__PURE__ */ __name(() => setOpen((v) => !v), "onClick")
        },
        h(AgentFace, { adapterId: current, size: 16 }),
        h("span", null, displayAdapterName(current)),
        h("span", { className: "am-switch-caret" }, "▾")
      ),
      open ? h(
        "div",
        { className: "am-menu", "data-open": props.openDirection || "up", role: "menu" },
        ...options.map(
          (opt) => h(
            "button",
            {
              key: opt.id,
              type: "button",
              role: "menuitem",
              className: "am-menu-item",
              "data-active": String(current === opt.id),
              onClick: /* @__PURE__ */ __name(() => {
                setOpen(false);
                props.onPick(opt.id, wrapRef.current);
              }, "onClick")
            },
            h(AgentFace, { adapterId: opt.id, size: 18 }),
            h("span", { className: "am-menu-label" }, opt.title),
            current === opt.id ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
          )
        ),
        props.onEnd ? h(
          React.Fragment,
          null,
          h("div", { className: "am-menu-sep" }),
          h(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "am-menu-item am-menu-danger",
              title: "关闭外部进程并清理工作树",
              onClick: /* @__PURE__ */ __name(() => {
                setOpen(false);
                props.onEnd();
              }, "onClick")
            },
            h("span", { className: "am-menu-label" }, "结束外部会话")
          )
        ) : null
      ) : null
    );
  }
  __name(AgentSwitch, "AgentSwitch");

  // packages/dsh-plugin-agent-mesh/ui/src/turn-timer.ts
  var MAX_TRACKED_TURNS = 400;
  var startedAtByTurn = /* @__PURE__ */ new Map();
  var durationByTurn = /* @__PURE__ */ new Map();
  function timerKey(scope, turnKey) {
    return `${scope}\0${turnKey}`;
  }
  __name(timerKey, "timerKey");
  function remember(map, key, value) {
    map.delete(key);
    map.set(key, value);
    if (map.size <= MAX_TRACKED_TURNS) return;
    const oldest = map.keys().next();
    if (!oldest.done) map.delete(oldest.value);
  }
  __name(remember, "remember");
  function noteTurnActive(scope, turnKey, now = Date.now()) {
    const key = timerKey(scope, turnKey);
    const existing = startedAtByTurn.get(key);
    if (existing !== void 0) return existing;
    remember(startedAtByTurn, key, now);
    return now;
  }
  __name(noteTurnActive, "noteTurnActive");
  function noteTurnFinished(scope, turnKey, now = Date.now()) {
    const key = timerKey(scope, turnKey);
    const start = startedAtByTurn.get(key);
    if (start === void 0) return void 0;
    startedAtByTurn.delete(key);
    const elapsed = Math.max(0, now - start);
    if (elapsed > 0) remember(durationByTurn, key, elapsed);
    return elapsed;
  }
  __name(noteTurnFinished, "noteTurnFinished");
  function turnStartedAt(scope, turnKey) {
    return startedAtByTurn.get(timerKey(scope, turnKey));
  }
  __name(turnStartedAt, "turnStartedAt");
  function measuredTurnDuration(scope, turnKey) {
    return durationByTurn.get(timerKey(scope, turnKey));
  }
  __name(measuredTurnDuration, "measuredTurnDuration");
  function resetTurnTimers() {
    startedAtByTurn.clear();
    durationByTurn.clear();
  }
  __name(resetTurnTimers, "resetTurnTimers");
  var turnTimers = {
    reset: resetTurnTimers,
    noteActive: noteTurnActive,
    noteFinished: noteTurnFinished,
    startedAt: turnStartedAt,
    duration: measuredTurnDuration
  };

  // packages/dsh-plugin-agent-mesh/ui/src/markdown.ts
  var MARKDOWN_CACHE_MAX = 512;
  var markdownBlocksCache = /* @__PURE__ */ new Map();
  function tokenizeInline(text) {
    const tokens = [];
    const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
    let last = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) tokens.push(text.slice(last, match.index));
      const token = match[0];
      if (token.startsWith("`")) {
        tokens.push({ t: "code", v: token.slice(1, -1) });
      } else if (token.startsWith("**")) {
        tokens.push({ t: "bold", v: token.slice(2, -2) });
      } else {
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
        tokens.push({ t: "link", v: link[1], href: link[2] });
      }
      last = match.index + token.length;
    }
    if (last < text.length) tokens.push(text.slice(last));
    return tokens;
  }
  __name(tokenizeInline, "tokenizeInline");
  function parseMarkdownBlocks(rawText, keyOffset = 0) {
    const key = String(rawText || "").replace(/\n+$/, "");
    const cacheKey = `${keyOffset}\0${key}`;
    const hit = markdownBlocksCache.get(cacheKey);
    if (hit) {
      markdownBlocksCache.delete(cacheKey);
      markdownBlocksCache.set(cacheKey, hit);
      return hit;
    }
    const parsed = [];
    const lines = key.split("\n");
    let buffer = [];
    let fence = null;
    let fenceLines = [];
    const flushParagraph = /* @__PURE__ */ __name((keyPrefix) => {
      if (buffer.length === 0) return;
      while (buffer.length > 0 && buffer[buffer.length - 1] === "") buffer.pop();
      if (buffer.length === 0) return;
      const paragraphs = buffer.join("\n").split(/\n{2,}/);
      for (const [pIndex, para] of paragraphs.entries()) {
        if (para.length === 0) continue;
        const pieces = para.split("\n");
        let firstLine = 0;
        while (firstLine < pieces.length && pieces[firstLine].length === 0) firstLine += 1;
        if (firstLine === pieces.length) continue;
        parsed.push({
          type: "para",
          key: `${keyPrefix}-p${pIndex}`,
          lines: pieces.slice(firstLine).map((piece) => tokenizeInline(piece))
        });
      }
      buffer = [];
    }, "flushParagraph");
    for (const [lineIndex, line] of lines.entries()) {
      const fenceMatch = /^\s*```(\w*)\s*$/.exec(line);
      if (fenceMatch) {
        if (fence === null) {
          flushParagraph(`b${lineIndex}`);
          fence = fenceMatch[1] || "";
          fenceLines = [];
        } else {
          parsed.push({ type: "code", key: `code-${lineIndex}`, code: fenceLines.join("\n") });
          fence = null;
          fenceLines = [];
        }
        continue;
      }
      if (fence !== null) {
        fenceLines.push(line);
        continue;
      }
      buffer.push(line);
    }
    if (fence !== null) {
      parsed.push({ type: "code", key: "code-open", code: fenceLines.join("\n") });
    }
    flushParagraph("tail");
    parsed.forEach((block, index) => {
      block.key = `md-${keyOffset + index}`;
    });
    markdownBlocksCache.set(cacheKey, parsed);
    if (markdownBlocksCache.size > MARKDOWN_CACHE_MAX) {
      const oldest = markdownBlocksCache.keys().next();
      if (!oldest.done) markdownBlocksCache.delete(oldest.value);
    }
    return parsed;
  }
  __name(parseMarkdownBlocks, "parseMarkdownBlocks");
  function lastSafeEnd(text, from) {
    let fence = null;
    let safe = from;
    let lineStart = from;
    for (; ; ) {
      const newline = text.indexOf("\n", lineStart);
      if (newline < 0) break;
      const line = text.slice(lineStart, newline);
      const fenceMatch = /^\s*```(\w*)\s*$/.exec(line);
      if (fenceMatch) {
        if (fence === null) {
          fence = fenceMatch[1] || "";
        } else {
          fence = null;
          safe = newline + 1;
        }
      } else if (fence === null && line.length === 0) {
        safe = newline + 1;
      }
      lineStart = newline + 1;
    }
    return safe;
  }
  __name(lastSafeEnd, "lastSafeEnd");
  function parseMarkdownProgress(text, previous) {
    const raw = String(text ?? "");
    if (previous && raw.startsWith(previous.text)) {
      let safeEnd2 = previous.safeEnd;
      let stable2 = previous.stable;
      const grownTo = lastSafeEnd(raw, safeEnd2);
      if (grownTo > safeEnd2) {
        stable2 = stable2.concat(parseMarkdownBlocks(raw.slice(safeEnd2, grownTo), stable2.length));
        safeEnd2 = grownTo;
      }
      const tail2 = parseMarkdownBlocks(raw.slice(safeEnd2), stable2.length);
      return { text: raw, safeEnd: safeEnd2, stable: stable2, blocks: stable2.concat(tail2) };
    }
    const safeEnd = lastSafeEnd(raw, 0);
    const stable = safeEnd > 0 ? parseMarkdownBlocks(raw.slice(0, safeEnd), 0) : [];
    const tail = parseMarkdownBlocks(raw.slice(safeEnd), stable.length);
    return { text: raw, safeEnd, stable, blocks: stable.concat(tail) };
  }
  __name(parseMarkdownProgress, "parseMarkdownProgress");
  function renderTokens(tokens, keyPrefix) {
    return tokens.map((tok, index) => {
      if (typeof tok === "string") return tok;
      if (tok.t === "code") return h("code", { key: `${keyPrefix}-${index}` }, tok.v);
      if (tok.t === "bold") return h("strong", { key: `${keyPrefix}-${index}` }, tok.v);
      return h(
        "a",
        { key: `${keyPrefix}-${index}`, href: tok.href, target: "_blank", rel: "noreferrer" },
        tok.v
      );
    });
  }
  __name(renderTokens, "renderTokens");
  function CopyCodeButton(props) {
    const [copied, setCopied] = React.useState(false);
    const copy = /* @__PURE__ */ __name(() => {
      try {
        navigator?.clipboard?.writeText?.(props.code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      } catch {
      }
    }, "copy");
    return h(
      "button",
      { type: "button", className: "am-code-copy", title: "复制代码", onClick: copy },
      copied ? "已复制" : "复制"
    );
  }
  __name(CopyCodeButton, "CopyCodeButton");
  function streamCaret(key) {
    return h("span", { key, className: "am-stream-caret", "aria-hidden": "true" });
  }
  __name(streamCaret, "streamCaret");
  var MarkdownBlockInner = /* @__PURE__ */ __name(function MarkdownBlock(props) {
    const block = props.block;
    if (block.type === "code") {
      return h(
        "div",
        { className: "am-code-wrap" },
        h("pre", null, h("code", null, block.code, props.caret ? streamCaret("stream-caret") : null)),
        h(CopyCodeButton, { code: block.code })
      );
    }
    return h(
      "p",
      null,
      ...block.lines.map(
        (lineTokens, lineIndex) => lineIndex === 0 ? renderTokens(lineTokens, `${block.key}-${lineIndex}`) : h(
          React.Fragment,
          { key: `${block.key}-${lineIndex}` },
          h("br"),
          ...renderTokens(lineTokens, `${block.key}-${lineIndex}`)
        )
      ),
      props.caret ? streamCaret("stream-caret") : null
    );
  }, "MarkdownBlock");
  var markdownBlockMemo = null;
  function getMarkdownBlock() {
    return markdownBlockMemo ??= memoComponent(MarkdownBlockInner);
  }
  __name(getMarkdownBlock, "getMarkdownBlock");
  var MarkdownInner = /* @__PURE__ */ __name(function Markdown(props) {
    const progressRef = React.useRef(null);
    const progress = parseMarkdownProgress(props.text, progressRef.current);
    progressRef.current = progress;
    if (progress.blocks.length === 0 && props.streaming) {
      return h("div", { className: "am-md" }, h("p", null, streamCaret("stream-caret")));
    }
    const lastIndex = progress.blocks.length - 1;
    return h(
      "div",
      { className: "am-md" },
      ...progress.blocks.map(
        (block, index) => h(getMarkdownBlock(), {
          key: block.key,
          block,
          caret: Boolean(props.streaming) && index === lastIndex
        })
      )
    );
  }, "Markdown");
  var markdownMemo = null;
  function getMarkdown() {
    return markdownMemo ??= memoComponent(MarkdownInner);
  }
  __name(getMarkdown, "getMarkdown");
  var ThoughtBlockInner = /* @__PURE__ */ __name(function ThoughtBlock(props) {
    const [open, setOpen] = React.useState(Boolean(props.defaultOpen));
    return h(
      "div",
      { className: "am-think" },
      h(
        "button",
        { type: "button", className: "am-think-toggle", onClick: /* @__PURE__ */ __name(() => setOpen((v) => !v), "onClick") },
        open ? "▾ 收起思考过程" : "▸ 已思考"
      ),
      open ? h("div", { className: "am-think-body" }, props.text) : null
    );
  }, "ThoughtBlock");
  var thoughtMemo = null;
  function getThoughtBlock() {
    return thoughtMemo ??= memoComponent(ThoughtBlockInner);
  }
  __name(getThoughtBlock, "getThoughtBlock");

  // packages/dsh-plugin-agent-mesh/ui/src/prompt.ts
  var uid = /* @__PURE__ */ __name(() => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, "uid");
  var MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
  var TEXT_LIKE = /\.(txt|md|markdown|json|jsonc|ya?ml|toml|ini|cfg|conf|csv|tsv|log|xml|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|sql|graphql|env)$/i;
  function shortPath(value) {
    const parts = String(value || "").replace(/\\/g, "/").split("/").filter(Boolean);
    return parts.length <= 2 ? String(value || "") : `…/${parts.slice(-2).join("/")}`;
  }
  __name(shortPath, "shortPath");
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
      reader.onload = () => {
        const result = String(reader.result || "");
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.readAsDataURL(file);
    });
  }
  __name(readFileAsBase64, "readFileAsBase64");
  function hostPathFor(file) {
    try {
      const bridge = globalThis.__DSH_HOST_PATHS__;
      const path = bridge?.pathFor?.(file);
      return typeof path === "string" && path ? path : "";
    } catch (error) {
      console.warn("[agent-mesh] host path lookup failed:", error);
      return "";
    }
  }
  __name(hostPathFor, "hostPathFor");
  function toFileUri(filePath) {
    const normalized = String(filePath).replace(/\\/g, "/");
    return `file://${encodeURI(normalized.startsWith("/") ? normalized : `/${normalized}`)}`;
  }
  __name(toFileUri, "toFileUri");
  function relativeMention(filePath, cwd) {
    const norm = /* @__PURE__ */ __name((value) => String(value || "").replace(/\\/g, "/").replace(/\/+$/, ""), "norm");
    const target = norm(filePath);
    const root = norm(cwd);
    if (root && target.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
      return target.slice(root.length + 1);
    }
    return target;
  }
  __name(relativeMention, "relativeMention");
  function formatMention(relPath) {
    return /\s/.test(relPath) ? `@"${relPath}"` : `@${relPath}`;
  }
  __name(formatMention, "formatMention");
  async function searchProjectFiles(cwd, query) {
    if (!cwd) return [];
    try {
      const params = new URLSearchParams({ cwd, q: query || "", limit: "20" });
      const data = await apiJson(`/agent-mesh/api/files?${params.toString()}`);
      return Array.isArray(data.files) ? data.files : [];
    } catch (error) {
      store.reportError(error, "搜索项目文件失败");
      return [];
    }
  }
  __name(searchProjectFiles, "searchProjectFiles");
  function buildPromptContent(attachments, promptCaps) {
    const blocks = [];
    const mentions = [];
    for (const item of attachments) {
      if (item.kind === "image") {
        if (promptCaps && promptCaps.image !== true) {
          return { error: "该 Agent 未声明支持图片（promptCapabilities.image ≠ true），请移除图片后再发送。" };
        }
        blocks.push({ type: "image", data: item.data, mimeType: item.mimeType });
        continue;
      }
      if (item.path) {
        blocks.push({
          type: "resource_link",
          uri: toFileUri(item.path),
          name: item.name,
          ...item.mimeType ? { mimeType: item.mimeType } : {},
          ...item.size ? { size: item.size } : {}
        });
        mentions.push(formatMention(relativeMention(item.path, item.cwd || "")));
        continue;
      }
      if (item.text !== void 0 && (!promptCaps || promptCaps.embeddedContext === true)) {
        blocks.push({
          type: "resource",
          resource: {
            uri: item.uri,
            ...item.mimeType ? { mimeType: item.mimeType } : {},
            text: item.text
          }
        });
        continue;
      }
      return {
        error: `无法附加「${item.name}」：浏览器端没有本机路径，且该 Agent 未声明支持内嵌上下文。请改用 @ 引用项目内文件。`
      };
    }
    return { blocks, mentions };
  }
  __name(buildPromptContent, "buildPromptContent");
  function describeToolContent(content) {
    if (!Array.isArray(content) || content.length === 0) return null;
    const summaries = [];
    const parts = [];
    for (const item of content) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "diff") {
        const oldText = typeof item.oldText === "string" ? item.oldText : "";
        const newText = typeof item.newText === "string" ? item.newText : "";
        const delta = newText.split("\n").length - (oldText ? oldText.split("\n").length : 0);
        summaries.push(`${shortPath(item.path)} ${oldText ? `${delta >= 0 ? "+" : ""}${delta} 行` : "新文件"}`);
        parts.push(`--- ${item.path}
${newText.slice(0, 4e3)}`);
      } else if (item.type === "content" && item.content?.type === "text") {
        summaries.push("输出");
        parts.push(String(item.content.text || "").slice(0, 4e3));
      } else if (item.type === "terminal") {
        summaries.push(`终端 ${item.terminalId}`);
      }
    }
    if (summaries.length === 0) return null;
    return { summary: summaries.join(" · "), body: parts.join("\n\n") || "(无文本内容)" };
  }
  __name(describeToolContent, "describeToolContent");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-wrappers.ts
  var SYSTEM_WRAPPER_TAGS = [
    "swarm_protocol",
    "swarm_charter",
    "swarm_board_delta",
    "swarm_board_pointer",
    "protocol_supplement",
    "role_instructions",
    "review_contract",
    "rollover_handoff"
  ];
  function wrapperPattern() {
    return new RegExp(
      "<(" + SYSTEM_WRAPPER_TAGS.join("|") + ")(\\s[^>]*)?>([\\s\\S]*?)<\\/\\1>",
      "g"
    );
  }
  __name(wrapperPattern, "wrapperPattern");
  function splitSystemWrappers(text) {
    const source = String(text ?? "");
    const segments = [];
    const pushText = /* @__PURE__ */ __name((value) => {
      const trimmed = value.trim();
      if (trimmed) segments.push({ kind: "text", text: trimmed });
    }, "pushText");
    let last = 0;
    for (const match of source.matchAll(wrapperPattern())) {
      const index = match.index ?? 0;
      pushText(source.slice(last, index));
      const raw = match[0];
      const tag = match[1];
      segments.push({
        kind: "wrapper",
        tag,
        attrs: match[2] ?? "",
        body: match[3] ?? "",
        raw
      });
      last = index + raw.length;
    }
    pushText(source.slice(last));
    return segments;
  }
  __name(splitSystemWrappers, "splitSystemWrappers");
  var SYSTEM_WRAPPER_LABELS = {
    swarm_protocol: "协作协议",
    swarm_charter: "共享契约",
    swarm_board_delta: "看板增量",
    swarm_board_pointer: "看板指针",
    protocol_supplement: "协议补充",
    role_instructions: "角色说明",
    review_contract: "评审契约",
    rollover_handoff: "会话交接"
  };
  function systemWrapperLabel(tag) {
    return SYSTEM_WRAPPER_LABELS[tag] || tag;
  }
  __name(systemWrapperLabel, "systemWrapperLabel");
  function attributeValue(attrs, name) {
    const match = new RegExp("\\b" + name + '="([^"]*)"').exec(attrs);
    return match?.[1] || "";
  }
  __name(attributeValue, "attributeValue");
  function summarizeSystemWrapper(tag, attrs, body) {
    const label = systemWrapperLabel(tag);
    const subject = attributeValue(attrs, "name") || attributeValue(attrs, "member") || attributeValue(attrs, "role");
    const range = tag === "swarm_board_delta" ? ` #${attributeValue(attrs, "from_seq")}-#${attributeValue(attrs, "to_seq")}` : "";
    const lines = body.split("\n").filter((line) => line.trim().length > 0).length;
    return `${label}${subject ? ` · ${subject}` : ""}${range} · ${lines} 行`;
  }
  __name(summarizeSystemWrapper, "summarizeSystemWrapper");
  function SystemWrapperCard(props) {
    const [open, setOpen] = React.useState(false);
    const label = systemWrapperLabel(props.tag);
    return h(
      "div",
      {
        className: "am-sys-wrap",
        "data-tag": props.tag,
        "data-open": String(open),
        "data-role": "system-wrapper"
      },
      h(
        "div",
        { className: "am-sys-wrap-head" },
        h(
          "button",
          {
            type: "button",
            className: "am-sys-wrap-toggle",
            "aria-expanded": String(open),
            title: open ? "收起系统包装原文" : "展开系统包装原文（只读展示，不改动原始数据）",
            onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick")
          },
          h("span", { className: "am-sys-wrap-caret" }, open ? "▾" : "▸"),
          h("span", { className: "am-sys-wrap-title" }, `系统注入 · ${label}`),
          h(
            "span",
            { className: "am-sys-wrap-meta" },
            summarizeSystemWrapper(props.tag, props.attrs || "", props.body)
          ),
          h("span", { className: "am-sys-wrap-action" }, open ? "收起原文" : "展开原文")
        )
      ),
      open ? h("pre", { className: "am-sys-wrap-raw" }, props.raw) : null
    );
  }
  __name(SystemWrapperCard, "SystemWrapperCard");
  function renderSystemAwareMarkdown(text, markdown, streaming = false) {
    const segments = splitSystemWrappers(text);
    if (!segments.some((segment) => segment.kind === "wrapper")) {
      return text ? [h(markdown, { text, streaming })] : [];
    }
    return segments.map(
      (segment, index) => segment.kind === "wrapper" ? h(SystemWrapperCard, {
        key: `wrapper-${index}`,
        tag: segment.tag,
        attrs: segment.attrs,
        body: segment.body,
        raw: segment.raw
      }) : h(markdown, { key: `text-${index}`, text: segment.text, streaming })
    );
  }
  __name(renderSystemAwareMarkdown, "renderSystemAwareMarkdown");
  function renderSystemAwareText(text) {
    const segments = splitSystemWrappers(text);
    if (!segments.some((segment) => segment.kind === "wrapper")) return [text];
    return segments.map(
      (segment, index) => segment.kind === "wrapper" ? h(SystemWrapperCard, {
        key: `wrapper-${index}`,
        tag: segment.tag,
        attrs: segment.attrs,
        body: segment.body,
        raw: segment.raw
      }) : h("span", { key: `text-${index}`, className: "am-sys-wrap-text" }, segment.text)
    );
  }
  __name(renderSystemAwareText, "renderSystemAwareText");

  // packages/dsh-plugin-agent-mesh/ui/src/components/transcript.ts
  function PlanBlock(props) {
    const entries = props.entries || [];
    const [open, setOpen] = React.useState(true);
    if (entries.length === 0) return null;
    const done = entries.filter((entry) => entry.status === "completed").length;
    return h(
      "div",
      { className: "am-plan" },
      h(
        "button",
        { type: "button", className: "am-plan-head", onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick") },
        h("span", null, `计划 ${done}/${entries.length}`),
        h("span", null, open ? "▾" : "▸")
      ),
      open ? entries.map(
        (entry, index) => h(
          "div",
          {
            key: index,
            className: "am-plan-item",
            "data-status": entry.status || "pending"
          },
          h(
            "span",
            null,
            entry.status === "completed" ? "✓" : entry.status === "in_progress" ? "◐" : "○"
          ),
          h("span", null, entry.content)
        )
      ) : null
    );
  }
  __name(PlanBlock, "PlanBlock");
  function isLowLevelRecord(message) {
    if (message.role === "thought") return true;
    return message.role === "tool" && Boolean(message.toolCallId);
  }
  __name(isLowLevelRecord, "isLowLevelRecord");
  var FAILED_TOOL_STATUSES = /* @__PURE__ */ new Set(["failed", "error"]);
  function groupTranscriptItems(messages) {
    const items = [];
    let burst = [];
    const flush = /* @__PURE__ */ __name(() => {
      if (burst.length === 0) return;
      items.push({
        kind: "log",
        key: `log:${burst[0].id}`,
        entries: burst,
        failed: burst.filter((entry) => FAILED_TOOL_STATUSES.has(String(entry.status || ""))).length
      });
      burst = [];
    }, "flush");
    for (const message of messages) {
      if (isLowLevelRecord(message)) {
        burst.push(message);
        continue;
      }
      flush();
      items.push({ kind: "message", key: `msg:${message.id}`, message });
    }
    flush();
    return items;
  }
  __name(groupTranscriptItems, "groupTranscriptItems");
  function groupTranscriptTurns(items) {
    const turns = [];
    for (const item of items) {
      const user = item.kind === "message" && item.message.role === "user" ? item.message : null;
      let turn = turns[turns.length - 1];
      if (!turn || user) {
        turn = { key: `turn:${item.key}`, items: [] };
        turns.push(turn);
      }
      turn.items.push(item);
      if (user) turn.user = user;
    }
    return turns;
  }
  __name(groupTranscriptTurns, "groupTranscriptTurns");
  function summarizeTurn(turn) {
    const summary = { tools: 0, failed: 0, chars: 0, errored: false };
    for (const item of turn.items) {
      if (item.kind === "log") {
        for (const entry of item.entries) {
          if (entry.role !== "tool") continue;
          summary.tools += 1;
          if (FAILED_TOOL_STATUSES.has(String(entry.status || ""))) summary.failed += 1;
        }
        continue;
      }
      const message = item.message;
      if (message.role === "tool") {
        summary.tools += 1;
        if (FAILED_TOOL_STATUSES.has(String(message.status || ""))) summary.failed += 1;
      } else if (message.role === "assistant") {
        summary.chars += message.text.length;
      } else if (message.role === "error") {
        summary.errored = true;
      }
    }
    return summary;
  }
  __name(summarizeTurn, "summarizeTurn");
  function turnHasOutcome(turn) {
    return turn.items.some(
      (item) => item.kind === "log" || item.kind === "message" && item.message.role !== "user"
    );
  }
  __name(turnHasOutcome, "turnHasOutcome");
  function clip(value, max) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }
  __name(clip, "clip");
  function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return "";
    if (ms < 1e3) return `${Math.max(100, Math.round(ms / 100) * 100)}ms`;
    if (ms < 6e4) return `${(ms / 1e3).toFixed(1)}s`;
    const minutes = Math.floor(ms / 6e4);
    const seconds = Math.round(ms % 6e4 / 1e3);
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  __name(formatDuration, "formatDuration");
  function formatChars(count) {
    if (count < 1e3) return String(count);
    return `${(count / 1e3).toFixed(count < 1e4 ? 1 : 0)}k`;
  }
  __name(formatChars, "formatChars");
  function describeLivePhase(turn) {
    const last = turn.items[turn.items.length - 1];
    const record = last?.kind === "log" ? last.entries[last.entries.length - 1] : last?.kind === "message" ? last.message : null;
    if (!record) return "正在思考…";
    if (record.role === "assistant") {
      return record.streaming ? "正在输出回复…" : "正在整理结果…";
    }
    if (record.role === "tool") {
      if (record.status === "pending" || record.status === "in_progress") {
        return `正在执行 · ${clip(record.text, 40)}`;
      }
      return "正在处理结果…";
    }
    if (record.role === "thought") return "正在思考…";
    return "正在生成回复…";
  }
  __name(describeLivePhase, "describeLivePhase");
  function turnTimerKey(turn) {
    return turn.user?.id || turn.key;
  }
  __name(turnTimerKey, "turnTimerKey");
  function StreamingAnswer(props) {
    const [, setTick] = React.useState(0);
    const streamKey = `${props.scope}\0${props.message.id}`;
    React.useEffect(() => {
      const unsubscribe = subscribeStream(streamKey, () => setTick((tick) => tick + 1));
      return () => unsubscribe();
    }, [streamKey]);
    seedStreamText(streamKey, props.message.text);
    const text = readStreamText(streamKey);
    const typing = props.active || streamBacklog(streamKey) > 0;
    React.useEffect(() => {
      props.onGrow?.();
    });
    const nodes = renderSystemAwareMarkdown(text, getMarkdown(), typing);
    return nodes.length === 1 ? nodes[0] : h(React.Fragment, null, ...nodes);
  }
  __name(StreamingAnswer, "StreamingAnswer");
  function TypingDots(props) {
    return h(
      "span",
      { className: "am-typing" },
      h(
        "span",
        { className: "am-typing-dots", "aria-hidden": "true" },
        h("span"),
        h("span"),
        h("span")
      ),
      h("span", { className: "am-typing-label" }, props.label),
      props.liveMs && props.liveMs > 0 ? h("span", { className: "am-turn-status-time" }, formatDuration(props.liveMs)) : null
    );
  }
  __name(TypingDots, "TypingDots");
  function TurnCompletion(props) {
    const failed = props.summary.errored || props.summary.failed > 0;
    const parts = [
      h("span", { className: "am-turn-done-mark", "aria-hidden": "true" }, failed ? "!" : "✓"),
      h("span", { className: "am-turn-done-title" }, failed ? "执行失败" : "完成")
    ];
    const append = /* @__PURE__ */ __name((text) => {
      parts.push(h("span", { className: "am-turn-done-sep", "aria-hidden": "true" }, "·"));
      parts.push(h("span", null, text));
    }, "append");
    if (props.durationMs && props.durationMs > 0) append(`用时 ${formatDuration(props.durationMs)}`);
    if (props.summary.tools > 0) append(`工具 ${props.summary.tools} 次`);
    if (props.summary.failed > 0) append(`${props.summary.failed} 项失败`);
    if (props.summary.chars > 0) append(`回复 ${formatChars(props.summary.chars)} 字`);
    return h(
      "div",
      {
        className: "am-turn-done",
        "data-state": failed ? "failed" : "done",
        role: "status"
      },
      ...parts
    );
  }
  __name(TurnCompletion, "TurnCompletion");
  function TurnRunning(props) {
    const [, setClock] = React.useState(0);
    React.useEffect(() => {
      if (props.startedAt === void 0) return void 0;
      const timer = globalThis.setInterval(() => setClock(Date.now()), 500);
      return () => globalThis.clearInterval(timer);
    }, [props.startedAt]);
    const liveMs = props.startedAt === void 0 ? 0 : Math.max(0, Date.now() - props.startedAt);
    const phase = describeLivePhase(props.turn);
    if (!turnHasOutcome(props.turn)) {
      return h(
        "div",
        { className: "am-msg assistant", "data-typing": "true" },
        h("span", { className: "am-msg-face" }, h(AgentFace, { adapterId: props.adapterId, size: 22 })),
        h("div", { className: "am-msg-body" }, h(TypingDots, { label: phase, liveMs }))
      );
    }
    return h(
      "div",
      { className: "am-turn-status", role: "status", "aria-live": "polite" },
      h("span", { className: "am-typing-pulse", "aria-hidden": "true" }),
      h("span", { className: "am-turn-status-phase" }, phase),
      liveMs > 0 ? h("span", { className: "am-turn-status-time" }, formatDuration(liveMs)) : null
    );
  }
  __name(TurnRunning, "TurnRunning");
  function TranscriptView(props) {
    const bodyRef = React.useRef(null);
    const stickyRef = React.useRef(null);
    if (stickyRef.current === null) stickyRef.current = true;
    const scrollQueuedRef = React.useRef(false);
    const [showJump, setShowJump] = React.useState(false);
    const handleScroll = /* @__PURE__ */ __name(() => {
      const el = bodyRef.current;
      if (!el) return;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
      stickyRef.current = nearBottom;
      setShowJump((prev) => prev === !nearBottom ? prev : !nearBottom);
    }, "handleScroll");
    const stickToBottom = /* @__PURE__ */ __name(() => {
      const el = bodyRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    }, "stickToBottom");
    const requestStickToBottom = /* @__PURE__ */ __name(() => {
      if (!stickyRef.current || scrollQueuedRef.current) return;
      scrollQueuedRef.current = true;
      const paint2 = /* @__PURE__ */ __name(() => {
        scrollQueuedRef.current = false;
        if (stickyRef.current) stickToBottom();
      }, "paint");
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(paint2);
      } else {
        paint2();
      }
    }, "requestStickToBottom");
    const lastMessage = props.messages[props.messages.length - 1];
    React.useEffect(() => {
      requestStickToBottom();
    }, [props.messages.length, lastMessage?.text, props.busy]);
    const items = groupTranscriptItems(props.messages);
    const turns = groupTranscriptTurns(items);
    const lastItem = items[items.length - 1];
    const runningKey = props.busy && lastItem?.kind === "log" ? lastItem.key : "";
    const activeTurn = turns[turns.length - 1];
    const timerScope = props.pair || props.adapterId;
    const activeTurnKey = activeTurn ? turnTimerKey(activeTurn) : "";
    const observedBusyRef = React.useRef(null);
    if (props.busy && activeTurn) {
      noteTurnActive(timerScope, activeTurnKey);
    } else if (observedBusyRef.current === true && activeTurn) {
      noteTurnFinished(timerScope, activeTurnKey);
    }
    observedBusyRef.current = Boolean(props.busy);
    const startedAt = props.busy && activeTurn ? turnStartedAt(timerScope, activeTurnKey) : void 0;
    const lastTurnDuration = activeTurn ? measuredTurnDuration(timerScope, activeTurnKey) ?? (props.busy ? void 0 : props.lastTurnMs) : void 0;
    const streamScope = props.streamScope || `chat:${props.pair || props.adapterId}`;
    const renderItem = /* @__PURE__ */ __name((item) => {
      if (item.kind === "log") {
        return h(ExecutionLog, {
          key: item.key,
          entries: item.entries,
          failed: item.failed,
          running: item.key === runningKey
        });
      }
      const m = item.message;
      const streamKey = `${streamScope}\0${m.id}`;
      if (m.role === "user") {
        const hasSegments = Array.isArray(m.segments) && m.segments.length > 0;
        return h(
          "div",
          { key: item.key, className: "am-msg user" },
          ...hasSegments ? m.segments.map(
            (seg, idx) => seg.type === "agent" || seg.type === "member" ? h(
              "span",
              {
                key: `seg-${idx}`,
                className: "am-mention-pill in-msg",
                "data-kind": seg.type === "member" ? "member" : "adapter",
                "data-adapter": seg.adapterId || "",
                title: seg.type === "agent" ? `智能体：${seg.label}${seg.meta ? ` (${seg.meta})` : ""}` : `协同成员：@${seg.memberName || seg.label}`
              },
              h(AgentLogo, { adapterId: seg.adapterId || "dsh", size: 13 }),
              h("span", null, seg.label),
              seg.meta ? h("span", { className: "am-mention-meta" }, `· ${seg.meta}`) : null
            ) : seg.text
          ) : renderSystemAwareText(m.text),
          m.attachments && m.attachments.length ? h(
            "div",
            { className: "am-attach-row" },
            ...m.attachments.map(
              (attachment, index) => h(
                "span",
                { key: index, className: "am-chip" },
                attachment.preview ? h("img", { src: attachment.preview, alt: "" }) : null,
                h("span", { className: "am-chip-name" }, attachment.name)
              )
            )
          ) : null
        );
      }
      if (m.role === "tool") {
        return h(getToolRow(), { key: item.key, message: m });
      }
      if (m.role === "error") {
        return h("div", { key: item.key, className: "am-msg error", role: "alert" }, m.text);
      }
      return h(
        "div",
        {
          key: item.key,
          className: "am-msg assistant",
          "data-streaming": m.streaming ? "true" : "false"
        },
        h("span", { className: "am-msg-face" }, h(AgentFace, { adapterId: props.adapterId, size: 22 })),
        h(
          "div",
          { className: "am-msg-body" },
          ...m.streaming || streamBacklog(streamKey) > 0 ? [
            h(StreamingAnswer, {
              scope: streamScope,
              message: m,
              active: Boolean(m.streaming),
              onGrow: requestStickToBottom
            })
          ] : renderSystemAwareMarkdown(m.text, getMarkdown())
        )
      );
    }, "renderItem");
    return h(
      "div",
      { className: "am-scroll-wrap" },
      h(
        "div",
        { ref: bodyRef, className: props.className || "am-mesh-body", onScroll: handleScroll },
        ...turns.map((turn, index) => {
          const isLast = index === turns.length - 1;
          const isActive = Boolean(props.busy) && isLast;
          const children = turn.items.map(renderItem);
          if (isActive) {
            children.push(
              h(TurnRunning, { key: "running", turn, adapterId: props.adapterId, startedAt })
            );
          } else if (isLast && turnHasOutcome(turn)) {
            children.push(
              h(TurnCompletion, {
                key: "done",
                summary: summarizeTurn(turn),
                durationMs: lastTurnDuration
              })
            );
          }
          return h(
            "div",
            {
              key: turn.key,
              className: "am-turn",
              "data-state": isActive ? "running" : "done"
            },
            ...children
          );
        })
      ),
      showJump ? h(
        "button",
        {
          type: "button",
          className: "am-scroll-bottom",
          onClick: /* @__PURE__ */ __name(() => {
            stickyRef.current = true;
            setShowJump(false);
            const el = bodyRef.current;
            if (!el) return;
            if (typeof el.scrollTo === "function") {
              el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
            } else {
              el.scrollTop = el.scrollHeight;
            }
          }, "onClick")
        },
        "↓ 回到底部"
      ) : null
    );
  }
  __name(TranscriptView, "TranscriptView");
  var ToolRowInner = /* @__PURE__ */ __name(function ToolRow(props) {
    const message = props.message;
    const [open, setOpen] = React.useState(Boolean(props.detailed));
    const detail = describeToolContent(message.content);
    const failed = message.status === "failed" || message.status === "error";
    const running = message.status === "pending" || message.status === "in_progress";
    const icon = failed ? "✕" : running ? "◐" : message.status === "completed" ? "✓" : "▸";
    return h(
      "div",
      { className: "am-tool", "data-status": message.status || "" },
      h(
        "div",
        { className: "am-tool-main" },
        h("span", null, icon),
        h("span", null, message.text),
        detail ? h(
          "button",
          {
            type: "button",
            className: "am-tool-toggle",
            title: open ? "收起工具返回结果" : `展开工具返回结果：${detail.summary}`,
            onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick")
          },
          open ? "收起结果" : detail.summary
        ) : null
      ),
      open && detail ? h("pre", { className: "am-tool-detail" }, detail.body) : null
    );
  }, "ToolRow");
  var toolRowMemo = null;
  function getToolRow() {
    return toolRowMemo ??= memoComponent(ToolRowInner);
  }
  __name(getToolRow, "getToolRow");
  function ExecutionLog(props) {
    const [open, setOpen] = React.useState(false);
    const count = props.entries.length;
    const failed = props.failed;
    return h(
      "div",
      {
        className: "am-exec-log",
        "data-open": String(open),
        "data-failed": String(failed > 0)
      },
      h(
        "button",
        {
          type: "button",
          className: "am-exec-log-head",
          "aria-expanded": String(open),
          title: open ? "收起执行日志" : "展开执行日志，查看完整工具调用与思考记录（不影响 Agent 执行）",
          onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick")
        },
        h("span", { className: "am-exec-log-caret" }, open ? "▾" : "▸"),
        h("span", { className: "am-exec-log-title" }, "执行日志"),
        h("span", { className: "am-exec-log-meta" }, `· ${count} 条`),
        failed > 0 ? h(
          "span",
          {
            className: "am-exec-log-alert",
            role: "alert",
            title: `${failed} 条工具调用失败，展开可查看错误详情`
          },
          `⚠ ${failed} 项失败`
        ) : null,
        props.running ? h(
          "span",
          { className: "am-exec-log-running" },
          h("span", { className: "am-typing-pulse" }),
          "运行中"
        ) : null
      ),
      open ? h(
        "div",
        { className: "am-exec-log-body" },
        ...props.entries.map((entry, index) => renderLogRecord(entry, index))
      ) : null
    );
  }
  __name(ExecutionLog, "ExecutionLog");
  function renderLogRecord(entry, index) {
    const key = entry.id || `record-${index}`;
    if (entry.role === "thought") {
      return h(getThoughtBlock(), { key, text: entry.text, defaultOpen: true });
    }
    return h(getToolRow(), { key, message: entry, detailed: true });
  }
  __name(renderLogRecord, "renderLogRecord");
  function ApprovalQueueRows(props) {
    const approvals = props.approvals || [];
    if (approvals.length === 0) return null;
    const decide = /* @__PURE__ */ __name(async (approvalId, payload) => {
      try {
        await decideApproval(approvalId, payload);
      } catch (error) {
        store.reportError(error, "提交审批失败");
      }
      if (store.sseState !== "open") await store.refreshState();
    }, "decide");
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "6px" } },
      ...approvals.map(
        (ap) => h(
          "div",
          { key: ap.id, className: "am-approval-row" },
          h(
            "span",
            null,
            h("strong", null, `${displayAdapterName(ap.adapterId)}`),
            ` 请求执行：${ap.title}`
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            ...(ap.options || []).map(
              (opt) => h(
                "button",
                {
                  key: opt.optionId,
                  type: "button",
                  className: `am-btn tiny ${String(opt.kind).startsWith("allow") ? "primary" : ""}`,
                  onClick: /* @__PURE__ */ __name(() => void decide(ap.id, { outcome: "selected", optionId: opt.optionId }), "onClick")
                },
                opt.name || opt.optionId
              )
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny danger",
                onClick: /* @__PURE__ */ __name(() => void decide(ap.id, { outcome: "cancelled" }), "onClick")
              },
              "取消"
            )
          )
        )
      )
    );
  }
  __name(ApprovalQueueRows, "ApprovalQueueRows");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-composer.ts
  function AgentSlotPopover(props) {
    const s = useMeshStore();
    const { slot, slotLabel, suggestedName, onUpdate, onRemove, onClose } = props;
    const adapter = s.adapters.find((a) => a.id === slot.adapterId);
    const caps = extractCaps(adapter, null);
    const isProbing = s.probingIds.has(slot.adapterId);
    const headerLabel = slotLabel || slot.name || displayAdapterName(slot.adapterId, adapter?.title);
    const globalWorkspaceMode = adapter?.workspaceMode || s.settings?.defaultWorkspaceMode || "inherit";
    const workspaceModeLabel = globalWorkspaceMode === "worktree" ? "独立工作树" : "当前目录";
    const globalEffortId = adapter?.defaultReasoningEffort || caps.efforts?.currentId || "";
    const globalEffortOption = (caps.efforts?.options || []).find((o) => o.id === globalEffortId);
    const globalEffortLabel = globalEffortId ? localizeOption(EFFORT_LABELS, globalEffortId, globalEffortOption?.label || globalEffortId) : "";
    const globalModelId = adapter?.defaultModelId || "";
    const rawModelLabel = (caps.models?.options || []).find((m) => m.id === globalModelId)?.label || globalModelId;
    const globalModelLabel = rawModelLabel.startsWith("[") || rawModelLabel.startsWith("{") ? "" : rawModelLabel;
    React.useEffect(() => {
      s.ensureProbed(slot.adapterId);
    }, [slot.adapterId]);
    return h(
      "div",
      { className: "am-slot-pop", role: "dialog", "aria-label": "配置协同 Agent 参数" },
      h(
        "div",
        { className: "am-slot-pop-head" },
        h(
          "span",
          { style: { display: "inline-flex", alignItems: "center", gap: "6px" } },
          h(AgentFace, { adapterId: slot.adapterId, size: 18 }),
          headerLabel,
          isProbing ? h("span", { className: "am-notice" }, "读取模型中…") : null
        ),
        h(
          "button",
          { type: "button", className: "am-chip-x", title: "关闭", onClick: onClose },
          "×"
        )
      ),
      h(
        "div",
        { className: "am-slot-grid" },
        h(
          "label",
          { className: "am-field" },
          "模型",
          caps.models && caps.models.options.length > 0 ? h(
            "select",
            {
              className: "am-select",
              value: slot.model || "",
              onChange: /* @__PURE__ */ __name((e) => onUpdate({ model: e.target.value }), "onChange")
            },
            h(
              "option",
              { value: "" },
              globalModelLabel ? `跟随全局模型（${globalModelLabel}）` : "跟随全局模型"
            ),
            ...renderSelectOptions(caps.models.options)
          ) : h("input", {
            className: "am-input",
            value: slot.model || "",
            placeholder: isProbing ? "探测中…" : "模型 ID（留空用默认）",
            onChange: /* @__PURE__ */ __name((e) => onUpdate({ model: e.target.value }), "onChange")
          })
        ),
        h(
          "label",
          { className: "am-field" },
          "成员名称（同步到胶囊与协作图）",
          h("input", {
            className: "am-input",
            value: slot.name || "",
            placeholder: `如 ${suggestedName || `${slot.adapterId}-1`}（留空自动命名，回车完成）`,
            onChange: /* @__PURE__ */ __name((e) => onUpdate({ name: e.target.value }), "onChange"),
            onKeyDown: /* @__PURE__ */ __name((e) => {
              if (e.key === "Enter" && !e.nativeEvent?.isComposing) {
                e.preventDefault();
                onClose();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }, "onKeyDown")
          })
        ),
        h(
          "label",
          { className: "am-field" },
          "权限",
          h(
            "select",
            {
              className: "am-select",
              title: "默认继承本次协同的权限上限",
              value: slot.permission || "workspace_full",
              onChange: /* @__PURE__ */ __name((e) => {
                const nextPermission = e.target.value;
                onUpdate(
                  nextPermission === "read_only" ? { permission: nextPermission, workspaceMode: "inherit" } : { permission: nextPermission }
                );
              }, "onChange")
            },
            h("option", { value: "workspace_full" }, "完全访问权限（可读写）"),
            h("option", { value: "read_only" }, "仅只读（适合审查/调研）")
          )
        ),
        h(
          "label",
          { className: "am-field" },
          "工作区",
          h(
            "select",
            {
              className: "am-select",
              value: slot.workspaceMode || "",
              onChange: /* @__PURE__ */ __name((e) => onUpdate({ workspaceMode: e.target.value }), "onChange")
            },
            h("option", { value: "" }, `跟随全局（${workspaceModeLabel}）`),
            h("option", { value: "worktree" }, "独立工作树（推荐）"),
            h("option", { value: "inherit" }, "共享当前目录")
          )
        )
      ),
      caps.efforts && caps.efforts.options.length > 0 ? h(
        "div",
        { className: "am-field" },
        "推理 / 思考强度",
        h(
          "div",
          { className: "am-effort-pills" },
          h(
            "button",
            {
              type: "button",
              className: "am-chip-toggle",
              "data-on": String(!slot.reasoningEffort),
              title: "跟随适配器全局默认（设置 → 该智能体 → 默认思考强度）",
              onClick: /* @__PURE__ */ __name(() => onUpdate({ reasoningEffort: "" }), "onClick")
            },
            globalEffortLabel ? `跟随全局（${globalEffortLabel}）` : "跟随全局"
          ),
          ...caps.efforts.options.map(
            (opt) => h(
              "button",
              {
                key: opt.id,
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(slot.reasoningEffort === opt.id),
                onClick: /* @__PURE__ */ __name(() => onUpdate({ reasoningEffort: opt.id }), "onClick")
              },
              localizeOption(EFFORT_LABELS, opt.id, opt.label)
            )
          )
        )
      ) : null,
      h(
        "div",
        { className: "am-row-hint" },
        "只作用于这个 Swarm 成员；当前会话自己的模型 / 权限 / 工作区由下方输入框的选择器控制，两者互不覆盖。"
      ),
      h(
        "div",
        { className: "am-footer-bar" },
        h(
          "button",
          { type: "button", className: "am-btn tiny danger", onClick: onRemove },
          "移除成员"
        ),
        h(
          "button",
          { type: "button", className: "am-btn tiny primary", onClick: onClose },
          "完成"
        )
      )
    );
  }
  __name(AgentSlotPopover, "AgentSlotPopover");
  function SwarmComposerBar(props) {
    const s = useMeshStore();
    const { sessionId, activeSwarm, draftState, editingSlotId, onEditSlot, onOpenDock, onAddAgent } = props;
    const [pickerOpen, setPickerOpen] = React.useState(false);
    const [pickerIndex, setPickerIndex] = React.useState(0);
    const pickerWrapRef = React.useRef(null);
    useDismissPopover(pickerOpen, setPickerOpen, pickerWrapRef);
    const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
    const slots = draftState.slots || [];
    const { labelById } = resolveSwarmSlots(slots);
    React.useEffect(() => {
      if (pickerOpen) setPickerIndex(0);
    }, [pickerOpen]);
    const onPickerKeyDown = /* @__PURE__ */ __name((event) => {
      if (!pickerOpen) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setPickerOpen(true);
          setPickerIndex(0);
        }
        return;
      }
      if (readyAdapters.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setPickerIndex((prev) => (prev + 1) % readyAdapters.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setPickerIndex((prev) => (prev - 1 + readyAdapters.length) % readyAdapters.length);
      } else if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        const chosen = readyAdapters[Math.min(pickerIndex, readyAdapters.length - 1)];
        if (chosen) {
          setPickerOpen(false);
          onAddAgent(chosen);
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        setPickerOpen(false);
      }
    }, "onPickerKeyDown");
    const slotSummary = /* @__PURE__ */ __name((slot) => buildSlotMetaSummary(slot, s.adapters), "slotSummary");
    return h(
      "div",
      { className: "am-swarm-bar" },
      h(
        "div",
        { className: "am-swarm-bar-top" },
        h(
          "span",
          { style: { display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
          h("strong", null, activeSwarm ? "⚡ Swarm 协同进行中" : "⚡ Swarm 协同模式"),
          activeSwarm ? h(
            "span",
            { className: "am-dim" },
            `${(activeSwarm.members || []).length} 成员 · 预算 ${activeSwarm.budget?.used ?? 0}/${activeSwarm.budget?.limit ?? 0}`
          ) : h("span", { className: "am-dim" }, "输入 @ 选择智能体（↑↓ 回车确认，可多次 @ 同类型 Agent），点击胶囊调模型")
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          !activeSwarm ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-on": String(draftState.permissionCeiling === "workspace_full"),
              title: "切换本次协同成员的权限上限",
              onClick: /* @__PURE__ */ __name(() => s.setSwarmDraft(sessionId, {
                permissionCeiling: draftState.permissionCeiling === "read_only" ? "workspace_full" : "read_only"
              }), "onClick")
            },
            draftState.permissionCeiling === "read_only" ? "权限上限: 仅只读" : "权限上限: 完全访问"
          ) : h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: onOpenDock },
            "右侧看板"
          ),
          !activeSwarm ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              onClick: /* @__PURE__ */ __name(() => {
                s.setSwarmDraft(sessionId, { active: false, slots: [] });
                if (props.onExitSwarm) props.onExitSwarm();
              }, "onClick")
            },
            "退出协同"
          ) : null
        )
      ),
      h(
        "div",
        { className: "am-slot-row" },
        ...slots.map((slot) => {
          const summary = slotSummary(slot);
          const chipLabel = labelById.get(slot.id) || slot.name || displayAdapterName(slot.adapterId);
          return h(
            "span",
            {
              key: slot.id,
              className: "am-slot-chip",
              "data-open": String(editingSlotId === slot.id)
            },
            h(
              "button",
              {
                type: "button",
                className: "am-slot-btn",
                title: "点击调整该 Agent 的模型、推理强度与工作区",
                onClick: /* @__PURE__ */ __name(() => onEditSlot(editingSlotId === slot.id ? null : slot.id), "onClick")
              },
              h(AgentLogo, { adapterId: slot.adapterId, size: 14 }),
              h("span", null, chipLabel),
              summary ? h("span", { className: "am-slot-meta" }, `· ${summary}`) : null,
              h("span", { className: "am-switch-caret" }, "▾")
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-chip-x",
                title: "移除",
                onClick: /* @__PURE__ */ __name(() => {
                  if (editingSlotId === slot.id) onEditSlot(null);
                  s.removeSwarmSlot(sessionId, slot.id);
                }, "onClick")
              },
              "×"
            )
          );
        }),
        h(
          "div",
          { className: "am-switch-wrap", ref: pickerWrapRef, onKeyDown: onPickerKeyDown },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "aria-haspopup": "menu",
              "aria-expanded": String(pickerOpen),
              title: "添加指定 Agent 并配置模型与推理强度（支持 ↑↓ 回车选择）",
              onClick: /* @__PURE__ */ __name(() => setPickerOpen((v) => !v), "onClick")
            },
            "＋ @Agent"
          ),
          pickerOpen ? h(
            "div",
            { className: "am-menu", "data-open": "up", role: "menu" },
            ...readyAdapters.map(
              (adapter, idx) => h(
                "button",
                {
                  key: adapter.id,
                  type: "button",
                  role: "menuitem",
                  className: "am-menu-item",
                  "data-active": String(idx === pickerIndex),
                  onMouseEnter: /* @__PURE__ */ __name(() => setPickerIndex(idx), "onMouseEnter"),
                  onClick: /* @__PURE__ */ __name(() => {
                    setPickerOpen(false);
                    onAddAgent(adapter);
                  }, "onClick")
                },
                h(AgentFace, { adapterId: adapter.id, size: 18 }),
                h("span", { className: "am-menu-label" }, displayAdapterName(adapter.id, adapter.title))
              )
            )
          ) : null
        )
      )
    );
  }
  __name(SwarmComposerBar, "SwarmComposerBar");

  // packages/dsh-plugin-agent-mesh/ui/src/components/composer.ts
  function MeshComposer(props) {
    const s = useMeshStore();
    const { sessionId, adapterId, busy, cwd, promptCaps } = props;
    const [draft, setDraft] = React.useState("");
    const [attachments, setAttachments] = React.useState([]);
    const [menu, setMenu] = React.useState(null);
    const [editingSlotId, setEditingSlotId] = React.useState(null);
    const [error, setError] = React.useState("");
    const [dragging, setDragging] = React.useState(false);
    const composerRef = React.useRef(null);
    const editorRef = React.useRef(null);
    const popRef = React.useRef(null);
    const fileInputRef = React.useRef(null);
    useDismissPopover(
      Boolean(menu),
      (next) => {
        if (!next) setMenu(null);
      },
      composerRef
    );
    const searchTimer = React.useRef(null);
    const searchSeq = React.useRef(null);
    const composingRef = React.useRef(null);
    const lastRangeRef = React.useRef(null);
    const editorSlotIdsRef = React.useRef(null);
    if (searchSeq.current === null) searchSeq.current = 0;
    if (composingRef.current === null) composingRef.current = false;
    if (editorSlotIdsRef.current === null) editorSlotIdsRef.current = /* @__PURE__ */ new Set();
    const swarmMode = Boolean(props.swarmMode);
    const activeSwarm = props.activeSwarm || null;
    const swarmDraft = props.swarmDraft || {
      active: false,
      permissionCeiling: "workspace_full",
      slots: []
    };
    const editingSlot = (swarmDraft.slots || []).find((slot) => slot.id === editingSlotId) || null;
    const canMentionAgents = Boolean(swarmMode || props.onSwarmSend);
    const clearEditorDom = /* @__PURE__ */ __name(() => {
      const el = editorRef.current;
      if (el) el.textContent = "";
      editorSlotIdsRef.current.clear();
      lastRangeRef.current = null;
      setDraft("");
    }, "clearEditorDom");
    const saveCurrentSelection = /* @__PURE__ */ __name(() => {
      if (typeof window === "undefined") return;
      const el = editorRef.current;
      const sel = window.getSelection?.();
      if (!el || !sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (el.contains(range.startContainer)) {
        lastRangeRef.current = range.cloneRange();
      }
    }, "saveCurrentSelection");
    const syncFromEditor = /* @__PURE__ */ __name((options = {}) => {
      const el = editorRef.current;
      if (!el) return { text: draft, segments: [], activeSlotIds: /* @__PURE__ */ new Set() };
      const serialized = serializeEditorNode(el, swarmDraft.slots || [], s.adapters);
      const hasPills = serialized.activeSlotIds.size > 0 || Boolean(el.querySelector?.(".am-mention-pill"));
      if (!serialized.text.trim() && !hasPills && el.childNodes.length > 0) {
        const onlyEmptyBreaks = Array.from(el.childNodes).every(
          (n) => n.nodeType === 1 && n.tagName === "BR" || n.nodeType === 3 && !(n.nodeValue || "").trim()
        );
        if (onlyEmptyBreaks && serialized.text.replace(/\n/g, "").length === 0) {
          el.textContent = "";
          serialized.text = "";
          serialized.segments = [];
        }
      }
      setDraft(serialized.text);
      if (options.pruneRemovedSlots !== false) {
        for (const prevId of Array.from(editorSlotIdsRef.current)) {
          if (!serialized.activeSlotIds.has(prevId)) {
            editorSlotIdsRef.current.delete(prevId);
            if (editingSlotId === prevId) setEditingSlotId(null);
            s.removeSwarmSlot(sessionId, prevId);
          }
        }
      }
      return serialized;
    }, "syncFromEditor");
    React.useEffect(() => {
      editorRef.current?.focus?.();
    }, [sessionId, adapterId]);
    React.useEffect(() => {
      const seed = store.composerDrafts.get(sessionId) || "";
      if (!seed) return;
      const el = editorRef.current;
      if (el && !(el.textContent || "").trim()) {
        el.textContent = seed;
        focusEditorAtEnd(el);
      }
      setDraft((prev) => prev || seed);
    }, [sessionId]);
    React.useEffect(() => {
      const el = editorRef.current;
      store.composerDrafts.set(sessionId, el ? el.textContent || "" : draft);
    }, [draft, sessionId]);
    React.useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      const slots = swarmDraft.slots || [];
      const { labelById } = resolveSwarmSlots(slots);
      const slotById = new Map(slots.map((slot) => [slot.id, slot]));
      let mutated = false;
      const pills = el.querySelectorAll?.(".am-mention-pill[data-slot-id]") || [];
      for (const pill of pills) {
        const sid = pill.getAttribute("data-slot-id");
        if (!sid) continue;
        const slot = slotById.get(sid);
        if (!slot) {
          pill.remove();
          editorSlotIdsRef.current.delete(sid);
          mutated = true;
          continue;
        }
        const label = labelById.get(sid) || slot.name || displayAdapterName(slot.adapterId);
        const meta = buildSlotMetaSummary(slot, s.adapters);
        updateMentionPillElement(pill, {
          label,
          meta,
          open: editingSlotId === sid,
          title: `已选智能体：${label}${meta ? `（${meta}）` : ""}，点击重命名或配置模型/推理强度`
        });
      }
      if (mutated || pills.length > 0) {
        syncFromEditor({ pruneRemovedSlots: false });
      }
    }, [swarmDraft.slots, editingSlotId, s.adapters]);
    React.useEffect(() => {
      const activeEl = popRef.current?.querySelector?.('[data-active="true"]');
      activeEl?.scrollIntoView?.({ block: "nearest" });
    }, [menu?.index, menu?.kind]);
    React.useEffect(
      () => () => {
        if (searchTimer.current) clearTimeout(searchTimer.current);
      },
      []
    );
    const addFiles = /* @__PURE__ */ __name(async (fileList) => {
      const next = [];
      for (const file of Array.from(fileList || [])) {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          setError(`「${file.name}」超过 8 MB 上限，未附加。`);
          continue;
        }
        if (file.type.startsWith("image/")) {
          const data = await readFileAsBase64(file);
          next.push({
            id: uid(),
            kind: "image",
            name: file.name,
            mimeType: file.type,
            size: file.size,
            data,
            preview: `data:${file.type};base64,${data}`
          });
          continue;
        }
        const filePath = hostPathFor(file);
        if (filePath) {
          next.push({
            id: uid(),
            kind: "file",
            name: file.name,
            mimeType: file.type || void 0,
            size: file.size,
            path: filePath,
            cwd
          });
          continue;
        }
        if (TEXT_LIKE.test(file.name) && file.size <= 256 * 1024) {
          next.push({
            id: uid(),
            kind: "file",
            name: file.name,
            mimeType: file.type || "text/plain",
            size: file.size,
            text: await file.text(),
            uri: `attachment://${encodeURIComponent(file.name)}`
          });
          continue;
        }
        setError(`「${file.name}」无法附加：浏览器端没有本机路径，且不是可内嵌的文本文件。`);
      }
      if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
    }, "addFiles");
    const buildMentionCandidates = /* @__PURE__ */ __name((query) => {
      const q = String(query || "").toLowerCase();
      const items = [];
      if (canMentionAgents) {
        if (activeSwarm) {
          if (!q || "all".startsWith(q) || "全体".includes(q)) {
            items.push({
              entryKind: "member",
              key: "member:all",
              name: "all",
              label: "@all",
              hint: "唤醒全部成员",
              adapterId
            });
          }
          for (const member of sortMembersTree(activeSwarm.members || [])) {
            if (member.state === "killed") continue;
            const adapterName = displayAdapterName(member.adapterId);
            if (!q || member.name.toLowerCase().includes(q) || adapterName.toLowerCase().includes(q)) {
              items.push({
                entryKind: "member",
                key: `member:${member.name}`,
                name: member.name,
                label: `@${member.name}`,
                hint: `d${member.depth} · ${adapterName} · ${STATUS_LABELS[member.state] || member.state}`,
                adapterId: member.adapterId
              });
            }
          }
        }
        const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
        for (const adapter of readyAdapters) {
          const label = displayAdapterName(adapter.id, adapter.title);
          if (!q || adapter.id.toLowerCase().includes(q) || label.toLowerCase().includes(q)) {
            items.push({
              entryKind: "adapter",
              key: `adapter:${adapter.id}`,
              adapter,
              label: `@${label}`,
              hint: swarmMode ? "指派此 Agent（可点击胶囊调模型）" : "选择此 Agent（自动开启协同）"
            });
          }
        }
      }
      return items;
    }, "buildMentionCandidates");
    const openMentionMenu = /* @__PURE__ */ __name((trigger) => {
      const { query } = trigger;
      const baseItems = buildMentionCandidates(query);
      setEditingSlotId(null);
      setMenu((prev) => {
        const sameQuery = prev && prev.kind === "mention" && prev.query === query;
        const nextIndex = sameQuery && baseItems.length > 0 ? Math.min(prev.index, baseItems.length - 1) : 0;
        return {
          kind: "mention",
          query,
          rangeInfo: trigger,
          items: baseItems,
          index: nextIndex,
          loading: Boolean(cwd)
        };
      });
      if (searchTimer.current) clearTimeout(searchTimer.current);
      if (!cwd) return;
      const seq = searchSeq.current = (searchSeq.current || 0) + 1;
      searchTimer.current = setTimeout(async () => {
        const files = await searchProjectFiles(cwd, query);
        if (searchSeq.current !== seq) return;
        const fileItems = files.map((file) => ({
          entryKind: "file",
          key: `file:${file.path}`,
          path: file.path,
          label: file.path,
          hint: "项目文件"
        }));
        setMenu((prev) => {
          if (!prev || prev.kind !== "mention" || prev.query !== query) return prev;
          const combined = [...baseItems, ...fileItems];
          const clampedIndex = combined.length > 0 ? Math.min(prev.index || 0, combined.length - 1) : 0;
          return { ...prev, items: combined, index: clampedIndex, loading: false };
        });
      }, 35);
    }, "openMentionMenu");
    const refreshTriggerFromCaret = /* @__PURE__ */ __name(() => {
      const el = editorRef.current;
      if (!el) return;
      const trigger = getCaretTriggerInfo(el);
      if (!trigger) {
        setMenu(null);
        return;
      }
      if (trigger.kind === "mention") {
        openMentionMenu(trigger);
        return;
      }
      if (trigger.kind === "command") {
        const query = trigger.query;
        const builtIn = [
          {
            name: "swarm",
            description: activeSwarm ? "向当前协同发送任务（支持 @ 成员与模型配置）" : "启动 Swarm 多 Agent 协同模式"
          }
        ];
        const allCommands = [
          ...builtIn,
          ...(props.commands || []).filter((entry) => entry.name.toLowerCase() !== "swarm")
        ];
        const matched = matchCommandItems(allCommands, query);
        if (matched.length > 0) {
          setEditingSlotId(null);
          setMenu({
            kind: "command",
            query,
            rangeInfo: trigger,
            index: 0,
            items: matched
          });
          return;
        }
      }
      setMenu(null);
    }, "refreshTriggerFromCaret");
    const handleEditorInput = /* @__PURE__ */ __name(() => {
      saveCurrentSelection();
      syncFromEditor();
      if (!composingRef.current) {
        refreshTriggerFromCaret();
      }
    }, "handleEditorInput");
    const insertNodeIntoEditor = /* @__PURE__ */ __name((insertedNode, rangeInfo) => {
      const el = editorRef.current;
      if (!el || typeof document === "undefined" || !insertedNode) return;
      el.focus();
      const sel = window.getSelection?.();
      let range = null;
      if (rangeInfo && rangeInfo.node && el.contains(rangeInfo.node) && rangeInfo.node.nodeType === 3) {
        const maxLen = (rangeInfo.node.nodeValue || "").length;
        const start = Math.max(0, Math.min(rangeInfo.startOffset, maxLen));
        const end = Math.max(start, Math.min(rangeInfo.endOffset, maxLen));
        range = document.createRange();
        range.setStart(rangeInfo.node, start);
        range.setEnd(rangeInfo.node, end);
        range.deleteContents();
      } else if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).startContainer)) {
        range = sel.getRangeAt(0).cloneRange();
        range.deleteContents();
      } else if (lastRangeRef.current && el.contains(lastRangeRef.current.startContainer)) {
        range = lastRangeRef.current.cloneRange();
        range.deleteContents();
      } else {
        range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
      }
      const spaceNode = document.createTextNode(" ");
      range.insertNode(spaceNode);
      range.insertNode(insertedNode);
      const afterRange = document.createRange();
      afterRange.setStart(spaceNode, 1);
      afterRange.collapse(true);
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(afterRange);
      }
      lastRangeRef.current = afterRange.cloneRange();
    }, "insertNodeIntoEditor");
    const addAdapterMention = /* @__PURE__ */ __name((adapter, rangeInfo) => {
      const slot = s.addSwarmSlot(sessionId, adapter.id);
      const latestSlots = s.getSwarmDraft(sessionId).slots || [];
      const { labelById } = resolveSwarmSlots(latestSlots);
      const label = slot && labelById.get(slot.id) || displayAdapterName(adapter.id, adapter.title);
      if (slot) editorSlotIdsRef.current.add(slot.id);
      const pillEl = createMentionPillElement({
        kind: "adapter",
        slotId: slot?.id || "",
        adapterId: adapter.id,
        label,
        meta: "",
        open: false
      });
      if (pillEl) {
        insertNodeIntoEditor(pillEl, rangeInfo);
        syncFromEditor({ pruneRemovedSlots: false });
      } else {
        const token = `@${label}`;
        setDraft((prev) => `${prev}${prev && !/\s$/.test(prev) ? " " : ""}${token} `);
      }
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
    }, "addAdapterMention");
    const applyMention = /* @__PURE__ */ __name((item) => {
      if (!menu || !item) return;
      const rangeInfo = menu.rangeInfo || null;
      if (item.entryKind === "adapter") {
        addAdapterMention(item.adapter, rangeInfo);
        return;
      }
      if (item.entryKind === "member") {
        const pillEl = createMentionPillElement({
          kind: "member",
          memberName: item.name,
          adapterId: item.adapterId || adapterId,
          label: `@${item.name}`
        });
        if (pillEl) {
          insertNodeIntoEditor(pillEl, rangeInfo);
          syncFromEditor({ pruneRemovedSlots: false });
        } else {
          setDraft((prev) => `${prev}@${item.name} `);
        }
        setMenu(null);
        requestAnimationFrame(() => editorRef.current?.focus?.());
        return;
      }
      const mention = formatMention(item.path);
      if (typeof document !== "undefined" && editorRef.current) {
        insertNodeIntoEditor(document.createTextNode(mention), rangeInfo);
        syncFromEditor({ pruneRemovedSlots: false });
      } else {
        setDraft((prev) => `${prev}${mention} `);
      }
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
    }, "applyMention");
    const applyCommand = /* @__PURE__ */ __name((command) => {
      if (!command) return;
      if (command.name === "swarm") {
        if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
        clearEditorDom();
        setMenu(null);
        requestAnimationFrame(() => editorRef.current?.focus?.());
        return;
      }
      const el = editorRef.current;
      if (el) {
        el.textContent = commandInsertText(command);
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        const sel = window.getSelection?.();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        syncFromEditor({ pruneRemovedSlots: false });
      } else {
        setDraft(commandInsertText(command));
      }
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
    }, "applyCommand");
    const submit = /* @__PURE__ */ __name(() => {
      const serialized = editorRef.current ? serializeEditorNode(editorRef.current, swarmDraft.slots || [], s.adapters) : { text: draft, segments: [] };
      const text = serialized.text.trim();
      const segments = serialized.segments;
      if (!text && attachments.length === 0) return;
      if (/^\/swarm(?:\s|$)/i.test(text)) {
        const rest = text.replace(/^\/swarm\s*/i, "").trim();
        if (!rest) {
          if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
          clearEditorDom();
          setMenu(null);
          return;
        }
        setError("");
        clearEditorDom();
        setAttachments([]);
        setMenu(null);
        setEditingSlotId(null);
        props.onSwarmSend?.(rest, segments);
        return;
      }
      if ((swarmMode || (swarmDraft.slots || []).length > 0) && props.onSwarmSend) {
        setError("");
        clearEditorDom();
        setAttachments([]);
        setMenu(null);
        setEditingSlotId(null);
        props.onSwarmSend(text, segments);
        return;
      }
      const built = buildPromptContent(attachments, promptCaps);
      if (built.error !== void 0) {
        setError(built.error);
        return;
      }
      const prompt = [text, ...built.mentions].filter(Boolean).join(" ").trim();
      const display = attachments.map((item) => ({
        kind: item.kind,
        name: item.name,
        ...item.preview ? { preview: item.preview } : {}
      }));
      setError("");
      clearEditorDom();
      setAttachments([]);
      setMenu(null);
      if (busy) {
        props.onQueue({ id: uid(), text: prompt, content: built.blocks, attachments: display });
        return;
      }
      props.onSend(prompt, built.blocks, display);
    }, "submit");
    const onKeyDown = /* @__PURE__ */ __name((event) => {
      const isComposing = Boolean(event.nativeEvent?.isComposing || composingRef.current);
      if (menu && menu.items.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setMenu(
            (prev) => prev && prev.items.length > 0 ? { ...prev, index: (prev.index + 1) % prev.items.length } : prev
          );
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setMenu(
            (prev) => prev && prev.items.length > 0 ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length } : prev
          );
          return;
        }
        if ((event.key === "Enter" || event.key === "Tab") && !isComposing) {
          event.preventDefault();
          const item = menu.items[Math.min(menu.index, menu.items.length - 1)];
          if (menu.kind === "mention") applyMention(item);
          else applyCommand(item);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          setMenu(null);
          return;
        }
      }
      if (event.key === "Enter" && !event.shiftKey && !isComposing) {
        event.preventDefault();
        submit();
      }
    }, "onKeyDown");
    const onKeyUp = /* @__PURE__ */ __name((event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === "Tab" || event.key === "Escape") {
        return;
      }
      saveCurrentSelection();
      if (!composingRef.current) {
        refreshTriggerFromCaret();
      }
    }, "onKeyUp");
    const onEditorClick = /* @__PURE__ */ __name((event) => {
      const pill = event.target?.closest?.(".am-mention-pill[data-slot-id]");
      if (pill) {
        event.preventDefault();
        event.stopPropagation();
        const sid = pill.getAttribute("data-slot-id");
        if (sid) {
          setMenu(null);
          setEditingSlotId((prev) => prev === sid ? null : sid);
        }
        return;
      }
      saveCurrentSelection();
      refreshTriggerFromCaret();
    }, "onEditorClick");
    const onEditorPaste = /* @__PURE__ */ __name((event) => {
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length > 0) {
        event.preventDefault();
        void addFiles(files);
        return;
      }
      const plain = event.clipboardData?.getData?.("text/plain");
      if (typeof plain === "string") {
        event.preventDefault();
        if (typeof document !== "undefined" && editorRef.current) {
          const sel = window.getSelection?.();
          if (sel && sel.rangeCount > 0 && editorRef.current.contains(sel.getRangeAt(0).startContainer)) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            const textNode = document.createTextNode(plain);
            range.insertNode(textNode);
            range.setStartAfter(textNode);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
            handleEditorInput();
          }
        }
      }
    }, "onEditorPaste");
    const renderMenu = /* @__PURE__ */ __name(() => {
      if (!menu) return null;
      if (menu.kind === "command") {
        return h(
          "div",
          { className: "am-pop", ref: popRef, role: "listbox", "aria-label": "可用命令" },
          skillCatalogStatusNode(adapterId, cwd),
          menu.items.length === 0 ? h("div", { className: "am-pop-empty" }, "没有可用命令") : menu.items.map(
            (item, index) => h(
              "button",
              {
                key: item.name,
                type: "button",
                role: "option",
                className: "am-pop-item",
                "data-active": String(index === menu.index),
                "aria-selected": String(index === menu.index),
                onMouseDown: /* @__PURE__ */ __name((e) => e.preventDefault(), "onMouseDown"),
                onMouseEnter: /* @__PURE__ */ __name(() => setMenu((prev) => prev ? { ...prev, index } : prev), "onMouseEnter"),
                onClick: /* @__PURE__ */ __name(() => applyCommand(item), "onClick")
              },
              h("span", null, commandLabel(item)),
              item.rawName && item.rawName !== commandLabel(item) ? h("span", { className: "am-cmd-raw", style: RAW_NAME_STYLE }, item.rawName) : null,
              item.confidence ? h(
                "span",
                { className: "am-cmd-badge", style: skillTagStyle(item.confidence) },
                SKILL_CONFIDENCE_LABELS[item.confidence]
              ) : null,
              item.originScope ? h(
                "span",
                { className: "am-cmd-scope", style: SKILL_SCOPE_STYLE },
                SKILL_SCOPE_LABELS[item.originScope]
              ) : null,
              h(
                "span",
                { className: "am-menu-hint" },
                item.description || item.input?.hint || ""
              )
            )
          )
        );
      }
      const sectionLabel = {
        member: "当前协同成员（↑↓ 选择，Enter / Tab 插入）",
        adapter: swarmMode ? "本机智能体（↑↓ 选择，Enter / Tab 插入胶囊，可多次 @ 同类型）" : "本机智能体（↑↓ 选择，自动进入协同模式）",
        file: "项目文件"
      };
      let lastKind = "";
      const rows = [];
      menu.items.forEach((item, index) => {
        if (item.entryKind !== lastKind) {
          lastKind = item.entryKind;
          if (canMentionAgents) {
            rows.push(
              h("div", { key: `sec-${lastKind}`, className: "am-pop-section" }, sectionLabel[lastKind] || "")
            );
          }
        }
        rows.push(
          h(
            "button",
            {
              key: item.key,
              type: "button",
              role: "option",
              className: "am-pop-item",
              "data-active": String(index === menu.index),
              "aria-selected": String(index === menu.index),
              onMouseDown: /* @__PURE__ */ __name((e) => e.preventDefault(), "onMouseDown"),
              onMouseEnter: /* @__PURE__ */ __name(() => setMenu((prev) => prev ? { ...prev, index } : prev), "onMouseEnter"),
              onClick: /* @__PURE__ */ __name(() => applyMention(item), "onClick")
            },
            item.entryKind === "adapter" ? h(AgentFace, { adapterId: item.adapter.id, size: 18 }) : item.entryKind === "member" ? h(AgentFace, { adapterId: item.adapterId, size: 18 }) : null,
            h("span", null, item.label),
            item.hint ? h("span", { className: "am-menu-hint" }, item.hint) : null
          )
        );
      });
      if (menu.loading) {
        rows.push(h("div", { key: "loading", className: "am-pop-empty" }, "搜索项目文件…"));
      } else if (rows.length === 0) {
        rows.push(
          h(
            "div",
            { key: "empty", className: "am-pop-empty" },
            cwd ? "没有匹配的智能体、成员或项目文件" : "当前会话没有工作目录"
          )
        );
      }
      return h("div", { className: "am-pop", ref: popRef, role: "listbox", "aria-label": "选择智能体或文件" }, ...rows);
    }, "renderMenu");
    const placeholderText = swarmMode ? activeSwarm ? "输入协同指令，@成员 或 @智能体 派发任务（↑↓ 回车选择）…" : "输入协同目标，@ 选择智能体（↑↓ 回车确认），Enter 启动 Swarm" : busy ? "Agent 处理中：Enter 入队，Shift+Enter 换行" : `向 ${displayAdapterName(adapterId, props.adapterTitle)} 发送消息（@ 智能体或文件，/swarm 协同）`;
    return h(
      React.Fragment,
      null,
      h(
        "div",
        {
          ref: composerRef,
          className: `am-composer${dragging ? " am-drop" : ""}`,
          onDragOver: /* @__PURE__ */ __name((event) => {
            event.preventDefault();
            setDragging(true);
          }, "onDragOver"),
          onDragLeave: /* @__PURE__ */ __name(() => setDragging(false), "onDragLeave"),
          onDrop: /* @__PURE__ */ __name((event) => {
            event.preventDefault();
            setDragging(false);
            void addFiles(event.dataTransfer?.files);
          }, "onDrop")
        },
        menu ? renderMenu() : null,
        editingSlot ? (() => {
          const resolvedDraft = resolveSwarmSlots(swarmDraft.slots || []);
          const slotIndex = (swarmDraft.slots || []).findIndex((item) => item.id === editingSlot.id);
          const suggestedName = slotIndex >= 0 && resolvedDraft.slotsPayload[slotIndex]?.name || `${editingSlot.adapterId}-1`;
          return h(AgentSlotPopover, {
            slot: editingSlot,
            slotLabel: resolvedDraft.labelById.get(editingSlot.id) || "",
            suggestedName,
            onUpdate: /* @__PURE__ */ __name((patch) => s.updateSwarmSlot(sessionId, editingSlot.id, patch), "onUpdate"),
            onRemove: /* @__PURE__ */ __name(() => {
              setEditingSlotId(null);
              s.removeSwarmSlot(sessionId, editingSlot.id);
            }, "onRemove"),
            onClose: /* @__PURE__ */ __name(() => setEditingSlotId(null), "onClose")
          });
        })() : null,
        swarmMode ? h(SwarmComposerBar, {
          sessionId,
          activeSwarm,
          draftState: swarmDraft,
          editingSlotId,
          onEditSlot: /* @__PURE__ */ __name((nextId) => {
            if (nextId) setMenu(null);
            setEditingSlotId(nextId);
          }, "onEditSlot"),
          onOpenDock: props.onOpenSwarmDock,
          onAddAgent: /* @__PURE__ */ __name((adapter) => addAdapterMention(adapter, null), "onAddAgent"),
          onExitSwarm: props.onExitSwarm
        }) : null,
        attachments.length > 0 ? h(
          "div",
          { className: "am-attach-row" },
          ...attachments.map(
            (item) => h(
              "span",
              { key: item.id, className: "am-chip", title: item.path || item.name },
              item.preview ? h("img", { src: item.preview, alt: "" }) : null,
              h("span", { className: "am-chip-name" }, item.name),
              h(
                "button",
                {
                  type: "button",
                  className: "am-chip-x",
                  title: "移除",
                  onClick: /* @__PURE__ */ __name(() => setAttachments((prev) => prev.filter((entry) => entry.id !== item.id)), "onClick")
                },
                "×"
              )
            )
          )
        ) : null,
        props.queue.length > 0 ? h(
          "div",
          { className: "am-queue" },
          ...props.queue.map(
            (item) => h(
              "div",
              { key: item.id, className: "am-queue-row" },
              h("span", null, "排队"),
              h("span", { className: "am-queue-text", title: item.text }, item.text || "(附件)"),
              h(
                "button",
                { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => props.onSteer(item.id), "onClick") },
                "插队"
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny danger",
                  onClick: /* @__PURE__ */ __name(() => props.onDequeue(item.id), "onClick")
                },
                "移除"
              )
            )
          )
        ) : null,
        h("div", {
          ref: editorRef,
          className: "am-textarea am-editor",
          contentEditable: true,
          suppressContentEditableWarning: true,
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": placeholderText,
          "data-placeholder": placeholderText,
          "data-empty": String(!draft),
          onInput: handleEditorInput,
          onKeyDown,
          onKeyUp,
          onClick: onEditorClick,
          onMouseUp: saveCurrentSelection,
          onBlur: saveCurrentSelection,
          onCompositionStart: /* @__PURE__ */ __name(() => {
            composingRef.current = true;
          }, "onCompositionStart"),
          onCompositionEnd: /* @__PURE__ */ __name(() => {
            composingRef.current = false;
            handleEditorInput();
          }, "onCompositionEnd"),
          onPaste: onEditorPaste
        }),
        error ? h("div", { className: "am-error-inline" }, error) : null,
        h(
          "div",
          { className: "am-bar" },
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "button",
              {
                type: "button",
                className: "am-tool-btn icon-only",
                title: "附加图片或文件",
                onClick: /* @__PURE__ */ __name(() => fileInputRef.current?.click(), "onClick")
              },
              "＋"
            ),
            h("input", {
              ref: fileInputRef,
              type: "file",
              multiple: true,
              style: { display: "none" },
              onChange: /* @__PURE__ */ __name((event) => {
                void addFiles(event.target.files);
                event.target.value = "";
              }, "onChange")
            }),
            props.controls || null
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            busy ? h(
              "button",
              {
                type: "button",
                className: "am-send-circle",
                title: props.stopping ? "正在中断…" : "停止当前回合",
                disabled: Boolean(props.stopping),
                onClick: /* @__PURE__ */ __name(() => props.onCancel(), "onClick")
              },
              props.stopping ? "…" : "■"
            ) : h(
              "button",
              {
                type: "button",
                className: "am-send-circle",
                title: "发送",
                disabled: !draft.trim() && attachments.length === 0,
                onClick: submit
              },
              "↑"
            )
          )
        )
      ),
      h("div", { className: "am-status-row" }, props.meter || null, h(ErrorRow))
    );
  }
  __name(MeshComposer, "MeshComposer");

  // packages/dsh-plugin-agent-mesh/ui/src/components/skill-board.ts
  var CONFIDENCE_RANK2 = { confirmed: 0, expected: 1, "scan-only": 2 };
  var CARD_STYLE = {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "10px",
    border: "0.5px solid var(--dsw-alias-border-neutral,rgba(128,128,128,.28))",
    borderRadius: "10px",
    background: "var(--dsw-alias-bg-elevated,rgba(127,127,127,.04))"
  };
  var ROW_STYLE = {
    display: "flex",
    alignItems: "baseline",
    gap: "6px",
    padding: "3px 0"
  };
  var NAME_STYLE = {
    fontFamily: "ui-monospace,SFMono-Regular,Consolas,monospace",
    fontSize: "12px",
    flex: "none"
  };
  var DESC_STYLE = {
    fontSize: "11px",
    color: "var(--dsw-alias-label-tertiary,#6b7280)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: "1 1 auto",
    minWidth: "0"
  };
  function sortSkills(skills) {
    return skills.slice().sort((a, b) => {
      const rank = (CONFIDENCE_RANK2[a.confidence] ?? 9) - (CONFIDENCE_RANK2[b.confidence] ?? 9);
      if (rank !== 0) return rank;
      const scope = (a.originScope === "project" ? 0 : 1) - (b.originScope === "project" ? 0 : 1);
      if (scope !== 0) return scope;
      return a.displayName.localeCompare(b.displayName);
    });
  }
  __name(sortSkills, "sortSkills");
  function memberCard(member, cwd, onAlign) {
    const entry = readSkillCatalog(member.adapterId, cwd);
    const skills = sortSkills(Array.isArray(entry?.skills) ? entry.skills : []);
    const counts = { confirmed: 0, expected: 0, "scan-only": 0 };
    for (const skill of skills) counts[skill.confidence] = (counts[skill.confidence] || 0) + 1;
    const summary = skills.length === 0 ? "暂无条目" : `已确认 ${counts.confirmed} · 预计 ${counts.expected} · 仅目录 ${counts["scan-only"]}`;
    return h(
      "div",
      { key: member.memberId, style: CARD_STYLE },
      h(
        "div",
        { style: { display: "flex", alignItems: "center", gap: "6px" } },
        h(AgentFace, { adapterId: member.adapterId, size: 16 }),
        h("strong", { style: { fontSize: "12px" } }, `@${member.name}`),
        h("span", { className: "am-notice", style: { fontSize: "11px" } }, displayAdapterName(member.adapterId)),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            style: { marginLeft: "auto" },
            title: "重新扫描该 Agent 在当前目录能看到的 Skill",
            onClick: /* @__PURE__ */ __name(() => void refreshSkillCatalog(member.adapterId, cwd), "onClick")
          },
          "刷新"
        )
      ),
      h("div", { className: "am-notice", style: { fontSize: "11px" } }, `${summary} · ${shorten(cwd || "（无工作目录）", 64)}`),
      skillCatalogStatusNode(member.adapterId, cwd),
      skills.map(
        (skill) => h(
          "div",
          { key: `${member.memberId}:${skill.rawName}`, style: ROW_STYLE },
          h("span", { style: NAME_STYLE }, skill.displayName),
          h("span", { style: skillTagStyle(skill.confidence) }, SKILL_CONFIDENCE_LABELS[skill.confidence] || skill.confidence),
          skill.originScope ? h("span", { style: SKILL_SCOPE_STYLE }, SKILL_SCOPE_LABELS[skill.originScope] || skill.originScope) : null,
          h("span", { style: DESC_STYLE, title: skill.description || skill.rawName }, skill.description || "—"),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              title: `把一条对齐留言预填到看板输入框：${skillInvokeText(skill.rawName)}`,
              onClick: /* @__PURE__ */ __name(() => onAlign(member, skill), "onClick")
            },
            "对齐"
          )
        )
      )
    );
  }
  __name(memberCard, "memberCard");
  function SkillBoardTab(props) {
    const s = useMeshStore();
    const { members, cwdFor, onAlign } = props;
    const pairs = members.map((member) => `${member.adapterId}\0${cwdFor(member)}`);
    const pairKey = pairs.join("");
    React.useEffect(() => {
      for (const member of members) {
        const cwd = cwdFor(member);
        if (member.adapterId && cwd) void ensureSkillCatalog(member.adapterId, cwd);
      }
    }, [pairKey]);
    return h(
      "div",
      { className: "am-dock-body", style: { display: "flex", flexDirection: "column", gap: "8px" } },
      h(
        "div",
        { className: "am-head-row" },
        h("span", { className: "am-notice" }, "每个 Agent 自己通告的可用 Skill；「对齐」只预填留言，不直接发送"),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            onClick: /* @__PURE__ */ __name(() => {
              for (const member of members) {
                const cwd = cwdFor(member);
                if (member.adapterId && cwd) void refreshSkillCatalog(member.adapterId, cwd);
              }
            }, "onClick")
          },
          "全部刷新"
        )
      ),
      members.length === 0 ? h("span", { className: "am-notice" }, "协同里还没有成员。") : members.map((member) => memberCard(member, cwdFor(member), onAlign))
    );
  }
  __name(SkillBoardTab, "SkillBoardTab");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-history.ts
  function buildHistoryFeed(events, sessionId) {
    const feed = [];
    let seq = 0;
    const nextId = /* @__PURE__ */ __name(() => `history-${sessionId}-${++seq}`, "nextId");
    const appendText = /* @__PURE__ */ __name((role, text) => {
      const last = feed[feed.length - 1];
      if (last && last.role === role) {
        feed[feed.length - 1] = { ...last, text: last.text + text };
        return;
      }
      feed.push({ id: nextId(), role, text });
    }, "appendText");
    for (const event of events) {
      switch (event.type) {
        case "thought_delta":
          appendText("thought", event.text);
          break;
        case "text_delta":
          appendText("assistant", event.text);
          break;
        case "tool_call":
          feed.push({
            id: event.toolCallId || nextId(),
            role: "tool",
            text: event.title || event.kind || "工具调用",
            toolCallId: event.toolCallId,
            ...event.status ? { status: event.status } : {},
            ...event.kind ? { kind: event.kind } : {},
            ...event.content ? { content: event.content } : {}
          });
          break;
        case "tool_update": {
          const index = feed.findIndex(
            (message) => message.role === "tool" && message.toolCallId === event.toolCallId
          );
          if (index >= 0) {
            feed[index] = {
              ...feed[index],
              ...event.title ? { text: event.title } : {},
              ...event.status ? { status: event.status } : {},
              ...event.content ? { content: event.content } : {}
            };
          }
          break;
        }
        case "permission_requested":
          feed.push({ id: nextId(), role: "tool", text: `等待授权：${event.title}`, status: "pending" });
          break;
        default:
          break;
      }
    }
    return feed;
  }
  __name(buildHistoryFeed, "buildHistoryFeed");
  function shortCommit(commit) {
    return commit ? commit.slice(0, 12) : "未捕获";
  }
  __name(shortCommit, "shortCommit");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-activity-tab.ts
  function SwarmActivityTab(props) {
    const {
      orderedMembers,
      inspectedMember,
      inspectedFeed,
      inspectedPlan,
      postText,
      setPostText,
      pending,
      selectedVersion,
      versionView,
      versionFeed,
      onSelectVersion,
      sendPost,
      inspectMember,
      openMemberDiff,
      diffState
    } = props;
    const versions = inspectedMember?.sessionHistory ?? [];
    const activeVersion = inspectedMember?.activeVersion ?? 1;
    const viewedVersion = versions.some((entry) => entry.version === selectedVersion) ? selectedVersion : activeVersion;
    const history = versionView;
    return h(
      "div",
      { className: "am-dock-body" },
      h(
        "div",
        { className: "am-member-strip" },
        ...orderedMembers.map(
          (member) => h(
            "button",
            {
              key: member.name,
              type: "button",
              className: "am-member-pill",
              "data-active": String(inspectedMember?.name === member.name),
              onClick: /* @__PURE__ */ __name(() => inspectMember(member.name, "activity"), "onClick")
            },
            h(AgentFace, { adapterId: member.adapterId, size: 14 }),
            h("span", null, `@${member.name}`),
            member.depth >= 2 ? h("span", { className: "am-tag" }, "子") : null,
            h(StatusPill, { status: member.state, dotOnly: true })
          )
        )
      ),
      inspectedMember ? h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "am-tree-row", style: { flex: "none" } },
          h(
            "div",
            { className: "am-head-row" },
            h(
              "div",
              { className: "am-row-title" },
              h(AgentFace, { adapterId: inspectedMember.adapterId, size: 18 }),
              `@${inspectedMember.name}`,
              h("span", { className: "am-tag" }, depthLabel(inspectedMember.depth)),
              h(StatusPill, { status: inspectedMember.state }),
              history ? h("span", { className: "am-tag" }, `只读 v${history.version}`) : null
            ),
            h(
              "div",
              { className: "am-ctrl-group", style: { flexWrap: "nowrap" } },
              versions.length > 0 ? h(
                "select",
                {
                  className: "am-select am-version-select",
                  style: { maxWidth: "150px" },
                  title: "切换会话版本：历史版本只读回看，不触发任何 ACP 调用",
                  value: String(viewedVersion),
                  onChange: /* @__PURE__ */ __name((e) => onSelectVersion(inspectedMember.name, Number(e.target.value)), "onChange")
                },
                ...versions.map(
                  (entry) => h(
                    "option",
                    { key: entry.version, value: String(entry.version) },
                    `v${entry.version}${entry.version === activeVersion ? " · 当前" : " · 只读"}`
                  )
                )
              ) : null,
              !history && inspectedMember.branch && inspectedMember.sessionId ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny",
                  onClick: /* @__PURE__ */ __name(() => openMemberDiff(inspectedMember), "onClick")
                },
                "Diff"
              ) : null
            )
          ),
          h(
            "div",
            { className: "am-row-hint" },
            [
              displayAdapterName(inspectedMember.adapterId),
              inspectedMember.model || null,
              inspectedMember.reasoningEffort ? `推理:${localizeOption(EFFORT_LABELS, inspectedMember.reasoningEffort, inspectedMember.reasoningEffort)}` : null,
              inspectedMember.spawnedBy ? `由 @${inspectedMember.spawnedBy} 分发` : null,
              inspectedMember.branch ? `工作树 ${inspectedMember.branch}` : null
            ].filter(Boolean).join(" · ")
          )
        ),
        history ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-history-banner", style: { padding: "6px 8px" } },
            `只读回看 v${history.version} · commit ${shortCommit(history.worktreeCommit)}`,
            history.reason ? ` · 原因：${history.reason}` : "",
            ` · ${history.createdAt}`
          ),
          history.loading ? h("div", { className: "am-empty-card" }, "正在读取历史对话记录…") : history.error ? h("div", { className: "am-empty-card" }, `无法读取历史记录：${history.error}`) : versionFeed.length > 0 ? h(TranscriptView, {
            messages: versionFeed,
            adapterId: inspectedMember.adapterId,
            pair: `history:${history.sessionId}`,
            className: "am-mesh-body"
          }) : h("div", { className: "am-empty-card" }, "该版本没有已保存的对话记录。")
        ) : h(
          React.Fragment,
          null,
          inspectedPlan.length > 0 ? h(PlanBlock, { entries: inspectedPlan }) : null,
          diffState.member === inspectedMember.name && diffState.text ? h("pre", { className: "am-diff-box" }, diffState.text) : null,
          inspectedFeed.length > 0 ? h(TranscriptView, {
            messages: inspectedFeed,
            adapterId: inspectedMember.adapterId,
            pair: inspectedMember.sessionId || inspectedMember.name,
            ...inspectedMember.sessionId ? { streamScope: `feed:${inspectedMember.sessionId}` } : {},
            className: "am-mesh-body"
          }) : h(
            "div",
            { className: "am-empty-card" },
            inspectedMember.sessionId ? "暂无实时输出记录，成员开始工作后会在这里实时流式展示工具调用与回复。" : "该成员尚未建立活动会话。"
          ),
          h(
            "div",
            { className: "am-ctrl-group", style: { flexWrap: "nowrap", flex: "none" } },
            h("input", {
              className: "am-input",
              style: { flex: "1", minWidth: "100px", height: "28px" },
              value: postText,
              placeholder: `直接 @${inspectedMember.name} 追加指令…`,
              onChange: /* @__PURE__ */ __name((e) => setPostText(e.target.value), "onChange"),
              onKeyDown: /* @__PURE__ */ __name((e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
                  e.preventDefault();
                  if (postText.trim()) void sendPost(inspectedMember.name);
                }
              }, "onKeyDown")
            }),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                disabled: Boolean(pending) || !postText.trim(),
                onClick: /* @__PURE__ */ __name(() => void sendPost(inspectedMember.name), "onClick")
              },
              "发送"
            )
          )
        )
      ) : null
    );
  }
  __name(SwarmActivityTab, "SwarmActivityTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-board-tab.ts
  function SwarmBoardTab(props) {
    const {
      detail,
      orderedMembers,
      memberByName,
      boardFilter,
      setBoardFilter,
      boardMember,
      setBoardMember,
      boardQuery,
      setBoardQuery,
      postText,
      setPostText,
      postTarget,
      setPostTarget,
      pending,
      sendPost
    } = props;
    const filteredPosts = (detail.board || []).filter((post) => {
      if (boardFilter === "attention") {
        const important = post.priority === "urgent" || post.kind === "blocker" || post.kind === "question" || post.kind === "review_request";
        if (!important) return false;
      }
      if (boardMember) {
        const hit = post.sender === boardMember || (post.mentions || []).includes(boardMember) || (post.mentions || []).includes("all");
        if (!hit) return false;
      }
      if (boardQuery.trim()) {
        const q = boardQuery.trim().toLowerCase();
        const hay = `#${post.seq} ${post.sender || ""} ${(post.mentions || []).join(" ")} ${post.kind} ${post.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return h(
      "div",
      { className: "am-dock-body" },
      h(
        "div",
        { className: "am-board-toolbar" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-on": String(boardFilter === "all"),
            onClick: /* @__PURE__ */ __name(() => setBoardFilter("all"), "onClick")
          },
          "全部"
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-on": String(boardFilter === "attention"),
            onClick: /* @__PURE__ */ __name(() => setBoardFilter("attention"), "onClick")
          },
          "需关注"
        ),
        boardMember ? (() => {
          const filterMember = memberByName.get(boardMember);
          return h(
            "span",
            {
              className: "am-board-pill",
              "data-adapter": filterMember?.adapterId || ""
            },
            filterMember?.adapterId ? h(AgentFace, { adapterId: filterMember.adapterId, size: 14 }) : null,
            h("span", null, `@${boardMember}`),
            h(
              "button",
              { type: "button", className: "am-chip-x", onClick: /* @__PURE__ */ __name(() => setBoardMember(""), "onClick") },
              "×"
            )
          );
        })() : null,
        h("input", {
          className: "am-input",
          style: { flex: "1", minWidth: "110px", height: "24px" },
          value: boardQuery,
          placeholder: "搜索留言…",
          onChange: /* @__PURE__ */ __name((e) => setBoardQuery(e.target.value), "onChange")
        })
      ),
      filteredPosts.length === 0 ? h("div", { className: "am-empty-card" }, "没有匹配的留言。") : h(
        "div",
        { className: "am-swarm-board" },
        ...filteredPosts.map((post) => {
          const senderMember = post.sender ? memberByName.get(post.sender) : null;
          return h(
            "div",
            {
              key: post.seq,
              className: "am-post",
              "data-kind": post.kind || "",
              "data-urgent": String(post.priority === "urgent")
            },
            h(
              "div",
              { className: "am-post-head" },
              h("span", { className: "am-post-seq" }, `#${post.seq}`),
              h(BoardAgentCapsule, {
                name: post.sender,
                adapterId: senderMember?.adapterId || "",
                onClick: post.sender ? () => setBoardMember(post.sender) : void 0
              }),
              h("span", { className: "am-arrow" }, "→"),
              ...(post.mentions || []).map((target) => {
                const targetMember = target !== "all" ? memberByName.get(target) : null;
                return h(BoardAgentCapsule, {
                  key: target,
                  name: target,
                  adapterId: targetMember?.adapterId || "",
                  onClick: target !== "all" ? () => setBoardMember(target) : void 0
                });
              }),
              h(
                "span",
                { className: "am-post-meta-right" },
                h(
                  "span",
                  { className: "am-post-kind", "data-kind": post.kind || "" },
                  POST_KIND_LABELS[post.kind] || post.kind
                ),
                post.priority === "urgent" ? h(StatusPill, { tone: "err", label: "紧急" }) : null
              )
            ),
            h("div", { className: "am-post-body" }, h(getMarkdown(), { text: post.body }))
          );
        })
      ),
      h(
        "div",
        { className: "am-ctrl-group", style: { flexWrap: "nowrap", marginTop: "auto", paddingTop: "6px" } },
        h(
          "select",
          {
            className: "am-select",
            style: { width: "104px", flex: "none", height: "28px" },
            value: postTarget,
            onChange: /* @__PURE__ */ __name((e) => setPostTarget(e.target.value), "onChange")
          },
          h("option", { value: SWARM_COORDINATOR }, "@coordinator"),
          h("option", { value: "all" }, "@all"),
          ...orderedMembers.filter((m) => m.name !== SWARM_COORDINATOR && m.state !== "killed").map((m) => h("option", { key: m.name, value: m.name }, `@${m.name}`))
        ),
        h("input", {
          className: "am-input",
          style: { flex: "1", minWidth: "80px", height: "28px" },
          value: postText,
          placeholder: "发消息到看板（支持 @成员名）…",
          onChange: /* @__PURE__ */ __name((e) => setPostText(e.target.value), "onChange"),
          onKeyDown: /* @__PURE__ */ __name((e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
              e.preventDefault();
              if (postText.trim()) void sendPost();
            }
          }, "onKeyDown")
        }),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            disabled: Boolean(pending) || !postText.trim(),
            onClick: /* @__PURE__ */ __name(() => void sendPost(), "onClick")
          },
          "发送"
        )
      )
    );
  }
  __name(SwarmBoardTab, "SwarmBoardTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/topology.ts
  var TOPO_NODE_W = 124;
  var TOPO_NODE_H = 104;
  var TOPO_AVATAR_R = 25;
  var TOPO_GAP_X = 24;
  var TOPO_GAP_Y = 48;
  var TOPO_PAD_X = 16;
  var TOPO_PAD_Y = 12;
  var TOPO_STATUS_META = {
    working: { label: "工作中", color: "#f59e0b" },
    waiting: { label: "待命中", color: "#22c55e" },
    queued: { label: "等待中", color: "#6b7280" },
    spawning: { label: "启动中", color: "#f59e0b" },
    proposed: { label: "提案待审", color: "#9ca3af" },
    failed: { label: "失败", color: "#dc2626" },
    killed: { label: "已终止", color: "#9ca3af" }
  };
  var SwarmTopologyInner = /* @__PURE__ */ __name(function SwarmTopology(props) {
    const members = props.members || [];
    const edges = props.edges || [];
    if (members.length === 0) return null;
    const rows = [];
    for (const member of members) {
      const depth = Number(member.depth) || 0;
      if (!rows[depth]) rows[depth] = [];
      rows[depth].push(member);
    }
    const levels = rows.filter(Boolean).map((row) => row.slice().sort((a, b) => a.name.localeCompare(b.name)));
    const innerWidth = Math.max(
      TOPO_NODE_W,
      ...levels.map((row) => row.length * TOPO_NODE_W + (row.length - 1) * TOPO_GAP_X)
    );
    const width = innerWidth + TOPO_PAD_X * 2;
    const height = levels.length * TOPO_NODE_H + (levels.length - 1) * TOPO_GAP_Y + TOPO_PAD_Y * 2;
    const boxes = /* @__PURE__ */ new Map();
    levels.forEach((row, rowIndex) => {
      const rowWidth = row.length * TOPO_NODE_W + (row.length - 1) * TOPO_GAP_X;
      const left = TOPO_PAD_X + (innerWidth - rowWidth) / 2;
      row.forEach((member, index) => {
        boxes.set(member.name, {
          x: left + index * (TOPO_NODE_W + TOPO_GAP_X),
          y: TOPO_PAD_Y + rowIndex * (TOPO_NODE_H + TOPO_GAP_Y),
          member
        });
      });
    });
    const markerId = `am-arrow-${props.id || "swarm"}`;
    const shadowId = `am-topo-shadow-${props.id || "swarm"}`;
    const lines = edges.filter((edge) => boxes.has(edge.from) && boxes.has(edge.to));
    const existingPairs = new Set(lines.map((edge) => edge.pairKey));
    const spawnLinks = members.filter(
      (member) => {
        if (!member.spawnedBy || !boxes.has(member.spawnedBy) || !boxes.has(member.name)) {
          return false;
        }
        const pairKey = [member.spawnedBy, member.name].sort().join("|");
        return !existingPairs.has(pairKey);
      }
    ).map((member) => ({ from: member.spawnedBy, to: member.name }));
    const renderNodeAvatarArt = /* @__PURE__ */ __name((adapterId, cx, cy) => {
      const mascotUrl = pixelMascotUrl(adapterId);
      if (mascotUrl) {
        return h("image", {
          href: mascotUrl,
          x: cx - 17,
          y: cy - 17,
          width: 34,
          height: 34,
          className: "am-topo-mascot",
          preserveAspectRatio: "xMidYMid meet"
        });
      }
      const id = adapterId === "dsh-native" ? "dsh" : adapterId;
      const mark = MARKS[id];
      if (mark?.image) {
        return h("image", {
          href: mark.image,
          x: cx - 14,
          y: cy - 14,
          width: 28,
          height: 28
        });
      }
      if (mark?.paths) {
        return h(
          "g",
          { transform: `translate(${cx - 12}, ${cy - 12})` },
          ...mark.paths.map((part, idx) => h("path", { key: idx, d: part.d, fill: part.fill }))
        );
      }
      if (mark?.d) {
        return h(
          "g",
          { transform: `translate(${cx - 12}, ${cy - 12})` },
          h("path", { d: mark.d, fill: mark.fill })
        );
      }
      return h(
        "text",
        { x: cx, y: cy + 5, textAnchor: "middle", className: "am-topo-name" },
        String(adapterId || "?").slice(0, 1).toUpperCase()
      );
    }, "renderNodeAvatarArt");
    return h(
      "svg",
      {
        className: "am-topo",
        viewBox: `0 0 ${width} ${height}`,
        role: "img",
        "aria-label": "成员信号流拓扑"
      },
      h(
        "defs",
        null,
        h(
          "marker",
          {
            id: markerId,
            viewBox: "0 0 10 10",
            refX: 8,
            refY: 5,
            markerWidth: 6,
            markerHeight: 6,
            orient: "auto-start-reverse"
          },
          h("path", { d: "M0 0L10 5L0 10z", fill: "currentColor" })
        ),
        h(
          "filter",
          { id: shadowId, x: "-30%", y: "-30%", width: "160%", height: "170%" },
          h("feDropShadow", {
            dx: 0,
            dy: 2,
            stdDeviation: 3.5,
            floodColor: "#000000",
            floodOpacity: 0.11
          })
        )
      ),
      ...(() => {
        const buildConnectorPath = /* @__PURE__ */ __name((from, to) => {
          const sameRow = from.y === to.y;
          if (sameRow) {
            const cy = from.y + TOPO_AVATAR_R + 4;
            const leftToRight = from.x < to.x;
            const x12 = from.x + TOPO_NODE_W / 2 + (leftToRight ? TOPO_AVATAR_R + 6 : -(TOPO_AVATAR_R + 6));
            const x22 = to.x + TOPO_NODE_W / 2 + (leftToRight ? -(TOPO_AVATAR_R + 6) : TOPO_AVATAR_R + 6);
            const midX = (x12 + x22) / 2;
            return { d: `M ${x12} ${cy} Q ${midX} ${cy - 14}, ${x22} ${cy}`, sameRow: true };
          }
          const down = to.y >= from.y;
          const x1 = from.x + TOPO_NODE_W / 2;
          const y1 = down ? from.y + TOPO_NODE_H - 2 : from.y + 2;
          const x2 = to.x + TOPO_NODE_W / 2;
          const y2 = down ? to.y + 2 : to.y + TOPO_NODE_H - 2;
          const midY = (y1 + y2) / 2;
          return { d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`, sameRow: false };
        }, "buildConnectorPath");
        return [
          ...spawnLinks.map((link) => {
            const from = boxes.get(link.from);
            const to = boxes.get(link.to);
            const { d } = buildConnectorPath(from, to);
            return h(
              "path",
              {
                key: `spawn:${link.from}->${link.to}`,
                className: "am-topo-spawn",
                d
              },
              h("title", null, `${link.from} 分发了 ${link.to}`)
            );
          }),
          ...lines.map((edge) => {
            const from = boxes.get(edge.from);
            const to = boxes.get(edge.to);
            const { d, sameRow } = buildConnectorPath(from, to);
            return h(
              "path",
              {
                key: edge.pairKey,
                className: `am-topo-edge${sameRow ? " peer" : ""}${edge.paused ? " paused" : ""}`,
                d,
                "data-pair": edge.pairKey,
                markerEnd: edge.directed ? `url(#${markerId})` : void 0
              },
              h(
                "title",
                null,
                `${edge.from} ${edge.directed ? "→" : "↔"} ${edge.to} · ${edge.hops} 次往返${edge.paused ? ` · 已暂停：${edge.pauseReason || "未知原因"}` : ""}`
              )
            );
          })
        ];
      })(),
      ...[...boxes.values()].map((box) => {
        const cx = box.x + TOPO_NODE_W / 2;
        const cy = box.y + TOPO_AVATAR_R + 4;
        const st = TOPO_STATUS_META[box.member.state] || {
          label: STATUS_LABELS[box.member.state] || String(box.member.state || ""),
          color: "#9ca3af"
        };
        const statusApproxHalf = (st.label.length * 11.5 + 14) / 2;
        return h(
          "g",
          {
            key: box.member.name,
            className: "am-topo-node",
            "data-role": box.member.role,
            "data-depth": String(box.member.depth ?? 0),
            "data-state": box.member.state,
            "data-adapter": box.member.adapterId,
            "data-clickable": String(Boolean(props.onSelectMember)),
            "data-selected": String(props.selectedName === box.member.name),
            onClick: props.onSelectMember ? () => props.onSelectMember?.(box.member.name) : void 0
          },
          h(
            "title",
            null,
            `@${box.member.name} · d${box.member.depth} · ${displayAdapterName(box.member.adapterId)}${box.member.model ? ` · ${box.member.model}` : ""} · ${st.label}${box.member.sessionTurnCount ? ` · ${box.member.sessionTurnCount} 轮` : ""}${box.member.scopeSummary ? `
分工：${box.member.scopeSummary}` : ""}${box.member.branch ? `
分支：${box.member.branch}` : ""}`
          ),
          h("circle", {
            className: "am-topo-avatar-bg",
            cx,
            cy,
            r: TOPO_AVATAR_R,
            filter: `url(#${shadowId})`
          }),
          renderNodeAvatarArt(box.member.adapterId, cx, cy),
          h(
            "text",
            {
              className: "am-topo-name",
              x: cx,
              y: box.y + 72,
              textAnchor: "middle"
            },
            `@${shorten(box.member.name, 14)}`
          ),
          h("circle", {
            className: "am-topo-status-dot",
            cx: cx - statusApproxHalf + 4,
            cy: box.y + 86.5,
            r: 3.5,
            fill: st.color
          }),
          h(
            "text",
            {
              className: "am-topo-status",
              x: cx + 6,
              y: box.y + 90,
              textAnchor: "middle"
            },
            st.label
          )
        );
      })
    );
  }, "SwarmTopology");
  var swarmTopologyMemo = null;
  function getSwarmTopology() {
    return swarmTopologyMemo ??= memoComponent(SwarmTopologyInner);
  }
  __name(getSwarmTopology, "getSwarmTopology");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-signals.ts
  function memberSignals(member, detail, s) {
    const activity = member.sessionId && s?.activityBySession.get(member.sessionId) || null;
    const planEntry = (activity?.plan || []).find((entry) => entry.status === "in_progress");
    const approval = s?.pendingApprovals.find((item) => item.sessionId === member.sessionId) || null;
    const board = detail.board || [];
    const undelivered = board.filter(
      (post) => post.seq > member.deliveredSeq && post.seq <= member.pendingWakeSeq && post.sender !== member.name
    );
    const lastUndelivered = undelivered[undelivered.length - 1] || null;
    const ownLast = [...board].reverse().find((post) => post.sender === member.name) || null;
    const asksCoordinator = member.state === "waiting" && ownLast && (ownLast.kind === "question" || ownLast.kind === "blocker") && (ownLast.mentions || []).includes(SWARM_COORDINATOR);
    return {
      doing: activity?.lastTool?.title || "",
      plan: planEntry?.content || "",
      blocked: approval ? `等待审批：${approval.title}` : asksCoordinator ? "等协调者回复" : "",
      waitingFor: lastUndelivered ? lastUndelivered.sender || "你" : ""
    };
  }
  __name(memberSignals, "memberSignals");
  function directedEdges(detail) {
    const board = detail.board || [];
    const members = new Map(
      (detail.members || []).map((member) => [member.name, member])
    );
    const result = [];
    for (const edge of detail.edges || []) {
      const [a, b] = String(edge.pairKey || "").split("|");
      if (!a || !b) continue;
      let from = "";
      for (let index = board.length - 1; index >= 0; index -= 1) {
        const post = board[index];
        if (post.sender === a && (post.mentions || []).includes(b)) {
          from = a;
          break;
        }
        if (post.sender === b && (post.mentions || []).includes(a)) {
          from = b;
          break;
        }
      }
      if (!from) {
        if (members.get(b)?.spawnedBy === a) from = a;
        else if (members.get(a)?.spawnedBy === b) from = b;
      }
      result.push({
        pairKey: edge.pairKey,
        from: from || a,
        to: from === a ? b : from === b ? a : b,
        directed: Boolean(from),
        hops: edge.totalHops || 0,
        paused: Boolean(edge.paused),
        pauseReason: edge.pauseReason || ""
      });
    }
    return result;
  }
  __name(directedEdges, "directedEdges");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-member-card.ts
  function pausable(props) {
    const member = props.member;
    if (member.role === "coordinator") return false;
    return member.state !== "killed" && member.state !== "proposed" && member.state !== "spawning";
  }
  __name(pausable, "pausable");
  function canSpawnChild(props) {
    const member = props.member;
    return Number(member.depth) < 2 && member.state !== "killed" && member.state !== "proposed";
  }
  __name(canSpawnChild, "canSpawnChild");
  var GATE_LABELS = {
    review_request: "评审",
    result: "结果"
  };
  function SwarmMemberCard(props) {
    const {
      s,
      swarmId,
      member,
      detail,
      compact,
      selected,
      pending,
      coldResumeEnabled,
      selectedVersion,
      run,
      onInspect,
      onOpenBoard,
      onOpenDiff,
      onPause,
      onResume,
      onSelectVersion,
      onAddChild,
      onDiffMerge
    } = props;
    const signals = memberSignals(member, detail, s);
    const versions = member.sessionHistory ?? [];
    const activeVersion = member.activeVersion ?? 1;
    const viewedVersion = versions.some((entry) => entry.version === selectedVersion) ? selectedVersion : activeVersion;
    const viewed = versions.find((entry) => entry.version === viewedVersion);
    const health = detail.worktreeHealth?.[member.name];
    const gate = props.gate ?? detail.gates?.[member.name] ?? null;
    const paused = member.state === "stopped";
    const showGreenGate = Boolean(gate?.passed && gate.unmerged && member.worktreePath && member.sessionId);
    const canControl = pausable(props);
    const lines = [];
    if (signals.doing) lines.push(["doing", `在做：${signals.doing}`]);
    if (signals.plan) lines.push(["plan", `计划：${signals.plan}`]);
    if (signals.blocked) lines.push(["blocked", signals.blocked]);
    if (signals.waitingFor) lines.push(["waiting", `等 @${signals.waitingFor}`]);
    if (member.lastError) lines.push(["blocked", `错误：${member.lastError}`]);
    if (health && health.state !== "ok") {
      lines.push([
        "worktree",
        `工作树${health.state === "missing" ? "缺失" : "无效"}：${health.message || "未提供诊断"}（不会静默改用主目录）`
      ]);
    }
    if (member.state === "proposed") lines.push(["plan", `提案：${member.brief || member.scopeSummary || "待审"}`]);
    if (paused) {
      lines.push([
        "paused",
        "已暂停：唤醒已屏蔽，点击「继续」按挂起游标续推未送达的消息"
      ]);
    }
    if (gate && !showGreenGate) {
      lines.push([
        "gate",
        gate.passed ? "门禁已通过（工作树暂无未合并改动）" : `门禁未通过：${gate.failedCommand || "verify 命令失败"}`
      ]);
    }
    if (viewed && viewed.version !== activeVersion) {
      lines.push([
        "history",
        `只读回看 v${viewed.version} · commit ${shortCommit(viewed.worktreeCommit)}`
      ]);
    }
    return h(
      "div",
      {
        key: member.name,
        className: "am-tree-row",
        "data-depth": String(Math.min(2, Number(member.depth) || 0)),
        "data-selected": String(selected),
        "data-proposed": String(member.state === "proposed"),
        "data-paused": String(paused),
        "data-gate": showGreenGate ? "passed" : gate ? "failed" : void 0
      },
      h(
        "div",
        { className: "am-row-main", style: { gap: "8px" } },
        h(AgentFace, { adapterId: member.adapterId, size: 18 }),
        h(
          "div",
          { className: "am-row-text" },
          h(
            "div",
            { className: "am-row-title", style: { flexWrap: "wrap" } },
            `@${member.name}`,
            h("span", { className: "am-tag" }, depthLabel(member.depth)),
            h(StatusPill, { status: member.state }),
            showGreenGate ? h(
              "span",
              {
                className: "am-gate-badge",
                "data-role": "gate",
                title: `WorktreeGate 通过 · ${GATE_LABELS[gate?.kind ?? ""] || gate?.kind} · ${gate?.durationMs ?? 0}ms${gate?.changedFiles ? ` · ${gate.changedFiles} 个文件待合并` : ""}`
              },
              "门禁通过"
            ) : null
          ),
          h(
            "div",
            { className: "am-row-hint" },
            [
              displayAdapterName(member.adapterId),
              member.model || null,
              member.reasoningEffort ? `推理:${localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort)}` : null,
              member.spawnedBy ? `由 @${member.spawnedBy} 分发` : null,
              member.branch ? `工作树 ${member.branch}` : null
            ].filter(Boolean).join(" · ")
          ),
          member.worktreePath ? h(
            "div",
            { className: "am-row-hint", title: member.worktreePath },
            `Worktree 状态：${member.branch || "(detached)"} · ${member.worktreePath}`
          ) : null
        )
      ),
      ...lines.map(
        ([kind, text], idx) => h("div", { key: idx, className: "am-line", "data-kind": kind, title: text }, text)
      ),
      h(
        "div",
        { className: "am-ctrl-group", style: { marginTop: "2px" } },
        versions.length > 0 ? h(
          "select",
          {
            className: "am-select am-version-select",
            style: { maxWidth: "132px", height: "24px" },
            title: "切换会话版本（历史版本只读回看）",
            value: String(viewedVersion),
            onChange: /* @__PURE__ */ __name((e) => onSelectVersion(member.name, Number(e.target.value)), "onChange")
          },
          ...versions.map(
            (entry) => h(
              "option",
              { key: entry.version, value: String(entry.version) },
              `v${entry.version}${entry.version === activeVersion ? " · 当前" : " · 只读"}`
            )
          )
        ) : null,
        canControl ? h(
          "button",
          {
            type: "button",
            className: paused ? "am-btn tiny primary" : "am-btn tiny",
            "data-role": paused ? "resume" : "pause",
            disabled: Boolean(pending),
            title: paused ? "恢复为待命，并按挂起游标续推未送达的留言" : "取消该成员正在运行的 ACP 回合并暂停，暂停期间不再被唤醒",
            onClick: /* @__PURE__ */ __name(() => paused ? onResume?.(member.name) : onPause?.(member.name), "onClick")
          },
          paused ? "继续" : "暂停"
        ) : null,
        canSpawnChild(props) ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-role": "add-child",
            disabled: Boolean(pending),
            title: `以 @${member.name} 为上级新增一个子节点（depth ${Number(member.depth) + 1}）`,
            onClick: /* @__PURE__ */ __name(() => onAddChild?.(member.name), "onClick")
          },
          "+ 子节点"
        ) : null,
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            onClick: /* @__PURE__ */ __name(() => onInspect(member.name, "activity"), "onClick")
          },
          "实时过程"
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            onClick: /* @__PURE__ */ __name(() => onOpenBoard(member.name), "onClick")
          },
          "看板"
        ),
        coldResumeEnabled && member.state === "waiting" && !member.sessionId ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            "data-action": "resume-cold-member",
            disabled: Boolean(pending),
            title: health && health.state !== "ok" ? health.message || "工作树异常，继续会被拒绝并给出诊断" : "为该成员创建新 ACP 会话并衔接留言板游标",
            onClick: /* @__PURE__ */ __name(() => onResume?.(member.name), "onClick")
          },
          "继续"
        ) : null,
        showGreenGate ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            "data-role": "diff-merge",
            disabled: Boolean(pending),
            title: "查看工作树 Diff 并做一次保守的合并预检（dry-run，不真正合并）",
            onClick: /* @__PURE__ */ __name(() => onDiffMerge?.(member), "onClick")
          },
          "Diff & 合并"
        ) : null,
        member.branch && member.sessionId ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => onOpenDiff(member), "onClick")
          },
          "Diff"
        ) : null,
        !compact && member.role !== "coordinator" && member.state !== "killed" && member.state !== "proposed" ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            title: "保留工作树并轮换到全新上下文会话",
            onClick: /* @__PURE__ */ __name(() => void run("轮换会话", async () => {
              await s?.swarmAction(
                swarmId,
                `/members/${encodeURIComponent(member.name)}/rollover`,
                {}
              );
              await s?.refreshSwarms();
            }), "onClick")
          },
          "轮换"
        ) : null,
        !compact && member.role !== "coordinator" && member.state !== "killed" && member.state !== "proposed" ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny danger",
            disabled: Boolean(pending),
            title: "停止该成员及其分发的子 Agent（保留工作树）",
            onClick: /* @__PURE__ */ __name(() => void run("移除成员", async () => {
              await s?.swarmAction(
                swarmId,
                `/members/${encodeURIComponent(member.name)}/retire`,
                {}
              );
              await s?.refreshSwarms();
            }), "onClick")
          },
          "移除"
        ) : null
      )
    );
  }
  __name(SwarmMemberCard, "SwarmMemberCard");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-proposal-card.ts
  function draftOf(member) {
    return {
      adapterId: member.adapterId,
      model: member.model || "",
      reasoningEffort: member.reasoningEffort || "",
      permission: member.permission,
      workspaceMode: member.workspaceMode,
      brief: member.brief || member.scopeSummary || ""
    };
  }
  __name(draftOf, "draftOf");
  function withCurrent(options, current) {
    if (!current || options.some((option) => option.id === current)) return options;
    return [{ id: current, label: current }, ...options];
  }
  __name(withCurrent, "withCurrent");
  function adapterOptions(adapters, current) {
    if (!current || adapters.some((adapter) => adapter.id === current)) return adapters;
    return [
      {
        id: current,
        title: current,
        tier: "native-acp",
        protocol: "acp",
        primary: false,
        found: true,
        enabled: true,
        command: "",
        args: []
      },
      ...adapters
    ];
  }
  __name(adapterOptions, "adapterOptions");
  function SwarmProposalCard(props) {
    const { member, adapters, pending } = props;
    const [editing, setEditing] = React.useState(false);
    const [draft, setDraft] = React.useState(() => draftOf(member));
    const adapter = adapters.find((entry) => entry.id === draft.adapterId) || null;
    const caps = extractCaps(adapter, null);
    const modelOptions = withCurrent(caps.models?.options || [], draft.model);
    const effortOptions = withCurrent(caps.efforts?.options || [], draft.reasoningEffort);
    const update = /* @__PURE__ */ __name((patch) => setDraft((prev) => ({ ...prev, ...patch })), "update");
    const openEditor = /* @__PURE__ */ __name(() => {
      if (!editing) setDraft(draftOf(member));
      setEditing((value) => !value);
    }, "openEditor");
    const save = /* @__PURE__ */ __name(() => {
      if (!draft.brief.trim()) return;
      const patch = {
        adapterId: draft.adapterId,
        model: draft.model.trim() || null,
        reasoningEffort: draft.reasoningEffort.trim() || null,
        permission: draft.permission,
        workspaceMode: draft.workspaceMode,
        brief: draft.brief.trim()
      };
      props.onSave(member.name, patch);
    }, "save");
    const disabled = Boolean(pending);
    return h(
      "div",
      {
        key: member.name,
        className: "am-proposal-card",
        "data-proposed": "true",
        "data-editing": String(editing),
        "data-role": "proposal-card"
      },
      h(
        "div",
        {
          className: "am-proposal-card-head",
          role: "button",
          tabIndex: 0,
          "data-role": "proposal-edit-toggle",
          title: editing ? "收起内联编辑" : "点击灰卡展开内联编辑",
          onClick: openEditor,
          onKeyDown: /* @__PURE__ */ __name((event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openEditor();
            }
          }, "onKeyDown")
        },
        h(
          "div",
          { className: "am-row-title", style: { flexWrap: "wrap" } },
          h(AgentFace, { adapterId: member.adapterId, size: 16 }),
          `@${member.name}`,
          h(StatusPill, { status: "proposed" }),
          h(
            "span",
            { className: "am-dim" },
            [
              displayAdapterName(member.adapterId),
              member.model,
              member.reasoningEffort ? `推理:${localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort)}` : null,
              member.permission === "read_only" ? "只读" : null,
              member.workspaceMode === "worktree" ? "独立工作树" : null
            ].filter(Boolean).join(" · ")
          )
        ),
        h(
          "div",
          { className: "am-proposal-brief" },
          member.brief || member.scopeSummary || "（无任务说明）"
        ),
        h(
          "div",
          { className: "am-dim", "data-role": "proposal-edit-hint" },
          editing ? "▲ 收起内联编辑" : "▾ 点击展开内联编辑（适配器 / 模型 / 思考档位 / 权限 / 工作区 / 任务简报）"
        )
      ),
      h(
        "div",
        { className: "am-ctrl-group" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            "data-action": "approve-proposal",
            disabled,
            onClick: /* @__PURE__ */ __name(() => props.onApprove(member.name, "start"), "onClick")
          },
          "批准启动"
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "park-proposal",
            disabled,
            onClick: /* @__PURE__ */ __name(() => props.onApprove(member.name, "waiting"), "onClick")
          },
          "停驻"
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "edit-proposal",
            disabled,
            onClick: openEditor
          },
          editing ? "收起" : "就地编辑"
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny danger",
            "data-action": "delete-proposal",
            disabled,
            title: "只删除这一张待审灰卡，不影响同批其他提案",
            onClick: /* @__PURE__ */ __name(() => props.onDelete(member.name), "onClick")
          },
          "删除"
        )
      ),
      editing ? h(
        "div",
        { className: "am-proposal-editor", "data-role": "proposal-editor" },
        h(
          "div",
          { className: "am-slot-grid" },
          h(
            "label",
            { className: "am-field" },
            "适配器",
            h(
              "select",
              {
                className: "am-select",
                "data-field": "adapterId",
                value: draft.adapterId,
                onChange: /* @__PURE__ */ __name((event) => update({ adapterId: event.target.value }), "onChange")
              },
              ...adapterOptions(adapters, draft.adapterId).map(
                (entry) => h("option", { key: entry.id, value: entry.id }, displayAdapterName(entry.id, entry.title))
              )
            )
          ),
          h(
            "label",
            { className: "am-field" },
            "模型",
            modelOptions.length > 0 ? h(
              "select",
              {
                className: "am-select",
                "data-field": "model",
                value: draft.model,
                onChange: /* @__PURE__ */ __name((event) => update({ model: event.target.value }), "onChange")
              },
              h("option", { value: "" }, "跟随默认模型"),
              ...renderSelectOptions(modelOptions)
            ) : h("input", {
              className: "am-input",
              "data-field": "model",
              value: draft.model,
              placeholder: "留空跟随默认模型",
              onChange: /* @__PURE__ */ __name((event) => update({ model: event.target.value }), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            "思考档位",
            effortOptions.length > 0 ? h(
              "select",
              {
                className: "am-select",
                "data-field": "reasoningEffort",
                value: draft.reasoningEffort,
                onChange: /* @__PURE__ */ __name((event) => update({ reasoningEffort: event.target.value }), "onChange")
              },
              h("option", { value: "" }, "跟随默认"),
              ...effortOptions.map(
                (option) => h(
                  "option",
                  { key: option.id, value: option.id },
                  localizeOption(EFFORT_LABELS, option.id, option.label)
                )
              )
            ) : h("input", {
              className: "am-input",
              "data-field": "reasoningEffort",
              value: draft.reasoningEffort,
              placeholder: "如 high（留空跟随默认）",
              onChange: /* @__PURE__ */ __name((event) => update({ reasoningEffort: event.target.value }), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            "权限",
            h(
              "select",
              {
                className: "am-select",
                "data-field": "permission",
                value: draft.permission,
                onChange: /* @__PURE__ */ __name((event) => update({ permission: event.target.value }), "onChange")
              },
              h("option", { value: "workspace_full" }, "完全访问权限"),
              h("option", { value: "read_only" }, "仅只读")
            )
          ),
          h(
            "label",
            { className: "am-field" },
            "工作区",
            h(
              "select",
              {
                className: "am-select",
                "data-field": "workspaceMode",
                value: draft.workspaceMode,
                onChange: /* @__PURE__ */ __name((event) => update({ workspaceMode: event.target.value }), "onChange")
              },
              h("option", { value: "worktree" }, "独立工作树"),
              h("option", { value: "inherit" }, "当前目录")
            )
          )
        ),
        h(
          "label",
          { className: "am-field" },
          "任务简报",
          h("textarea", {
            className: "am-input am-swarm-goal",
            "data-field": "brief",
            rows: 3,
            value: draft.brief,
            placeholder: "该成员负责的具体任务与完成标准…",
            onChange: /* @__PURE__ */ __name((event) => update({ brief: event.target.value }), "onChange")
          })
        ),
        h(
          "div",
          { className: "am-footer-bar" },
          h(
            "span",
            { className: "am-dim" },
            "保存后立即持久化；批准启动时按这里的配置创建会话与工作树。"
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny",
                "data-action": "collapse-proposal",
                onClick: /* @__PURE__ */ __name(() => setEditing(false), "onClick")
              },
              "取消"
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                "data-action": "save-proposal",
                disabled: disabled || !draft.brief.trim(),
                onClick: save
              },
              pending === "保存草案修改" ? "保存中…" : "保存修改"
            )
          )
        )
      ) : null
    );
  }
  __name(SwarmProposalCard, "SwarmProposalCard");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-recovered.ts
  function SwarmRecoveredList(props) {
    const items = props.recovered || [];
    if (items.length === 0) return null;
    const busy = props.pending === "恢复到工作图";
    return h(
      "div",
      { className: "am-proposal-panel", "data-role": "recovered-swarms" },
      h(
        "div",
        { className: "am-proposal-head" },
        h("span", { className: "am-topo-label" }, `中断的协同 ${items.length}`),
        h("span", { className: "am-dim" }, "重启后不会自动拉起进程；恢复只重新挂载状态、成员与留言板")
      ),
      ...items.map(
        (view) => h(
          "div",
          {
            key: view.swarmId,
            className: "am-recovered-card",
            "data-swarm-id": view.swarmId
          },
          h(
            "div",
            { className: "am-row-title", style: { flexWrap: "wrap" } },
            shorten(view.title || view.goal || view.swarmId, 40),
            h(StatusPill, { status: view.status, tone: "warn", label: "已中断" }),
            h(
              "span",
              { className: "am-dim" },
              `${view.memberCount} 成员 · 留言 #${view.boardHeadSeq} · 原状态 ${view.status}`
            )
          ),
          view.goal ? h("div", { className: "am-proposal-brief" }, shorten(view.goal, 200)) : null,
          h(
            "div",
            { className: "am-row-hint" },
            `中断于 ${view.updatedAt} · ${view.swarmId} · ${view.filePath}`
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                "data-action": "resume-recovered",
                disabled: busy,
                title: "重新挂载成员名册、留言板与仍存在的 Worktree；不会启动任何 ACP 进程或发送模型请求",
                onClick: /* @__PURE__ */ __name(() => props.onResume(view), "onClick")
              },
              busy ? "恢复中…" : "恢复到工作图"
            )
          )
        )
      )
    );
  }
  __name(SwarmRecoveredList, "SwarmRecoveredList");
  function SwarmWorktreeHealthRows(props) {
    const entries = Object.entries(props.health || {}).filter(([, health]) => health.state !== "ok");
    if (entries.length === 0) return null;
    return h(
      "div",
      { "data-role": "worktree-health", style: { display: "flex", flexDirection: "column", gap: "4px" } },
      ...entries.map(
        ([name, health]) => h(
          "div",
          {
            key: name,
            className: "am-notice-row",
            "data-severity": "warning",
            "data-member": name,
            "data-health": health.state
          },
          `@${name} 的工作树${health.state === "missing" ? "缺失" : "无效"}：${health.message || "未提供诊断"}（不会静默改用主目录）`
        )
      )
    );
  }
  __name(SwarmWorktreeHealthRows, "SwarmWorktreeHealthRows");
  function SwarmColdResumeNotice(props) {
    if (!props.coldResume) return null;
    return h(
      "div",
      { className: "am-notice-row", "data-severity": "info", "data-role": "cold-resume" },
      `已冷恢复：${props.coldResume.archivedSessions} 个旧会话归档至 sessionHistory，所有非终止成员停驻为 waiting；点「继续」或发送消息才会拉起新会话。`
    );
  }
  __name(SwarmColdResumeNotice, "SwarmColdResumeNotice");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-graph-tab.ts
  function SwarmGraphTab(props) {
    const {
      swarm,
      detail,
      orderedMembers,
      inspectedMember,
      goalExpanded,
      setGoalExpanded,
      diffState,
      setDiffState,
      inspectMember,
      proposals,
      coldResumeEnabled,
      onPause,
      onResume,
      onAddChild,
      onDiffMerge
    } = props;
    const runAction = props.run ?? (async () => {
    });
    const versionOf = props.selectedVersionOf ?? (() => 1);
    const openBoard = props.onOpenBoard ?? (() => {
    });
    const openDiff = props.onOpenDiff ?? (() => {
    });
    const pickVersion = props.onSelectVersion ?? (() => {
    });
    const activeNodes = orderedMembers.filter((member) => member.state !== "proposed");
    const proposedMembers = proposals.proposedMembers;
    const parkedMembers = proposals.parkedMembers;
    const goalText = String(swarm.goal || "").trim();
    const charterText = String(swarm.charter || "").trim();
    const goalLong = goalText.length > 160 || goalText.split("\n").length > 3;
    const joinGroups = detail.joinGroups || [];
    const pausedEdges = (detail.edges || []).filter((e) => e.paused).length;
    const workingCount = orderedMembers.filter((m) => m.state === "working").length;
    const waitingCount = orderedMembers.filter((m) => m.state === "waiting").length;
    const activeCount = orderedMembers.filter((m) => m.state !== "killed").length;
    const boardCount = (detail.board || []).length;
    const headSeq = swarm.boardHeadSeq || boardCount;
    return h(
      "div",
      { className: "am-dock-body" },
      h(SwarmColdResumeNotice, { coldResume: detail.coldResume }),
      h(SwarmWorktreeHealthRows, { health: detail.worktreeHealth }),
      h(
        "div",
        { className: "am-topo-overview" },
        goalText ? h(
          "div",
          { className: "am-topo-section" },
          h(
            "div",
            { className: "am-topo-section-head" },
            h("span", { className: "am-topo-label" }, "协同目标 · Goal"),
            goalLong ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny",
                onClick: /* @__PURE__ */ __name(() => setGoalExpanded((v) => !v), "onClick")
              },
              goalExpanded ? "收起" : "展开"
            ) : null
          ),
          h(
            "div",
            {
              className: "am-topo-goal-text",
              "data-clamped": String(goalLong && !goalExpanded),
              title: goalText
            },
            goalText
          )
        ) : null,
        charterText ? h(
          "div",
          { className: "am-topo-section" },
          h("span", { className: "am-topo-label" }, "共享契约 · Charter"),
          h("div", { className: "am-topo-charter-text" }, charterText)
        ) : null,
        h(
          "div",
          { className: "am-topo-chips" },
          h(
            "span",
            {
              className: "am-topo-chip",
              "data-tone": workingCount > 0 ? "warn" : "ok"
            },
            workingCount > 0 ? `工作中 ${workingCount} · 待命 ${waitingCount}` : `活跃成员 ${activeCount}/${orderedMembers.length}`
          ),
          h("span", { className: "am-topo-chip" }, `留言 #${headSeq}`),
          ...joinGroups.map(
            (group) => h(
              "span",
              {
                key: group.id,
                className: "am-topo-chip",
                "data-tone": "warn",
                title: `Fork-Join 汇合中：等待 ${(group.pendingMembers || []).join(", ") || "无"}`
              },
              `汇合 ${shorten(group.id, 16)} · 剩 ${(group.pendingMembers || []).length}`
            )
          ),
          pausedEdges > 0 ? h(
            "span",
            { className: "am-topo-chip", "data-tone": "danger" },
            `熔断边 ${pausedEdges}`
          ) : null,
          swarm.attentionReason ? h(
            "span",
            { className: "am-topo-chip", "data-tone": "danger" },
            `需关注：${swarm.attentionReason}`
          ) : null,
          h(
            "span",
            {
              className: "am-topo-chip",
              "data-role": "autonomy-chip",
              "data-tone": proposals.autonomyMode === "autonomous" ? "ok" : "warn",
              title: "自主度：决定 swarm_spawn 是直接开工，还是先落成待审提案"
            },
            `自主度：${autonomyLabel(proposals.autonomyMode)}`
          )
        ),
        proposedMembers.length + parkedMembers.length > 0 ? h(
          "div",
          { className: "am-proposal-panel", "data-role": "proposals" },
          h(
            "div",
            { className: "am-proposal-head" },
            h(
              "span",
              { className: "am-topo-label" },
              `待审提案 ${proposedMembers.length} · 已停驻 ${parkedMembers.length}`
            ),
            h(
              "div",
              { className: "am-ctrl-group" },
              proposedMembers.length > 0 ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny primary",
                  disabled: Boolean(proposals.pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "start"), "onClick")
                },
                proposals.pending === "批准并启动" ? "启动中…" : "批准并启动"
              ) : null,
              proposedMembers.length > 0 ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny",
                  disabled: Boolean(proposals.pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "waiting"), "onClick")
                },
                "仅创建停驻"
              ) : null,
              proposedMembers.length > 0 ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny danger",
                  disabled: Boolean(proposals.pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.discard(void 0), "onClick")
                },
                "驳回并反馈"
              ) : null
            )
          ),
          proposedMembers.length > 0 ? h("input", {
            className: "am-input",
            "data-role": "proposal-feedback",
            value: proposals.feedback,
            placeholder: "驳回修改意见（可选，将回投给发起者重新规划）",
            onChange: /* @__PURE__ */ __name((event) => proposals.setFeedback(event.target.value), "onChange")
          }) : null,
          ...proposedMembers.map(
            (member) => h(SwarmProposalCard, {
              key: member.name,
              member,
              adapters: proposals.proposalAdapters,
              pending: proposals.pending,
              onSave: proposals.updateProposal,
              onDelete: proposals.deleteProposal,
              onApprove: /* @__PURE__ */ __name((name, mode) => proposals.approve([name], mode), "onApprove")
            })
          ),
          ...parkedMembers.map(
            (member) => h(
              "div",
              { key: member.name, className: "am-proposal-card", "data-parked": "true" },
              h(
                "div",
                { className: "am-row-title" },
                `@${member.name}`,
                h(StatusPill, { status: "waiting" }),
                h("span", { className: "am-dim" }, "已批准 · 停驻中（无会话）")
              ),
              h(
                "div",
                { className: "am-proposal-brief" },
                shorten(member.brief || "", 240)
              ),
              h(
                "div",
                { className: "am-ctrl-group" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "am-btn tiny primary",
                    disabled: Boolean(proposals.pending),
                    onClick: /* @__PURE__ */ __name(() => proposals.startParked(member.name), "onClick")
                  },
                  "启动"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "am-btn tiny danger",
                    disabled: Boolean(proposals.pending),
                    onClick: /* @__PURE__ */ __name(() => proposals.discard([member.name]), "onClick")
                  },
                  "驳回"
                )
              )
            )
          )
        ) : null
      ),
      h(
        "div",
        { className: "am-swarm-card", style: { padding: "14px 10px" } },
        h(getSwarmTopology(), {
          id: `dock-${swarm.id}`,
          members: detail.members || [],
          edges: directedEdges(detail),
          selectedName: inspectedMember?.name || "",
          onSelectMember: /* @__PURE__ */ __name((name) => inspectMember(name, "activity"), "onSelectMember")
        }),
        h(
          "div",
          { className: "am-notice", style: { textAlign: "center" } },
          "点击头像节点或下方分工条目可查看该成员实时过程"
        ),
        orderedMembers.length > 0 ? h(
          "div",
          { className: "am-topo-roster" },
          h("span", { className: "am-topo-label" }, "成员分工与状态"),
          ...orderedMembers.map((member) => {
            const st = TOPO_STATUS_META[member.state] || {
              label: STATUS_LABELS[member.state] || String(member.state || ""),
              color: "#9ca3af"
            };
            const turns = Number(member.sessionTurnCount) || 0;
            const health = detail.worktreeHealth?.[member.name];
            const canContinue = coldResumeEnabled && member.state === "waiting" && !member.sessionId;
            const scopeText = member.role === "coordinator" ? "统筹目标拆解、派发与结果合流" : member.scopeSummary || "已分配任务（见留言板 brief）";
            return h(
              "div",
              {
                key: member.name,
                role: "button",
                className: "am-topo-roster-item",
                "data-selected": String(inspectedMember?.name === member.name),
                "data-proposed": String(member.state === "proposed"),
                ...health && health.state !== "ok" ? { "data-health": health.state } : {},
                title: scopeText,
                onClick: /* @__PURE__ */ __name(() => inspectMember(member.name, "activity"), "onClick")
              },
              h("span", {
                className: "am-topo-roster-dot",
                style: { background: st.color }
              }),
              h(
                "span",
                { className: "am-topo-roster-main" },
                h(
                  "span",
                  { className: "am-topo-roster-top" },
                  h("span", { className: "am-topo-roster-name" }, `@${member.name}`),
                  h(
                    "span",
                    { className: "am-topo-roster-meta" },
                    `${st.label} · ${displayAdapterName(member.adapterId)}${member.model ? ` · ${member.model}` : ""}${member.permission === "read_only" ? " · 只读" : ""}`
                  ),
                  turns > 0 ? h(
                    "span",
                    {
                      className: "am-topo-chip",
                      "data-tone": turns >= 8 ? "warn" : void 0
                    },
                    turns >= 8 ? `${turns} 轮·建议轮换` : `${turns} 轮`
                  ) : null,
                  member.branch ? h(
                    "span",
                    { className: "am-topo-roster-meta" },
                    member.branch
                  ) : null,
                  health && health.state !== "ok" ? h(
                    "span",
                    { className: "am-topo-chip", "data-tone": "danger" },
                    `工作树${health.state === "missing" ? "缺失" : "无效"}`
                  ) : null
                ),
                h("span", { className: "am-topo-roster-scope" }, scopeText),
                canContinue ? h(
                  "button",
                  {
                    type: "button",
                    className: "am-btn tiny primary",
                    "data-action": "resume-cold-member",
                    title: health && health.state !== "ok" ? health.message || "工作树异常，继续会被拒绝并给出诊断" : "为该成员创建新 ACP 会话并衔接留言板游标",
                    onClick: /* @__PURE__ */ __name((event) => {
                      event.stopPropagation();
                      onResume?.(member.name);
                    }, "onClick")
                  },
                  "继续"
                ) : null
              )
            );
          })
        ) : null,
        activeNodes.length > 0 ? h(
          "div",
          { className: "am-node-cards", "data-role": "active-nodes" },
          h("span", { className: "am-topo-label" }, "活跃节点 · 就地直操作"),
          ...activeNodes.map(
            (member) => h(SwarmMemberCard, {
              key: member.name,
              s: props.s ?? null,
              swarmId: swarm.id,
              member,
              detail,
              compact: true,
              selected: inspectedMember?.name === member.name,
              pending: props.pending ?? "",
              selectedVersion: versionOf(member.name),
              run: runAction,
              onInspect: inspectMember,
              onOpenBoard: openBoard,
              onOpenDiff: openDiff,
              onSelectVersion: pickVersion,
              coldResumeEnabled: Boolean(coldResumeEnabled),
              ...onPause ? { onPause } : {},
              ...onResume ? { onResume } : {},
              ...onAddChild ? { onAddChild } : {},
              ...onDiffMerge ? { onDiffMerge } : {}
            })
          )
        ) : null
      ),
      diffState.text ? h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "4px" } },
        h(
          "div",
          { className: "am-head-row" },
          h("span", { className: "am-notice" }, `@${diffState.member} 工作树 Diff`),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => setDiffState({ member: "", text: "" }), "onClick") },
            "收起"
          )
        ),
        h("pre", { className: "am-diff-box" }, diffState.text)
      ) : null
    );
  }
  __name(SwarmGraphTab, "SwarmGraphTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-members-tab.ts
  function SwarmMembersTab(props) {
    const {
      s,
      swarm,
      detail,
      orderedMembers,
      inspectedMember,
      coldResumeEnabled,
      pending,
      selectVersion,
      run,
      inspectMember,
      openMemberBoard,
      openMemberDiff,
      addOpen,
      setAddOpen,
      setNewAdapterId,
      newName,
      setNewName,
      newModel,
      setNewModel,
      newEffort,
      setNewEffort,
      newPerm,
      setNewPerm,
      newWs,
      setNewWs,
      newBrief,
      setNewBrief,
      readyAdapters,
      effectiveAddAdapterId,
      addCaps,
      spawnNewMember,
      diffState,
      setDiffState,
      proposals,
      onPause,
      onResume,
      onAddChild,
      onDiffMerge,
      newParent,
      setNewParent
    } = props;
    const parentCandidates = orderedMembers.filter(
      (member) => Number(member.depth) < 2 && member.state !== "proposed" && member.state !== "killed"
    );
    const effectiveParent = newParent || "coordinator";
    const proposedMembers = proposals.proposedMembers;
    const parkedMembers = proposals.parkedMembers;
    const proposalNames = new Set(
      [...proposedMembers, ...parkedMembers].map((member) => member.name)
    );
    return h(
      "div",
      { className: "am-dock-body" },
      h(
        "div",
        { className: "am-head-row" },
        h("span", { className: "am-notice" }, `共 ${orderedMembers.length} 个成员（含分发的子 Agent）`),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            onClick: /* @__PURE__ */ __name(() => setAddOpen((v) => !v), "onClick")
          },
          addOpen ? "收起表单" : "＋ 派发新成员"
        )
      ),
      proposedMembers.length + parkedMembers.length > 0 ? h(
        "div",
        { className: "am-proposal-panel", "data-role": "proposals" },
        h(
          "div",
          { className: "am-proposal-head" },
          h(
            "span",
            { className: "am-topo-label" },
            `待审提案 ${proposedMembers.length} · 已停驻 ${parkedMembers.length}`
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            proposedMembers.length > 0 ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                disabled: Boolean(pending),
                onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "start"), "onClick")
              },
              "批准并启动"
            ) : null,
            proposedMembers.length > 0 ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny",
                disabled: Boolean(pending),
                onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "waiting"), "onClick")
              },
              "仅创建停驻"
            ) : null,
            proposedMembers.length > 0 ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny danger",
                disabled: Boolean(pending),
                onClick: /* @__PURE__ */ __name(() => proposals.discard(void 0), "onClick")
              },
              "驳回并反馈"
            ) : null
          )
        ),
        ...proposedMembers.map(
          (member) => h(SwarmProposalCard, {
            key: member.name,
            member,
            adapters: proposals.proposalAdapters,
            pending: proposals.pending,
            onSave: proposals.updateProposal,
            onDelete: proposals.deleteProposal,
            onApprove: /* @__PURE__ */ __name((name, mode) => proposals.approve([name], mode), "onApprove")
          })
        ),
        ...parkedMembers.map(
          (member) => h(
            "div",
            { key: member.name, className: "am-proposal-card", "data-parked": "true" },
            h(
              "div",
              { className: "am-row-title" },
              `@${member.name}`,
              h(StatusPill, { status: "waiting" }),
              h("span", { className: "am-dim" }, "已批准 · 停驻中（无会话）")
            ),
            h("div", { className: "am-proposal-brief" }, member.brief || ""),
            h(
              "div",
              { className: "am-ctrl-group" },
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny primary",
                  disabled: Boolean(pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.startParked(member.name), "onClick")
                },
                "启动"
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny danger",
                  disabled: Boolean(pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.discard([member.name]), "onClick")
                },
                "驳回"
              )
            )
          )
        )
      ) : null,
      addOpen ? h(
        "div",
        { className: "am-swarm-start", style: { padding: "10px", gap: "8px" } },
        h(
          "div",
          { className: "am-slot-grid" },
          h(
            "label",
            { className: "am-field" },
            "Agent",
            h(
              "select",
              {
                className: "am-select",
                value: effectiveAddAdapterId,
                onChange: /* @__PURE__ */ __name((e) => {
                  setNewAdapterId(e.target.value);
                  setNewModel("");
                  setNewEffort("");
                }, "onChange")
              },
              ...readyAdapters.map(
                (a) => h("option", { key: a.id, value: a.id }, displayAdapterName(a.id, a.title))
              )
            )
          ),
          h(
            "label",
            { className: "am-field" },
            "成员名（可选）",
            h("input", {
              className: "am-input",
              value: newName,
              placeholder: "如 frontend / reviewer",
              onChange: /* @__PURE__ */ __name((e) => setNewName(e.target.value), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            "模型",
            addCaps.models && addCaps.models.options.length > 0 ? h(
              "select",
              {
                className: "am-select",
                value: newModel,
                onChange: /* @__PURE__ */ __name((e) => setNewModel(e.target.value), "onChange")
              },
              h("option", { value: "" }, "跟随默认模型"),
              ...renderSelectOptions(addCaps.models.options)
            ) : h("input", {
              className: "am-input",
              value: newModel,
              placeholder: "留空用默认",
              onChange: /* @__PURE__ */ __name((e) => setNewModel(e.target.value), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            "推理强度",
            addCaps.efforts && addCaps.efforts.options.length > 0 ? h(
              "select",
              {
                className: "am-select",
                value: newEffort,
                onChange: /* @__PURE__ */ __name((e) => setNewEffort(e.target.value), "onChange")
              },
              h("option", { value: "" }, "跟随默认"),
              ...addCaps.efforts.options.map(
                (o) => h("option", { key: o.id, value: o.id }, localizeOption(EFFORT_LABELS, o.id, o.label))
              )
            ) : h("input", {
              className: "am-input",
              value: newEffort,
              disabled: true,
              placeholder: "该 CLI 未提供"
            })
          ),
          h(
            "label",
            { className: "am-field" },
            "权限",
            h(
              "select",
              {
                className: "am-select",
                value: newPerm,
                onChange: /* @__PURE__ */ __name((e) => setNewPerm(e.target.value), "onChange")
              },
              h("option", { value: "workspace_full" }, "完全访问权限"),
              h("option", { value: "read_only" }, "仅只读")
            )
          ),
          h(
            "label",
            { className: "am-field" },
            "工作区",
            h(
              "select",
              {
                className: "am-select",
                value: newWs,
                onChange: /* @__PURE__ */ __name((e) => setNewWs(e.target.value), "onChange")
              },
              h("option", { value: "worktree" }, "独立工作树"),
              h("option", { value: "inherit" }, "当前目录")
            )
          ),
          h(
            "label",
            { className: "am-field" },
            "上级节点",
            h(
              "select",
              {
                className: "am-select",
                "data-role": "spawn-parent",
                value: effectiveParent,
                title: "新成员挂在该节点下（depth < 2 才能继续分发子节点）",
                onChange: /* @__PURE__ */ __name((e) => setNewParent?.(e.target.value), "onChange")
              },
              ...parentCandidates.some((member) => member.name === "coordinator") ? [
                h(
                  "option",
                  { key: "coordinator", value: "coordinator" },
                  "@coordinator · 协调者"
                )
              ] : [],
              ...parentCandidates.filter((member) => member.name !== "coordinator").map(
                (member) => h(
                  "option",
                  { key: member.name, value: member.name },
                  `@${member.name} · ${depthLabel(member.depth)}`
                )
              )
            )
          )
        ),
        h(
          "label",
          { className: "am-field" },
          "任务说明",
          h("textarea", {
            className: "am-input am-swarm-goal",
            rows: 2,
            value: newBrief,
            placeholder: "交代该成员负责的具体任务与完成标准…",
            onChange: /* @__PURE__ */ __name((e) => setNewBrief(e.target.value), "onChange")
          })
        ),
        h(
          "div",
          { className: "am-footer-bar" },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny primary",
              disabled: Boolean(pending) || !effectiveAddAdapterId || !newBrief.trim(),
              title: proposals.autonomyMode === "autonomous" ? "立即创建会话并开工" : "受控自主度下只落成待审灰卡，不创建会话或工作树",
              onClick: /* @__PURE__ */ __name(() => void spawnNewMember(), "onClick")
            },
            pending === "派发成员" ? "派发中…" : proposals.autonomyMode === "autonomous" ? "立即派发" : "提交草案"
          )
        )
      ) : null,
      ...orderedMembers.filter((member) => !proposalNames.has(member.name)).map(
        (member) => h(SwarmMemberCard, {
          key: member.name,
          s,
          swarmId: swarm.id,
          member,
          detail,
          compact: false,
          // Focus owns the highlight: the roster marks the same member the left pane shows.
          selected: inspectedMember?.name === member.name,
          pending,
          coldResumeEnabled,
          selectedVersion: s.selectedMemberVersion(swarm.id, member.name),
          run,
          onInspect: inspectMember,
          onOpenBoard: openMemberBoard,
          onOpenDiff: openMemberDiff,
          onSelectVersion: selectVersion,
          ...onPause ? { onPause } : {},
          ...onResume ? { onResume } : {},
          ...onAddChild ? { onAddChild } : {},
          ...onDiffMerge ? { onDiffMerge } : {}
        })
      ),
      diffState.text ? h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "4px" } },
        h(
          "div",
          { className: "am-head-row" },
          h("span", { className: "am-notice" }, `@${diffState.member} 工作树 Diff`),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => setDiffState({ member: "", text: "" }), "onClick") },
            "收起"
          )
        ),
        h("pre", { className: "am-diff-box" }, diffState.text)
      ) : null
    );
  }
  __name(SwarmMembersTab, "SwarmMembersTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/attention-inbox.ts
  var KIND_ORDER = [
    "permission",
    "blocker",
    "proposal",
    "deliverable"
  ];
  var INBOX_KIND_LABELS = {
    permission: "权限审批",
    blocker: "阻塞提问",
    proposal: "待批提案",
    deliverable: "待合并交付"
  };
  var KIND_TONES = {
    permission: "err",
    blocker: "warn",
    proposal: "warn",
    deliverable: "ok"
  };
  function actionTone(action) {
    if (action.kind === "approval") return action.tone;
    if (action.kind === "approval_cancel") return "deny";
    return "other";
  }
  __name(actionTone, "actionTone");
  function actionClass(action) {
    const tone = actionTone(action);
    if (tone === "allow") return "am-btn tiny primary";
    if (tone === "deny") return "am-btn tiny danger";
    return "am-btn tiny";
  }
  __name(actionClass, "actionClass");
  function countOf(counts, kind) {
    return counts ? counts[kind] : 0;
  }
  __name(countOf, "countOf");
  function itemTime(createdAt) {
    return shorten(String(createdAt || "").replace("T", " ").replace(/\.[0-9]+Z$/, ""), 19);
  }
  __name(itemTime, "itemTime");
  function renderInboxItem(item, props) {
    const vendor = item.adapterId ? displayAdapterName(item.adapterId) : "宿主";
    const requestedBy = item.requestedBy || item.memberName;
    return h(
      "div",
      { key: item.id, className: "am-inbox-item", "data-kind": item.kind, "data-id": item.id },
      h(
        "div",
        { className: "am-inbox-item-head" },
        item.memberName ? h(AgentFace, { adapterId: item.adapterId || "", size: 16 }) : h("span", { className: "am-inbox-host-dot" }),
        h(
          "span",
          { className: "am-inbox-subject" },
          item.memberName ? "@" + item.memberName : "宿主"
        ),
        h("span", { className: "am-inbox-vendor" }, vendor),
        h(
          "span",
          { className: "am-inbox-kind", "data-kind": item.kind, "data-tone": KIND_TONES[item.kind] },
          INBOX_KIND_LABELS[item.kind]
        ),
        requestedBy && requestedBy !== item.memberName ? h("span", { className: "am-inbox-requester" }, "发起 @" + requestedBy) : null,
        h("span", { className: "am-inbox-time" }, itemTime(item.createdAt))
      ),
      h("div", { className: "am-inbox-item-title" }, item.title),
      h("div", { className: "am-inbox-item-summary", title: item.summary }, item.summary),
      h(
        "div",
        { className: "am-inbox-actions" },
        ...item.actions.map(
          (action, index) => h(
            "button",
            {
              key: item.id + ":" + action.kind + ":" + String(index),
              type: "button",
              className: actionClass(action),
              "data-action": action.kind,
              "data-tone": actionTone(action),
              disabled: Boolean(props.pending),
              title: action.label,
              onClick: /* @__PURE__ */ __name(() => props.onAction(item, action), "onClick")
            },
            action.label
          )
        )
      )
    );
  }
  __name(renderInboxItem, "renderInboxItem");
  function AttentionInbox(props) {
    const [open, setOpen] = React.useState(false);
    const inbox = props.inbox;
    const counts = inbox?.counts;
    const total = counts ? counts.total : 0;
    return h(
      "div",
      {
        className: "am-inbox",
        "data-role": "attention-inbox",
        "data-open": String(open),
        "data-empty": String(total === 0)
      },
      h(
        "div",
        { className: "am-inbox-bar" },
        h(
          "button",
          {
            type: "button",
            className: "am-inbox-toggle",
            "data-role": "inbox-toggle",
            "aria-expanded": String(open),
            title: open ? "收起分诊抽屉" : "展开分诊抽屉",
            onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick")
          },
          h(
            "span",
            { className: "am-inbox-badge", "data-empty": String(total === 0) },
            String(total)
          ),
          h("span", { className: "am-inbox-title" }, "注意力收件箱"),
          ...KIND_ORDER.map(
            (kind) => h(
              "span",
              {
                key: kind,
                className: "am-inbox-chip",
                "data-kind": kind,
                "data-count": String(countOf(counts, kind)),
                "data-empty": String(countOf(counts, kind) === 0)
              },
              INBOX_KIND_LABELS[kind] + " " + String(countOf(counts, kind))
            )
          )
        ),
        h("span", { className: "am-inbox-hint" }, open ? "收起" : "分诊")
      ),
      h(
        "div",
        { className: "am-inbox-drawer", "data-role": "inbox-drawer" },
        total === 0 ? h(
          "div",
          { className: "am-inbox-empty" },
          "暂无待你拍板的事项：权限、提案、阻塞与交付都会收拢到这里。"
        ) : null,
        ...inbox ? inbox.items.map((item) => renderInboxItem(item, props)) : []
      )
    );
  }
  __name(AttentionInbox, "AttentionInbox");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-workbench.ts
  function buildSpawnPayload(input) {
    return {
      adapterId: input.adapterId,
      brief: input.brief,
      spawnedBy: input.parent || SWARM_COORDINATOR,
      ...input.name?.trim() ? { name: input.name.trim() } : {},
      ...input.model ? { model: input.model } : {},
      ...input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {},
      permission: input.permission,
      workspaceMode: input.workspaceMode
    };
  }
  __name(buildSpawnPayload, "buildSpawnPayload");
  function memberFromResponse(value) {
    if (!value || typeof value !== "object") return null;
    const candidate = value;
    if (typeof candidate.name !== "string" || typeof candidate.state !== "string") return null;
    return value;
  }
  __name(memberFromResponse, "memberFromResponse");
  function SwarmWorkbench(props) {
    const s = useMeshStore();
    const full = props.variant === "full";
    const dshSessionId = props.sessionId || s.splitSessionId || String(getSessionsService()?.list?.getSnapshot?.()?.current || "");
    const [boardFilter, setBoardFilter] = React.useState("all");
    const [boardMember, setBoardMember] = React.useState("");
    const [boardQuery, setBoardQuery] = React.useState("");
    const [postText, setPostText] = React.useState("");
    const [postTarget, setPostTarget] = React.useState(SWARM_COORDINATOR);
    const [pending, setPending] = React.useState("");
    const [diffState, setDiffState] = React.useState({ member: "", text: "" });
    const [addOpen, setAddOpen] = React.useState(false);
    const [newAdapterId, setNewAdapterId] = React.useState("");
    const [newName, setNewName] = React.useState("");
    const [newModel, setNewModel] = React.useState("");
    const [newEffort, setNewEffort] = React.useState("");
    const [newPerm, setNewPerm] = React.useState("workspace_full");
    const [newWs, setNewWs] = React.useState("worktree");
    const [newBrief, setNewBrief] = React.useState("");
    const [newParent, setNewParent] = React.useState(SWARM_COORDINATOR);
    const [goalExpanded, setGoalExpanded] = React.useState(false);
    const [proposalFeedback, setProposalFeedback] = React.useState("");
    React.useEffect(() => {
      void s.refreshSwarms();
      void s.refreshInbox();
    }, []);
    const detail = s.swarms.find((entry) => entry.swarm.id === s.rightSwarmId) || s.swarms[0] || null;
    const tab = s.rightSwarmTab || "graph";
    const setTab = /* @__PURE__ */ __name((nextTab) => s.setRightPaneState({ tab: nextTab }), "setTab");
    const orderedMembers = detail ? sortMembersTree(detail.members || []) : [];
    const memberCwd = /* @__PURE__ */ __name((member) => {
      const view = member.sessionId ? s.sessions.find((entry) => entry.session?.id === member.sessionId) : null;
      if (view?.session?.cwd) return view.session.cwd;
      if (member.worktreePath) return member.worktreePath;
      return s.settings?.defaultCwd || "";
    }, "memberCwd");
    const alignWithSkill = /* @__PURE__ */ __name((member, skill) => {
      const invoke = skillInvokeText(skill.rawName) || skill.displayName;
      setPostTarget(member.name);
      setPostText(`@${member.name} 先用 ${invoke} 与我确认目标与边界，确认后再按分工开始。`);
      setTab("board");
    }, "alignWithSkill");
    const focusMemberName = dshSessionId ? s.focusedMemberName(dshSessionId) : "";
    const focusMember = focusMemberName ? orderedMembers.find((member) => member.name === focusMemberName) || null : null;
    const focusDrivesHighlight = Boolean(focusMember && focusMember.role !== "coordinator");
    const inspectedMember = (focusDrivesHighlight ? focusMember : orderedMembers.find((m) => m.name === s.rightInspectMember) || focusMember) || orderedMembers.find((m) => m.state === "working") || orderedMembers[0] || null;
    React.useEffect(() => {
      if (tab === "activity" && inspectedMember?.sessionId) {
        void s.loadSessionHistory(inspectedMember.sessionId);
      }
    }, [tab, inspectedMember?.sessionId]);
    const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
    const effectiveAddAdapterId = newAdapterId || readyAdapters[0]?.id || "";
    const addAdapter = readyAdapters.find((a) => a.id === effectiveAddAdapterId) || null;
    const addCaps = extractCaps(addAdapter, null);
    React.useEffect(() => {
      if (addOpen && effectiveAddAdapterId) s.ensureProbed(effectiveAddAdapterId);
    }, [addOpen, effectiveAddAdapterId]);
    const run = /* @__PURE__ */ __name(async (label, action) => {
      if (pending) return;
      setPending(label);
      try {
        await action();
      } catch (error) {
        s.reportServerError(error, `${label}失败`);
      } finally {
        setPending("");
      }
    }, "run");
    const recovered = s.recovered || [];
    const resumeRecovered = /* @__PURE__ */ __name((view) => {
      void run("恢复到工作图", async () => {
        await s.resumeRecoveredSwarm(view.swarmId);
      });
    }, "resumeRecovered");
    const inspectMember = /* @__PURE__ */ __name((memberName, nextTab = "activity") => {
      if (dshSessionId) s.focusSwarmMember(dshSessionId, memberName);
      s.setRightPaneState({ tab: nextTab, memberName });
      const target = orderedMembers.find((m) => m.name === memberName);
      if (target?.sessionId) void s.loadSessionHistory(target.sessionId);
    }, "inspectMember");
    const openMemberBoard = /* @__PURE__ */ __name((memberName) => {
      setBoardMember(memberName);
      setTab("board");
    }, "openMemberBoard");
    const openMemberDiff = /* @__PURE__ */ __name((member) => {
      const memberSessionId = member.sessionId;
      if (!memberSessionId) return;
      void run("读取 Diff", async () => {
        const text = await loadSessionDiff(memberSessionId);
        setDiffState({ member: member.name, text });
      });
    }, "openMemberDiff");
    const openMemberDiffMerge = /* @__PURE__ */ __name((member) => {
      const memberSessionId = member.sessionId;
      if (!memberSessionId) return;
      void run("安全检查", async () => {
        const text = await loadSessionDiff(memberSessionId);
        let verdict = "合并预检未执行";
        try {
          verdict = describeMerge(await mergeSession(memberSessionId, { dryRun: true }), true);
        } catch (error) {
          verdict = describeError(error, "合并预检失败");
        }
        setDiffState({ member: member.name, text: `${verdict}

${text}` });
      });
    }, "openMemberDiffMerge");
    const inboxMember = /* @__PURE__ */ __name((item) => {
      if (!item.swarmId || !item.memberName) return null;
      const entry = s.swarms.find((candidate) => candidate.swarm.id === item.swarmId);
      return entry?.members.find((member) => member.name === item.memberName) ?? null;
    }, "inboxMember");
    const focusInboxMember = /* @__PURE__ */ __name((memberName) => {
      if (dshSessionId && memberName) s.focusSwarmMember(dshSessionId, memberName);
    }, "focusInboxMember");
    const locateInboxItem = /* @__PURE__ */ __name((item) => {
      const member = inboxMember(item);
      focusInboxMember(item.memberName);
      s.setRightPaneState({
        ...item.swarmId ? { swarmId: item.swarmId } : {},
        memberName: item.memberName,
        tab: member?.sessionId ? "activity" : "graph"
      });
      if (member?.sessionId) void s.loadSessionHistory(member.sessionId);
    }, "locateInboxItem");
    const runInboxAction = /* @__PURE__ */ __name((item, action) => {
      if (action.kind === "locate") {
        locateInboxItem(item);
        return;
      }
      if (action.kind === "approval" || action.kind === "approval_cancel") {
        void run("审批权限", async () => {
          await decideApproval(
            action.approvalId,
            action.kind === "approval" ? { outcome: "selected", optionId: action.optionId } : { outcome: "cancelled" }
          );
          await s.refreshInbox();
        });
        return;
      }
      if (action.kind === "approve_proposal" || action.kind === "discard_proposal") {
        void run(action.kind === "approve_proposal" ? "审批提案" : "驳回提案", async () => {
          await s.swarmAction(
            action.swarmId,
            action.kind === "approve_proposal" ? "/proposals/approve" : "/proposals/discard",
            action.kind === "approve_proposal" ? { names: [action.memberName], mode: action.mode } : { names: [action.memberName] }
          );
          await s.refreshSwarms();
          await s.refreshInbox();
        });
        return;
      }
      if (action.kind === "reply_blocker") {
        const memberName = action.memberName || SWARM_COORDINATOR;
        focusInboxMember(action.memberName);
        setBoardMember(memberName);
        setPostTarget(memberName);
        setPostText("@" + memberName + " ");
        s.setRightPaneState({ swarmId: action.swarmId, memberName, tab: "board" });
        return;
      }
      void run(action.kind === "merge_dry_run" ? "合并预检" : "读取 Diff", async () => {
        const text = await loadSessionDiff(action.sessionId);
        let body = text;
        if (action.kind === "merge_dry_run") {
          let verdict = "合并预检未执行";
          try {
            verdict = describeMerge(await mergeSession(action.sessionId, { dryRun: true }), true);
          } catch (error) {
            verdict = describeError(error, "合并预检失败");
          }
          body = verdict + "\n\n" + text;
        }
        focusInboxMember(action.memberName);
        setDiffState({ member: action.memberName, text: body });
        s.setRightPaneState({
          swarmId: action.swarmId,
          memberName: action.memberName,
          tab: "activity"
        });
      });
    }, "runInboxAction");
    if (!detail) {
      const runningSessions = s.sessions.filter((v) => v.session?.status !== "closed");
      const listSnap = getSessionsService()?.list?.getSnapshot?.();
      const archivedIds = getArchivedDshSessionIds();
      const closeRunningSession = /* @__PURE__ */ __name((view, linkedDshId) => void run("关闭会话", async () => {
        await closeAcpSessionSafe(view.session.id, { worktree: Boolean(view.worktree) });
        if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === view.session.id) {
          await clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
        }
        if (s.sseState !== "open") await s.refreshState();
      }), "closeRunningSession");
      return h(
        "div",
        { className: "am-dock-body" },
        h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
        h(
          "div",
          { className: "am-empty-card" },
          "当前没有进行中的 Swarm 协同。在左侧聊天框点击「⚡ 协同」或输入 /swarm 任务目标 即可一键启动。"
        ),
        runningSessions.length > 0 ? h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "8px" } },
          h("div", { className: "am-group-title" }, `运行中的 Agent 会话 (${runningSessions.length})`),
          ...runningSessions.map((view) => {
            const linkedDshId = s.findDshSessionByAcpSession(view.session.id);
            const canOpen = Boolean(
              linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds)
            );
            const adapterTitle = displayAdapterName(view.session.adapterId);
            const linkedTitle = canOpen ? String(
              listSnap?.byId?.[linkedDshId]?.displayTitle ?? listSnap?.byId?.[linkedDshId]?.title ?? s.bindings[linkedDshId]?.title ?? ""
            ) : "";
            const locationText = view.worktree ? `工作树 ${view.worktree.branch}` : view.session.cwd;
            const hintParts = [];
            if (linkedTitle && linkedTitle !== adapterTitle) hintParts.push(linkedTitle);
            if (locationText) hintParts.push(locationText);
            if (!canOpen) hintParts.push("独立后台会话");
            return h(
              "div",
              {
                key: view.session.id,
                className: "am-tree-row",
                "data-clickable": canOpen ? "true" : void 0,
                title: canOpen ? "点击跳转到关联对话" : "未关联到活跃对话窗口，可直接关闭",
                onClick: canOpen ? () => openDshSession(linkedDshId, {
                  adapterId: view.session.adapterId,
                  acpSessionId: view.session.id
                }) : void 0
              },
              h(
                "div",
                { className: "am-tree-row-head" },
                h(
                  "div",
                  { className: "am-row-title" },
                  h(AgentFace, { adapterId: view.session.adapterId, size: 16 }),
                  adapterTitle,
                  h(StatusPill, { status: view.session.status })
                ),
                h(
                  "div",
                  { className: "am-tree-row-actions" },
                  canOpen ? h(
                    "button",
                    {
                      type: "button",
                      className: "am-btn tiny",
                      onClick: /* @__PURE__ */ __name((e) => {
                        e.stopPropagation();
                        openDshSession(linkedDshId, {
                          adapterId: view.session.adapterId,
                          acpSessionId: view.session.id
                        });
                      }, "onClick")
                    },
                    "打开"
                  ) : null,
                  h(
                    "button",
                    {
                      type: "button",
                      className: "am-btn tiny danger",
                      disabled: Boolean(pending),
                      onClick: /* @__PURE__ */ __name((e) => {
                        e.stopPropagation();
                        closeRunningSession(view, linkedDshId);
                      }, "onClick")
                    },
                    "关闭"
                  )
                )
              ),
              h("div", { className: "am-row-hint" }, hintParts.join(" · "))
            );
          })
        ) : null
      );
    }
    const swarm = detail.swarm;
    const budget = detail.budget || { used: 0, limit: 0, remaining: 0 };
    const percent = budget.limit > 0 ? Math.min(100, Math.round(budget.used / budget.limit * 100)) : 0;
    const warnings = s.swarmWarnings.get(swarm.id) || [];
    const restores = detail.pendingRestores || [];
    const memberByName = new Map(orderedMembers.map((m) => [m.name, m]));
    const proposedMembers = orderedMembers.filter((member) => member.state === "proposed");
    const parkedMembers = orderedMembers.filter(
      (member) => member.state === "waiting" && !member.sessionId && Boolean(member.brief)
    );
    const activeMembers = orderedMembers.filter((member) => member.state !== "proposed");
    const autonomyMode = swarm.autonomyMode || "autonomous";
    const coldResumeEnabled = Boolean(detail.coldResume);
    const proposals = {
      autonomyMode,
      setAutonomyMode: /* @__PURE__ */ __name((mode) => {
        void run("切换自主度", async () => {
          const res = await s.swarmAction(swarm.id, "/autonomy", { mode });
          if (res.swarm) s.patchSwarm(swarm.id, { swarm: res.swarm });
          s.notify();
        });
      }, "setAutonomyMode"),
      pending,
      feedback: proposalFeedback,
      setFeedback: setProposalFeedback,
      proposedMembers,
      parkedMembers,
      proposalAdapters: s.adapters || [],
      approve: /* @__PURE__ */ __name((names, mode) => {
        void run(mode === "start" ? "批准并启动" : "仅创建停驻", async () => {
          await s.swarmAction(swarm.id, "/proposals/approve", {
            ...names ? { names } : {},
            mode
          });
          await s.refreshSwarms();
        });
      }, "approve"),
      discard: /* @__PURE__ */ __name((names) => {
        void run("驳回提案", async () => {
          const feedback = proposalFeedback.trim();
          await s.swarmAction(swarm.id, "/proposals/discard", {
            ...names ? { names } : {},
            ...feedback ? { feedback } : {}
          });
          setProposalFeedback("");
          await s.refreshSwarms();
        });
      }, "discard"),
      updateProposal: /* @__PURE__ */ __name((memberName, patch) => {
        void run("保存草案修改", async () => {
          const updated = await s.updateSwarmProposal(swarm.id, memberName, patch);
          s.patchSwarmMember(swarm.id, updated);
          s.notify();
          await s.refreshSwarms();
        });
      }, "updateProposal"),
      deleteProposal: /* @__PURE__ */ __name((memberName) => {
        void run("删除草案", async () => {
          await s.deleteSwarmProposal(swarm.id, memberName);
          await s.refreshSwarms();
        });
      }, "deleteProposal"),
      startParked: /* @__PURE__ */ __name((memberName) => {
        void run("启动成员", async () => {
          await s.swarmAction(swarm.id, "/proposals/approve", {
            names: [memberName],
            mode: "start"
          });
          await s.refreshSwarms();
        });
      }, "startParked")
    };
    const applyMemberState = /* @__PURE__ */ __name((value) => {
      const member = memberFromResponse(value);
      if (!member) return;
      s.patchSwarmMember(swarm.id, member);
      s.notify();
    }, "applyMemberState");
    const pauseMember = /* @__PURE__ */ __name((memberName) => void run("暂停成员", async () => {
      const res = await s.swarmAction(
        swarm.id,
        `/members/${encodeURIComponent(memberName)}/pause`,
        {}
      );
      applyMemberState(res.member);
    }), "pauseMember");
    const resumeMember = /* @__PURE__ */ __name((memberName) => void run("继续成员", async () => {
      const res = await s.swarmAction(
        swarm.id,
        `/members/${encodeURIComponent(memberName)}/resume`,
        {}
      );
      applyMemberState(res.member);
    }), "resumeMember");
    const addChildNode = /* @__PURE__ */ __name((memberName) => {
      setNewParent(memberName);
      setAddOpen(true);
      setTab("members");
    }, "addChildNode");
    const selectedMemberVersion = inspectedMember ? s.selectedMemberVersion(swarm.id, inspectedMember.name) : 1;
    const versionView = inspectedMember ? s.memberHistoryView(swarm.id, inspectedMember.name) : null;
    const versionFeed = versionView ? buildHistoryFeed(versionView.events, versionView.sessionId) : [];
    const selectVersion = /* @__PURE__ */ __name((memberName, version) => {
      s.selectMemberVersion(swarm.id, memberName, version);
      s.setRightPaneState({ tab: "activity", memberName });
    }, "selectVersion");
    const sendPost = /* @__PURE__ */ __name((targetOverride) => run("发送留言", async () => {
      const body = postText.trim();
      if (!body) return;
      const parsed = parseMentionedMembers(body, detail.members || []);
      const mentions = parsed.length > 0 ? parsed : [targetOverride || postTarget || SWARM_COORDINATOR];
      await s.swarmAction(swarm.id, "/send", { body, mentions });
      setPostText("");
    }), "sendPost");
    const spawnNewMember = /* @__PURE__ */ __name(() => run("派发成员", async () => {
      if (!effectiveAddAdapterId || !newBrief.trim()) return;
      const res = await s.spawnSwarmMember(
        swarm.id,
        buildSpawnPayload({
          adapterId: effectiveAddAdapterId,
          brief: newBrief.trim(),
          parent: newParent,
          name: newName,
          model: newModel,
          reasoningEffort: newEffort,
          permission: newPerm,
          workspaceMode: newWs
        })
      );
      setNewName("");
      setNewBrief("");
      setNewParent(SWARM_COORDINATOR);
      setAddOpen(false);
      if (res?.state === "proposed") {
        setTab("graph");
      } else if (res?.name) {
        inspectMember(res.name, "activity");
      }
    }), "spawnNewMember");
    const inspectedFeed = inspectedMember?.sessionId ? s.sessionFeedBySessionId.get(inspectedMember.sessionId) || [] : [];
    const inspectedActivity = inspectedMember?.sessionId ? s.activityBySession.get(inspectedMember.sessionId) || null : null;
    const inspectedPlan = inspectedActivity?.plan || [];
    const nodeActions = {
      onPause: pauseMember,
      onResume: resumeMember,
      onAddChild: addChildNode,
      onDiffMerge: openMemberDiffMerge
    };
    return h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "am-dock-head", "data-variant": props.variant },
        h(
          "div",
          { className: "am-row-text" },
          s.swarms.length > 1 ? h(
            "select",
            {
              className: "am-select",
              value: swarm.id,
              style: { maxWidth: "100%" },
              onChange: /* @__PURE__ */ __name((e) => s.setRightPaneState({ swarmId: e.target.value, memberName: null }), "onChange")
            },
            ...s.swarms.map(
              (entry) => h(
                "option",
                { key: entry.swarm.id, value: entry.swarm.id },
                shorten(entry.swarm.title || entry.swarm.goal || entry.swarm.id, 30)
              )
            )
          ) : h(
            "div",
            { className: "am-row-title" },
            shorten(swarm.title || swarm.goal || swarm.id, 26),
            h(StatusPill, {
              status: swarm.status,
              title: swarm.attentionReason || STATUS_LABELS[swarm.status] || swarm.status
            })
          )
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          !full ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-role": "expand",
              title: "在全屏协同页打开同一份可交互工作图（选中节点同步）",
              onClick: /* @__PURE__ */ __name(() => {
                if (!openBoardPage()) {
                  s.setError("当前界面没有可用的全屏协同页。");
                }
              }, "onClick")
            },
            "放大"
          ) : null,
          h(
            "select",
            {
              className: "am-select",
              "data-role": "autonomy",
              value: autonomyMode,
              title: "自主度：全自动直接开工；受控/手动先落成待审提案",
              onChange: /* @__PURE__ */ __name((event) => proposals.setAutonomyMode(event.target.value), "onChange")
            },
            h("option", { value: "autonomous" }, AUTONOMY_LABELS.autonomous),
            h("option", { value: "supervised" }, AUTONOMY_LABELS.supervised),
            h("option", { value: "manual_step" }, AUTONOMY_LABELS.manual_step)
          ),
          h(
            "span",
            { className: "am-meter", title: `唤醒预算 ${budget.used}/${budget.limit}` },
            h("span", { className: "am-meter-bar" }, h("span", { className: "am-meter-fill", style: { width: `${percent}%` } })),
            h("span", null, `${budget.used}/${budget.limit}`)
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              disabled: Boolean(pending),
              onClick: /* @__PURE__ */ __name(() => void run("补充预算", async () => {
                const res = await s.swarmAction(swarm.id, "/refill", {});
                if (res.budget) s.patchSwarm(swarm.id, { budget: res.budget });
                if (res.swarm) s.patchSwarm(swarm.id, { swarm: res.swarm });
                s.notify();
              }), "onClick")
            },
            "+20"
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny danger",
              disabled: Boolean(pending),
              onClick: /* @__PURE__ */ __name(() => void run("关闭协同", async () => {
                await s.swarmAction(swarm.id, "/shutdown", {});
                s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm.id);
                const coordId = detail.coordinatorSessionId;
                if (coordId) {
                  const linkedDshId = s.findDshSessionByAcpSession(coordId);
                  if (!linkedDshId || !isDshSessionOpenable(linkedDshId)) {
                    await closeAcpSessionSafe(coordId, { worktree: false });
                  }
                }
                s.notify();
              }), "onClick")
            },
            "关闭"
          )
        )
      ),
      h(AttentionInbox, { inbox: s.inbox, pending, onAction: runInboxAction }),
      h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
      ...warnings.map(
        (msg, i) => h("div", { key: i, className: "am-notice-row", "data-severity": "warning" }, msg)
      ),
      restores.length > 0 ? h(
        "div",
        { className: "am-restores", title: "关闭协同后自动恢复原默认模型/推理强度" },
        `关闭时将自动恢复 ${restores.length} 项 CLI 持久化偏好`
      ) : null,
      h(
        "div",
        { className: "am-dock-tabs" },
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "graph"), onClick: /* @__PURE__ */ __name(() => setTab("graph"), "onClick") },
          "协作图"
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "board"), onClick: /* @__PURE__ */ __name(() => setTab("board"), "onClick") },
          `看板 (${(detail.board || []).length})`
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "members"), onClick: /* @__PURE__ */ __name(() => setTab("members"), "onClick") },
          `成员 (${activeMembers.length})`
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "activity"), onClick: /* @__PURE__ */ __name(() => setTab("activity"), "onClick") },
          "实时过程"
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "skills"), onClick: /* @__PURE__ */ __name(() => setTab("skills"), "onClick") },
          "技能"
        )
      ),
      tab === "graph" ? h(SwarmGraphTab, {
        swarm,
        detail,
        proposals,
        orderedMembers,
        inspectedMember,
        goalExpanded,
        setGoalExpanded,
        diffState,
        setDiffState,
        inspectMember,
        s: s ?? null,
        pending,
        run,
        selectedVersionOf: /* @__PURE__ */ __name((memberName) => s.selectedMemberVersion(swarm.id, memberName), "selectedVersionOf"),
        onOpenBoard: openMemberBoard,
        onOpenDiff: openMemberDiff,
        onSelectVersion: selectVersion,
        coldResumeEnabled,
        ...nodeActions
      }) : null,
      tab === "board" ? h(SwarmBoardTab, {
        detail,
        orderedMembers,
        memberByName,
        boardFilter,
        setBoardFilter,
        boardMember,
        setBoardMember,
        boardQuery,
        setBoardQuery,
        postText,
        setPostText,
        postTarget,
        setPostTarget,
        pending,
        sendPost
      }) : null,
      tab === "skills" ? h(SkillBoardTab, {
        members: orderedMembers,
        cwdFor: memberCwd,
        onAlign: alignWithSkill
      }) : null,
      tab === "members" ? h(SwarmMembersTab, {
        s,
        swarm,
        detail,
        proposals,
        orderedMembers,
        inspectedMember,
        tab,
        pending,
        selectVersion,
        run,
        inspectMember,
        openMemberBoard,
        openMemberDiff,
        addOpen,
        setAddOpen,
        setNewAdapterId,
        newName,
        setNewName,
        newModel,
        setNewModel,
        newEffort,
        setNewEffort,
        newPerm,
        setNewPerm,
        newWs,
        setNewWs,
        newBrief,
        setNewBrief,
        newParent,
        setNewParent,
        readyAdapters,
        effectiveAddAdapterId,
        addCaps,
        spawnNewMember,
        diffState,
        setDiffState,
        coldResumeEnabled,
        ...nodeActions
      }) : null,
      tab === "activity" ? h(SwarmActivityTab, {
        orderedMembers,
        inspectedMember,
        inspectedFeed,
        inspectedPlan,
        postText,
        setPostText,
        pending,
        selectedVersion: selectedMemberVersion,
        versionView,
        versionFeed,
        onSelectVersion: selectVersion,
        sendPost,
        inspectMember,
        openMemberDiff,
        diffState
      }) : null
    );
  }
  __name(SwarmWorkbench, "SwarmWorkbench");
  function SwarmSection() {
    const s = useMeshStore();
    const [formOpen, setFormOpen] = React.useState(false);
    React.useEffect(() => {
      void s.refreshSwarms();
    }, []);
    const showForm = formOpen || s.swarms.length === 0;
    return h(
      "div",
      { className: "am-swarm" },
      s.swarms.length > 0 ? h(
        "div",
        { className: "am-footer-bar" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn",
            onClick: /* @__PURE__ */ __name(() => setFormOpen((value) => !value), "onClick")
          },
          showForm ? "收起发起表单" : "发起协同"
        ),
        h(
          "span",
          { className: "am-notice", "data-role": "workbench-shared" },
          "全屏与右侧 Dock 复用同一份可交互工作图：卡片上可直接暂停/继续、+ 子节点、Diff & 合并。"
        )
      ) : null,
      showForm ? h(SwarmStartForm) : null,
      h(
        "div",
        { className: "am-dock am-root am-workbench-full" },
        h(SwarmWorkbench, { variant: "full" })
      )
    );
  }
  __name(SwarmSection, "SwarmSection");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm.ts
  function RightPaneSwarm(props) {
    return h(SwarmWorkbench, { variant: "dock", sessionId: props.sessionId });
  }
  __name(RightPaneSwarm, "RightPaneSwarm");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-focus-routing.ts
  function canWakeMember(member) {
    return member.state !== "killed" && member.state !== "stopped" && member.state !== "proposed";
  }
  __name(canWakeMember, "canWakeMember");
  function blockReasonOf(member) {
    if (member.state === "killed") return "killed";
    if (member.state === "stopped") return "stopped";
    if (member.state === "proposed") return "proposed";
    return null;
  }
  __name(blockReasonOf, "blockReasonOf");
  function addressed(member) {
    return member.name === SWARM_COORDINATOR ? "@coordinator" : `@${member.name}`;
  }
  __name(addressed, "addressed");
  function oneLine(value, fallback) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return fallback;
    return text.length > 120 ? `${text.slice(0, 117)}…` : text;
  }
  __name(oneLine, "oneLine");
  function planFocusedSend(body, members, focusMember) {
    const roster = Array.isArray(members) ? [...members] : [];
    const coordinator = roster.find((member) => member.role === "coordinator") || roster.find((member) => member.name === SWARM_COORDINATOR) || null;
    const focused = focusMember && roster.some((member) => member.name === focusMember.name) ? focusMember : coordinator;
    const explicit = parseMentionedMembers(String(body || ""), roster);
    const mentions = explicit.length > 0 ? explicit : [focused?.name || coordinator?.name || SWARM_COORDINATOR];
    const addressedMembers = [];
    for (const name of mentions) {
      if (name === "all") {
        addressedMembers.push(...roster);
        continue;
      }
      const member = roster.find((entry) => entry.name === name);
      if (member) addressedMembers.push(member);
    }
    const wakeable = addressedMembers.filter(canWakeMember);
    const primary = wakeable[0] || addressedMembers[0] || null;
    const targetText = mentions.includes("all") ? "全部活跃成员" : mentions.map((name) => name === SWARM_COORDINATOR ? "@coordinator" : `@${name}`).join("、");
    if (addressedMembers.length > 0 && wakeable.length === 0) {
      const blockedMember = addressedMembers.find((member) => blockReasonOf(member)) || primary;
      const reason = blockedMember ? blockReasonOf(blockedMember) : null;
      const label = reason === "killed" ? "已被终止" : reason === "stopped" ? "已暂停（stopped）" : reason === "proposed" ? "仍是待审批提案" : "当前不可唤醒";
      return {
        mentions,
        gate: "blocked",
        blockReason: reason,
        target: blockedMember,
        hint: `${blockedMember ? addressed(blockedMember) : "该目标"} ${label}，消息无法送达。请点击「返回协调者」回到协调者会话，或显式 @ 其他活跃成员。`,
        confirmation: ""
      };
    }
    const failed = addressedMembers.find((member) => member.state === "failed") || null;
    if (failed) {
      const reason = oneLine(failed.lastError, "原因未记录");
      return {
        mentions,
        gate: "ready",
        blockReason: null,
        target: failed,
        hint: `${addressed(failed)} 上次回合失败：${reason}。继续发送将尝试唤醒该成员。`,
        confirmation: `已发送至 ${targetText}，正在尝试唤醒 ${addressed(failed)}（上次失败：${reason}）。`
      };
    }
    if (mentions.length === 1 && primary && (primary.state === "working" || primary.state === "queued")) {
      return {
        mentions,
        gate: "queued",
        blockReason: null,
        target: primary,
        hint: `${addressed(primary)} 正在执行本轮任务：消息已入队，将在本轮结束后自动送达。`,
        confirmation: `已发送至 ${addressed(primary)}；消息已入队，将在本轮结束后自动送达。`
      };
    }
    return {
      mentions,
      gate: "ready",
      blockReason: null,
      target: primary,
      hint: `发送后将经留言板定向唤醒 ${targetText}。`,
      confirmation: `已发送至 ${targetText}。`
    };
  }
  __name(planFocusedSend, "planFocusedSend");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-focus.ts
  function describeMemberScope(member, cwd) {
    return [
      displayAdapterName(member.adapterId),
      member.model ? `模型 ${member.model}` : null,
      member.reasoningEffort ? `推理 ${localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort)}` : null,
      member.branch ? `工作树 ${shorten(member.branch, 28)}` : member.workspaceMode === "inherit" ? "工作区 当前目录" : "工作区 独立工作树",
      cwd ? shorten(cwd, 48) : null,
      member.permission === "read_only" ? "只读" : null
    ].filter(Boolean).join(" · ");
  }
  __name(describeMemberScope, "describeMemberScope");
  function SwarmMemberFocusView(props) {
    const s = useMeshStore();
    const member = props.member;
    const memberSessionId = member.sessionId || "";
    const [diffText, setDiffText] = React.useState("");
    const [diffPending, setDiffPending] = React.useState(false);
    const [draft, setDraft] = React.useState("");
    const [feedback, setFeedback] = React.useState("");
    const [sendPending, setSendPending] = React.useState(false);
    const feed = memberSessionId ? s.sessionFeedBySessionId.get(memberSessionId) || [] : [];
    const activity = memberSessionId ? s.activityBySession.get(memberSessionId) || null : null;
    const plan = activity?.plan || [];
    const liveView = memberSessionId ? s.sessions.find((entry) => entry.session?.id === memberSessionId) || null : null;
    const cwd = liveView?.session?.cwd || member.worktreePath || s.settings?.defaultCwd || "";
    const historyRequested = memberSessionId ? s.hydratedFeedSessions.has(memberSessionId) : false;
    const canDiff = Boolean(memberSessionId && (member.branch || member.worktreePath));
    React.useEffect(() => {
      if (memberSessionId) void s.loadSessionHistory(memberSessionId);
    }, [memberSessionId]);
    React.useEffect(() => {
      setDraft("");
      setFeedback("");
    }, [member.name]);
    const openDiff = /* @__PURE__ */ __name(async () => {
      if (!memberSessionId || diffPending) return;
      setDiffPending(true);
      try {
        setDiffText(await loadSessionDiff(memberSessionId));
      } catch (error) {
        s.reportError(error, "读取成员 Diff 失败");
      } finally {
        setDiffPending(false);
      }
    }, "openDiff");
    const routePlan = planFocusedSend(draft, props.members || [], member);
    const canSend = Boolean(draft.trim()) && !sendPending && routePlan.gate !== "blocked";
    const submit = /* @__PURE__ */ __name(async () => {
      const text = draft.trim();
      if (!text || sendPending) return;
      if (routePlan.gate === "blocked") {
        setFeedback(routePlan.hint);
        return;
      }
      const swarmId = props.swarmId || "";
      if (!swarmId) {
        setFeedback("未找到进行中的协同，无法发送。");
        return;
      }
      setSendPending(true);
      setFeedback("");
      try {
        await s.swarmAction(swarmId, "/send", { body: text, mentions: routePlan.mentions });
        setDraft("");
        setFeedback(routePlan.confirmation);
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportServerError(error, "发送协同消息失败");
        setFeedback(describeError(error, "发送协同消息失败"));
      } finally {
        setSendPending(false);
      }
    }, "submit");
    const emptyText = !memberSessionId ? "该成员尚未建立活动会话，暂无会话轨迹。" : historyRequested ? `@${member.name} 的会话暂无已保存的输出；开始工作后会在这里实时展示工具调用与回复。` : `正在读取 @${member.name} 的会话轨迹…`;
    const body = feed.length > 0 ? h(TranscriptView, {
      messages: feed,
      adapterId: member.adapterId,
      pair: `focus:${memberSessionId || member.name}`,
      ...memberSessionId ? { streamScope: `feed:${memberSessionId}` } : {},
      className: "am-mesh-body"
    }) : h("div", { className: "am-empty-card" }, emptyText);
    return h(
      "div",
      { className: "am-mesh am-root am-mesh-focus", "data-focus-member": member.name },
      h(
        "div",
        {
          className: "am-focus-bar",
          "data-role": "member-focus-bar",
          "data-member": member.name,
          "data-adapter": member.adapterId,
          "data-state": member.state
        },
        h(
          "div",
          { className: "am-focus-main" },
          h("span", { className: "am-focus-face" }, h(AgentFace, { adapterId: member.adapterId, size: 22 })),
          h(
            "div",
            { className: "am-focus-text" },
            h(
              "div",
              { className: "am-focus-title" },
              h("span", null, `@${member.name}`),
              h("span", { className: "am-tag" }, depthLabel(member.depth)),
              h(StatusPill, { status: member.state }),
              member.branch ? h(BranchIcon, { size: 13 }) : null
            ),
            h("div", { className: "am-focus-meta" }, describeMemberScope(member, cwd))
          )
        ),
        h(
          "div",
          { className: "am-ctrl-group", style: { flexWrap: "nowrap" } },
          canDiff ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-role": "member-focus-diff",
              disabled: diffPending,
              title: "读取该成员工作树的 Diff（只读，不触发任何 Agent 调用）",
              onClick: /* @__PURE__ */ __name(() => void openDiff(), "onClick")
            },
            diffPending ? "读取中…" : "Diff"
          ) : null,
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny primary",
              "data-role": "member-focus-back",
              title: "回到协调者主会话",
              onClick: /* @__PURE__ */ __name(() => props.onBack(), "onClick")
            },
            "返回协调者"
          )
        )
      ),
      plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
      diffText ? h("pre", { className: "am-diff-box" }, diffText) : null,
      body,
      h(
        "div",
        { className: "am-focus-composer", "data-role": "member-focus-composer" },
        h(
          "div",
          { className: "am-focus-note", "data-role": "member-focus-routing-note" },
          `焦点在 @${member.name}：发送将经留言板定向路由到该成员。槽位偏好仅在协调者焦点生效；这里不会创建新成员，也不会直接派发。`
        ),
        h(
          "div",
          {
            className: "am-focus-feedback",
            "data-role": "member-focus-feedback",
            "data-gate": routePlan.gate
          },
          feedback || routePlan.hint
        ),
        h(
          "div",
          { className: "am-bar" },
          h("input", {
            className: "am-focus-input",
            "data-role": "member-focus-input",
            value: draft,
            disabled: sendPending,
            placeholder: `向 @${member.name} 发送消息（Enter 发送）`,
            "aria-label": `向聚焦成员 @${member.name} 发送消息`,
            onChange: /* @__PURE__ */ __name((event) => {
              setDraft(event.target.value);
              setFeedback("");
            }, "onChange"),
            onKeyDown: /* @__PURE__ */ __name((event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent?.isComposing) {
                event.preventDefault();
                void submit();
              }
            }, "onKeyDown")
          }),
          routePlan.gate === "blocked" ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny primary",
              "data-role": "member-focus-return",
              title: "回到协调者会话继续发送",
              onClick: /* @__PURE__ */ __name(() => props.onBack(), "onClick")
            },
            "返回协调者"
          ) : null,
          h(
            "button",
            {
              type: "button",
              className: "am-send-circle",
              "data-role": "member-focus-send",
              disabled: !canSend,
              title: routePlan.gate === "blocked" ? routePlan.hint : "发送（Enter）",
              onClick: /* @__PURE__ */ __name(() => void submit(), "onClick")
            },
            sendPending ? "…" : "↑"
          )
        )
      )
    );
  }
  __name(SwarmMemberFocusView, "SwarmMemberFocusView");

  // packages/dsh-plugin-agent-mesh/ui/src/components/conversation.ts
  var MERGE_STRATEGIES = [
    { id: "merge", label: "merge" },
    { id: "ff-only", label: "ff-only" },
    { id: "squash", label: "squash" }
  ];
  function WorktreeActions(props) {
    const [strategy, setStrategy] = React.useState("merge");
    const [commitMessage, setCommitMessage] = React.useState("");
    const [pending, setPending] = React.useState("");
    const run = /* @__PURE__ */ __name(async (label, action) => {
      if (pending) return;
      setPending(label);
      try {
        await action();
      } catch (error) {
        store.reportError(error, `${label}失败`);
      } finally {
        setPending("");
      }
    }, "run");
    const actions = [];
    if (props.worktree) {
      actions.push(
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run("读取 Diff", async () => props.onDiff(await loadSessionDiff(props.sessionId))), "onClick")
          },
          "Diff"
        ),
        h(
          "select",
          {
            className: "am-ghost-select",
            value: strategy,
            title: "合并策略",
            onChange: /* @__PURE__ */ __name((event) => setStrategy(event.target.value), "onChange")
          },
          ...MERGE_STRATEGIES.map(
            (item) => h("option", { key: item.id, value: item.id }, item.label)
          )
        ),
        h("input", {
          className: "am-ghost-input",
          value: commitMessage,
          placeholder: "提交信息（可选）",
          title: "合并提交信息",
          onChange: /* @__PURE__ */ __name((event) => setCommitMessage(event.target.value), "onChange")
        }),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run(
              "合并预检",
              () => mergeSession(props.sessionId, {
                dryRun: true,
                strategy,
                commitMessage: commitMessage.trim() || void 0
              }).then((result) => props.onMerge?.(result, true))
            ), "onClick")
          },
          "预检"
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run(
              "合并",
              () => mergeSession(props.sessionId, {
                dryRun: false,
                strategy,
                commitMessage: commitMessage.trim() || void 0
              }).then((result) => props.onMerge?.(result, false))
            ), "onClick")
          },
          "合并"
        )
      );
    }
    if (props.onClosed) {
      actions.push(
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny danger",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run("关闭会话", async () => {
              await closeAcpSession(props.sessionId, { worktree: props.worktree });
              props.onClosed?.();
            }), "onClick")
          },
          "关闭"
        )
      );
    }
    return h("div", { className: "am-ctrl-group" }, ...actions);
  }
  __name(WorktreeActions, "WorktreeActions");
  function MeshConversation(props) {
    const s = useMeshStore();
    const sessionId = props.matched?.sessionId || props.sessionId;
    const active = s.targetFor(sessionId);
    const [diffOpen, setDiffOpen] = React.useState(false);
    const [splitError, setSplitError] = React.useState("");
    const [cancelling, setCancelling] = React.useState(false);
    const pair = `${sessionId}:${active}`;
    const adapter = s.adapters.find((a) => a.id === active);
    const boundSessionId = s.boundSessionByPair.get(pair);
    const liveView = boundSessionId ? s.sessions.find((v) => v.session?.id === boundSessionId) : null;
    const liveBoundSessionId = boundSessionId && liveView && liveView.session?.status !== "closed" ? boundSessionId : "";
    const activeSwarm = s.findSwarmForSession(sessionId);
    const focusedMember = activeSwarm ? s.focusedSwarmMember(sessionId) : null;
    const focusedWorker = focusedMember && focusedMember.role !== "coordinator" ? focusedMember : null;
    const swarmDraft = s.getSwarmDraft(sessionId);
    const swarmMode = Boolean(activeSwarm || swarmDraft.active);
    const [swarmBusy, setSwarmBusy] = React.useState(false);
    const caps = extractCaps(adapter, liveView?.session);
    const isProbing = s.probingIds.has(active);
    const wsMode = s.getWorkspaceMode(sessionId);
    const busy = s.busyPairs.has(pair);
    const diffText = s.diffByPair.get(pair);
    const messages = s.messagesByPair.get(pair) || [];
    const cwd = liveView?.session?.cwd || resolveSessionCwd(appCtx, sessionId);
    const promptCaps = liveView?.session?.agentCapabilities?.promptCapabilities ?? null;
    const catalog = useSkillCatalog(active, cwd || s.settings?.defaultCwd || "");
    const commands = skillComposerCommands(catalog, boundSessionId ? s.commandsBySession.get(boundSessionId) || [] : []);
    const queue = s.queueByPair.get(pair) || [];
    const plan = s.planByPair.get(pair) || [];
    const notices = s.noticesByPair.get(pair) || [];
    const pairStats = s.statsByPair.get(pair);
    React.useEffect(() => {
      s.ensureProbed(active);
    }, [active]);
    React.useEffect(() => {
      s.ensureTranscript(pair);
    }, [pair]);
    React.useEffect(() => {
      if (!liveBoundSessionId && wsMode === "inherit" && cwd) {
        s.prewarmAgent(active, cwd);
      }
    }, [active, liveBoundSessionId, wsMode, cwd]);
    React.useEffect(() => {
      if (focusedWorker?.sessionId) void s.loadSessionHistory(focusedWorker.sessionId);
    }, [focusedWorker?.sessionId]);
    const currentModelId = s.selectedModelByPair.get(pair) || adapter?.defaultModelId || caps.models?.currentId || "";
    const currentEffortId = s.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort || caps.efforts?.currentId || "";
    const currentModeId = s.selectedModeByPair.get(pair) || adapter?.defaultModeId || caps.modes?.currentId || "";
    const currentPermissionPolicy = s.selectedPermissionByPair.get(pair) || asPermissionPolicy(liveView?.session?.metadata?.permissionPolicy) || adapter?.permissionPolicy || s.settings?.defaultPermissionPolicy || "ask_user";
    const handleModelChange = /* @__PURE__ */ __name(async (nextModel) => {
      s.selectedModelByPair.set(pair, nextModel);
      s.notify();
      if (!liveBoundSessionId) return;
      try {
        const res = await setSessionModel(liveBoundSessionId, nextModel);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
      } catch (error) {
        s.reportError(error, "切换模型失败");
      }
      if (s.sseState !== "open") await s.refreshState();
    }, "handleModelChange");
    const handleEffortChange = /* @__PURE__ */ __name(async (nextEffort) => {
      s.selectedEffortByPair.set(pair, nextEffort);
      s.notify();
      if (!liveBoundSessionId || !caps.efforts?.configId) return;
      try {
        const res = await setSessionConfigOption(liveBoundSessionId, caps.efforts.configId, nextEffort);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
      } catch (error) {
        s.reportError(error, "切换思考强度失败");
      }
      if (s.sseState !== "open") await s.refreshState();
    }, "handleEffortChange");
    const handleModeChange = /* @__PURE__ */ __name(async (nextMode) => {
      s.selectedModeByPair.set(pair, nextMode);
      s.notify();
      if (!liveBoundSessionId) return;
      try {
        const res = await setSessionMode(liveBoundSessionId, nextMode);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
      } catch (error) {
        s.reportError(error, "切换运行模式失败");
      }
      if (s.sseState !== "open") await s.refreshState();
    }, "handleModeChange");
    const handlePermissionChange = /* @__PURE__ */ __name(async (nextPolicy) => {
      s.selectedPermissionByPair.set(pair, nextPolicy);
      s.notify();
      if (liveBoundSessionId) {
        try {
          const res = await setSessionPermissionPolicy(liveBoundSessionId, nextPolicy);
          if (res?.session) {
            s.mergeSessionView(res.session);
            s.notify();
          }
        } catch (error) {
          s.reportError(error, "切换权限策略失败");
        }
      }
      await persistBinding(sessionId, active, { permissionPolicy: nextPolicy });
      if (s.sseState !== "open") await s.refreshState();
    }, "handlePermissionChange");
    const cancelTurn = /* @__PURE__ */ __name(async () => {
      if (cancelling) return;
      setCancelling(true);
      try {
        const stopped = await cancelAsk(pair);
        if (stopped?.cancelled) return;
        if (!liveBoundSessionId) {
          s.setError("没有正在运行的回合可中断（可能刚结束）。");
          return;
        }
        await cancelSession(liveBoundSessionId);
      } catch (error) {
        s.reportError(error, "中断失败");
      } finally {
        setCancelling(false);
      }
    }, "cancelTurn");
    const closeConversation = /* @__PURE__ */ __name(async () => {
      if (liveBoundSessionId) {
        try {
          await closeAcpSessionSafe(liveBoundSessionId, { worktree: Boolean(liveView?.worktree) });
        } catch (error) {
          s.reportError(error, "关闭会话失败");
        }
      }
      await s.setTarget(sessionId, "dsh");
    }, "closeConversation");
    const relatedApprovals = s.pendingApprovals.filter(
      (a) => liveBoundSessionId && a.sessionId === liveBoundSessionId || a.adapterId === active
    );
    const blankComposer = messages.length === 0 && !liveBoundSessionId && !activeSwarm && !props.inPane;
    const blankRef = React.useRef(null);
    (React.useLayoutEffect ?? React.useEffect)(() => {
      const wrap = blankRef.current;
      if (!wrap || typeof window === "undefined") return void 0;
      wrap.style.removeProperty("margin-top");
      wrap.style.removeProperty("padding-bottom");
      if (!blankComposer) return void 0;
      const content = wrap.closest("[data-conversation-content]");
      const anchor = store.heroAnchors.get(sessionId);
      const card = wrap.querySelector(".am-composer");
      if (content?.getAttribute("data-content-phase") !== "hero" || !anchor || !card) return void 0;
      const stack = wrap.previousElementSibling?.firstElementChild;
      const stackStyle = stack ? window.getComputedStyle(stack) : null;
      const gap = Number.parseFloat(stackStyle?.rowGap || "") || 8;
      const pad = Number.parseFloat(stackStyle?.paddingBottom || "") || 32;
      const place = /* @__PURE__ */ __name(() => {
        const height = card.getBoundingClientRect().height;
        wrap.style.marginTop = `${Math.round(gap - pad)}px`;
        wrap.style.paddingBottom = `${Math.round(Math.max(0, anchor.height - height) + pad)}px`;
      }, "place");
      place();
      if (typeof ResizeObserver === "undefined") return void 0;
      const observer = new ResizeObserver(place);
      observer.observe(card);
      return () => observer.disconnect();
    }, [blankComposer, sessionId, messages.length]);
    if (focusedWorker) {
      return h(SwarmMemberFocusView, {
        member: focusedWorker,
        members: activeSwarm?.members || [],
        swarmId: activeSwarm?.swarm.id || "",
        onBack: /* @__PURE__ */ __name(() => {
          s.clearSwarmFocus(sessionId);
          s.setRightPaneState({ memberName: null });
        }, "onBack")
      });
    }
    const pickAgent = /* @__PURE__ */ __name((adapterId) => {
      if (adapterId === active) return;
      const keepSwarmTakeover = Boolean(swarmMode);
      const blank = s.messageCount(sessionId) === 0;
      if (blank) {
        void s.setTarget(sessionId, adapterId, { takeover: keepSwarmTakeover });
        return;
      }
      void startConversation({
        adapterId,
        baseSessionId: sessionId,
        workspaceMode: wsMode,
        draft: s.composerDrafts.get(sessionId) || ""
      });
    }, "pickAgent");
    const exitSwarmMode = /* @__PURE__ */ __name(() => {
      if (active === "dsh" && !liveBoundSessionId && s.messageCount(sessionId) === 0) {
        void s.setTarget(sessionId, "dsh");
      }
    }, "exitSwarmMode");
    const openSwarmDock = /* @__PURE__ */ __name((tab = "graph", memberName = null) => {
      const targetSwarmId = activeSwarm?.swarm?.id || s.swarms[0]?.swarm?.id || null;
      setSplitError(
        openRightPane({
          mode: "swarm",
          dshSessionId: sessionId,
          swarmId: targetSwarmId,
          tab,
          memberName
        })
      );
    }, "openSwarmDock");
    const handleSwarmSend = /* @__PURE__ */ __name(async (text, segments = []) => {
      const cleanText = String(text || "").trim();
      if (!cleanText || swarmBusy) return;
      setSwarmBusy(true);
      const { slotsPayload } = resolveSwarmSlots(swarmDraft.slots || []);
      const userMessagePayload = {
        role: "user",
        text: cleanText,
        ...Array.isArray(segments) && segments.length > 0 ? { segments } : {}
      };
      const explicitModelId = s.selectedModelByPair.get(pair) || adapter?.defaultModelId || "";
      const explicitEffortId = s.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort || "";
      const explicitModeId = s.selectedModeByPair.get(pair) || adapter?.defaultModeId || "";
      try {
        if (!activeSwarm) {
          const readyAdapterIds = s.adapters.filter((a) => a.found && a.enabled).map((a) => a.id);
          const payload = {
            goal: cleanText,
            permissionCeiling: swarmDraft.permissionCeiling || "workspace_full",
            allowedAdapters: readyAdapterIds,
            ...slotsPayload.length > 0 ? { slots: slotsPayload } : {},
            ...liveBoundSessionId ? { coordinatorSessionId: liveBoundSessionId } : {
              coordinatorAdapterId: active,
              cwd: cwd || void 0,
              ...explicitModelId ? { coordinatorModelId: explicitModelId } : {},
              ...explicitEffortId ? { coordinatorReasoningEffort: explicitEffortId } : {},
              ...explicitModeId ? { coordinatorModeId: explicitModeId } : {},
              coordinatorPermissionPolicy: currentPermissionPolicy || void 0
            }
          };
          s.appendMessage(pair, userMessagePayload);
          const detail = await s.startSwarm(payload);
          if (detail?.coordinatorSessionId) {
            s.boundSessionByPair.set(pair, detail.coordinatorSessionId);
            await persistBinding(sessionId, active, {
              acpSessionId: detail.coordinatorSessionId,
              title: cleanText.slice(0, 28) || displayAdapterName(active),
              cwd: detail.swarm?.projectId || cwd || "",
              workspaceMode: wsMode,
              modelId: currentModelId,
              reasoningEffort: currentEffortId,
              modeId: currentModeId,
              permissionPolicy: currentPermissionPolicy
            });
          }
          s.appendMessage(pair, {
            role: "tool",
            text: `已启动 Swarm 协同（${(detail.members || []).length} 成员），可在右侧看板实时查看协作图、留言板与子 Agent 过程。`,
            status: "completed"
          });
          s.setSwarmDraft(sessionId, { active: false, slots: [] });
          openRightPane({
            mode: "swarm",
            dshSessionId: sessionId,
            swarmId: detail.swarm.id,
            tab: "graph"
          });
          if (s.sseState !== "open") await s.refreshState();
          return;
        }
        const focusMember = s.focusedSwarmMember(sessionId);
        const focusIsCoordinator = !focusMember || focusMember.role === "coordinator" || focusMember.name === SWARM_COORDINATOR;
        const plan2 = planFocusedSend(cleanText, activeSwarm.members || [], focusMember);
        if (plan2.gate === "blocked") {
          s.setError(plan2.hint);
          return;
        }
        s.appendMessage(pair, userMessagePayload);
        await s.swarmAction(activeSwarm.swarm.id, "/send", {
          body: cleanText,
          mentions: plan2.mentions,
          ...focusIsCoordinator && slotsPayload.length > 0 ? { slots: slotsPayload } : {}
        });
        s.appendMessage(pair, { role: "tool", text: plan2.confirmation, status: "completed" });
        s.setSwarmDraft(sessionId, { slots: [] });
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportServerError(error, activeSwarm ? "发送协同指令失败" : "启动 Swarm 失败");
      } finally {
        setSwarmBusy(false);
      }
    }, "handleSwarmSend");
    const composerControls = h(
      React.Fragment,
      null,
      h(AgentSwitch, {
        current: active,
        onPick: pickAgent,
        onEnd: /* @__PURE__ */ __name(() => void closeConversation(), "onEnd")
      }),
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          "data-on": String(swarmMode),
          title: activeSwarm ? "当前会话正在进行 Swarm 协同，点击打开右侧协同看板" : "开启 / 关闭 Swarm 多 Agent 协同模式",
          onClick: /* @__PURE__ */ __name(() => {
            if (activeSwarm) {
              openSwarmDock("graph");
              return;
            }
            const nextActive = !swarmDraft.active;
            s.setSwarmDraft(sessionId, { active: nextActive });
            if (!nextActive) exitSwarmMode();
          }, "onClick")
        },
        activeSwarm ? "⚡ 协同中" : "⚡ 协同"
      ),
      h(ModelConfigSwitch, {
        caps,
        isProbing,
        currentModelId,
        currentEffortId,
        currentModeId,
        onModelChange: /* @__PURE__ */ __name((nextModel) => void handleModelChange(nextModel), "onModelChange"),
        onEffortChange: /* @__PURE__ */ __name((nextEffort) => void handleEffortChange(nextEffort), "onEffortChange"),
        onModeChange: /* @__PURE__ */ __name((nextMode) => void handleModeChange(nextMode), "onModeChange")
      }),
      h(PermissionSwitch, {
        value: currentPermissionPolicy,
        onChange: /* @__PURE__ */ __name((nextPolicy) => {
          if (typeof nextPolicy === "string") void handlePermissionChange(nextPolicy);
        }, "onChange")
      }),
      !liveBoundSessionId ? h(WorktreeToggle, {
        mode: wsMode,
        onChange: /* @__PURE__ */ __name((mode) => {
          if (mode === "inherit" || mode === "worktree") s.setWorkspaceMode(sessionId, mode);
        }, "onChange")
      }) : null
    );
    return h(
      "div",
      {
        className: `am-mesh am-root${props.inPane ? " am-mesh-pane" : ""}${blankComposer ? " am-mesh-blank" : ""}`,
        ref: blankRef
      },
      liveView?.worktree && liveBoundSessionId ? h(
        "div",
        { className: "am-mesh-head" },
        h(
          "span",
          { className: "am-mesh-id" },
          h(BranchIcon, { size: 14 }),
          h("span", null, liveView.worktree.branch)
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          h(WorktreeActions, {
            sessionId: liveBoundSessionId,
            worktree: true,
            onDiff: /* @__PURE__ */ __name((text) => {
              s.diffByPair.set(pair, text);
              setDiffOpen(true);
              s.notify();
            }, "onDiff"),
            onMerge: /* @__PURE__ */ __name((result, dryRun) => s.appendMessage(pair, {
              role: "tool",
              text: describeMerge(result, dryRun)
            }), "onMerge")
          })
        )
      ) : null,
      activeSwarm && !props.inPane ? h(
        "div",
        { className: "am-swarm-strip" },
        h(
          "div",
          { className: "am-swarm-strip-main" },
          h(StatusPill, { status: activeSwarm.swarm.status }),
          h("strong", null, shorten(activeSwarm.swarm.title || activeSwarm.swarm.goal || "Swarm 协同", 36)),
          h(
            "span",
            { className: "am-dim" },
            `${(activeSwarm.members || []).length} 成员${(activeSwarm.members || []).some((m) => m.depth >= 2) ? `（含 ${(activeSwarm.members || []).filter((m) => m.depth >= 2).length} 子 Agent）` : ""} · 预算 ${activeSwarm.budget?.used ?? 0}/${activeSwarm.budget?.limit ?? 0}`
          )
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => openSwarmDock("graph"), "onClick") },
            "协作图"
          ),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => openSwarmDock("board"), "onClick") },
            `看板 (${(activeSwarm.board || []).length})`
          ),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => openSwarmDock("activity"), "onClick") },
            "子 Agent 过程"
          )
        )
      ) : null,
      plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
      splitError ? h("div", { className: "am-error-inline" }, splitError) : null,
      h(NoticeRows, { notices, onDismiss: /* @__PURE__ */ __name((id) => s.dismissNotice(pair, id), "onDismiss") }),
      messages.length > 0 ? h(TranscriptView, {
        messages,
        adapterId: active,
        pair,
        streamScope: `chat:${pair}`,
        lastTurnMs: pairStats?.lastMs,
        busy: busy || swarmBusy
      }) : h(
        "div",
        { className: "am-empty-state" },
        h("span", { className: "am-empty-face" }, h(AgentFace, { adapterId: active, size: 40 })),
        h("div", { className: "am-empty-title" }, `与 ${displayAdapterName(active, adapter?.title)} 对话`),
        h(
          "div",
          { className: "am-empty-hint" },
          "上下文独立保存，可随时切换 Agent，或用 ⚡ 协同 让多个 Agent 并行处理同一目标。"
        )
      ),
      diffOpen && diffText ? h("pre", { className: "am-diff-box" }, diffText) : null,
      relatedApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: relatedApprovals }) : null,
      h(MeshComposer, {
        sessionId,
        adapterId: active,
        adapterTitle: adapter?.title,
        pair,
        busy: busy || swarmBusy,
        stopping: cancelling,
        cwd,
        promptCaps,
        commands,
        queue,
        swarmMode,
        activeSwarm,
        swarmDraft,
        onOpenSwarmDock: /* @__PURE__ */ __name(() => openSwarmDock("graph"), "onOpenSwarmDock"),
        onExitSwarm: exitSwarmMode,
        onSwarmSend: /* @__PURE__ */ __name((text, segments) => void handleSwarmSend(text, segments), "onSwarmSend"),
        controls: composerControls,
        meter: h(UsageMeter, {
          usage: s.usageByPair.get(pair),
          totals: s.tokenTotalsByPair.get(pair),
          stats: s.statsByPair.get(pair)
        }),
        onSend: /* @__PURE__ */ __name((text, content, attachments) => void sendToExternalAgent({
          sessionKey: sessionId,
          adapterId: active,
          prompt: text,
          content,
          attachments,
          cwd
        }), "onSend"),
        onQueue: /* @__PURE__ */ __name((item) => s.enqueue(pair, item), "onQueue"),
        onDequeue: /* @__PURE__ */ __name((id) => s.dequeue(pair, id), "onDequeue"),
        onSteer: /* @__PURE__ */ __name((id) => void steerQueuedItem({ sessionKey: sessionId, adapterId: active, cwd, itemId: id }), "onSteer"),
        onCancel: /* @__PURE__ */ __name(() => void cancelTurn(), "onCancel")
      })
    );
  }
  __name(MeshConversation, "MeshConversation");
  function RightPaneTabTitle() {
    const swarmCount = useMeshStore((s) => s.swarms.length);
    return h(
      "span",
      { style: { display: "inline-flex", alignItems: "center", gap: "6px" } },
      h(AgentMeshNavIcon, { size: 15 }),
      h("span", null, swarmCount > 0 ? `协同看板 (${swarmCount})` : "协同看板")
    );
  }
  __name(RightPaneTabTitle, "RightPaneTabTitle");
  function RightPaneConversation(props) {
    const sessionId = props.sessionId || store.splitSessionId;
    return h(
      "div",
      { className: "am-dock am-root" },
      h(ErrorRow),
      h(RightPaneSwarm, { sessionId })
    );
  }
  __name(RightPaneConversation, "RightPaneConversation");
  function ComposerAgentSwitch(props) {
    const sessionId = props.sessionId;
    const rootRef = React.useRef(null);
    const [adapters, currentTarget, wsMode] = useMeshStore(
      (s) => [
        s.adapters,
        sessionId ? s.targetFor(sessionId) : "dsh",
        sessionId ? s.getWorkspaceMode(sessionId) : "inherit"
      ]
    );
    const blank = props.useSession ? props.useSession((snapshot) => snapshot.blank) : true;
    if (!sessionId) return null;
    const pickAgent = /* @__PURE__ */ __name((adapterId, origin) => {
      if (adapterId === "dsh") {
        void store.setTarget(sessionId, "dsh");
        return;
      }
      const draft = readComposerDraft(origin || rootRef.current);
      if (draft.trim()) store.composerDrafts.set(sessionId, draft);
      const bar = readComposerBar(origin || rootRef.current);
      if (bar) store.heroAnchors.set(sessionId, bar);
      if (blank && store.messageCount(sessionId) === 0) {
        void store.setTarget(sessionId, adapterId);
        return;
      }
      void startConversation({
        adapterId,
        baseSessionId: sessionId,
        workspaceMode: wsMode,
        draft
      });
    }, "pickAgent");
    const startQuickSwarm = /* @__PURE__ */ __name(async () => {
      const ready = adapters.filter((a) => a.found && a.enabled);
      const preferred = ready.find((a) => a.id === currentTarget) || ready.find((a) => a.id === "dsh") || ready[0];
      if (!preferred) {
        store.setError("未检测到可用的 Agent CLI，请先在设置中检查「智能体」配置。");
        return;
      }
      if (blank && store.messageCount(sessionId) === 0) {
        const draft = readComposerDraft(rootRef.current);
        if (draft.trim()) store.composerDrafts.set(sessionId, draft);
        store.setSwarmDraft(sessionId, { active: true });
        await store.setTarget(sessionId, preferred.id, { takeover: true });
        return;
      }
      const createdId = await startConversation({
        adapterId: preferred.id,
        baseSessionId: sessionId,
        workspaceMode: "inherit"
      });
      if (createdId) {
        store.setSwarmDraft(createdId, { active: true });
      }
    }, "startQuickSwarm");
    return h(
      "span",
      { className: "am-inline-tools", ref: rootRef },
      h(AgentSwitch, {
        current: currentTarget,
        onPick: pickAgent,
        openDirection: "up"
      }),
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          title: "一键进入 Swarm 多 Agent 协同模式，可 @ 不同 Agent 并指定模型与推理强度",
          onClick: /* @__PURE__ */ __name(() => void startQuickSwarm(), "onClick")
        },
        "⚡ 协同"
      ),
      h(WorktreeToggle, {
        mode: wsMode,
        onChange: /* @__PURE__ */ __name((mode) => {
          if (mode === "inherit" || mode === "worktree") store.setWorkspaceMode(sessionId, mode);
        }, "onChange")
      })
    );
  }
  __name(ComposerAgentSwitch, "ComposerAgentSwitch");

  // packages/dsh-plugin-agent-mesh/ui/src/actions.ts
  var takeoverDispose = null;
  var takeoverSignature = "";
  var warnedMissingStatus = false;
  function resetTakeover() {
    takeoverDispose?.();
    takeoverDispose = null;
    takeoverSignature = "";
  }
  __name(resetTakeover, "resetTakeover");
  function resolveSessionCwd(ctx, sessionId) {
    try {
      const sessionsSvc = ctx?.get?.("sessions");
      const snap = sessionsSvc?.list?.getSnapshot?.();
      const targetId = sessionId || snap?.current;
      if (targetId && snap?.byId?.[targetId]?.cwd) {
        return snap.byId[targetId].cwd;
      }
      const wsSvc = ctx?.get?.("workspaces");
      const wsSnap = wsSvc?.list?.getSnapshot?.();
      if (targetId && Array.isArray(wsSnap?.items)) {
        const hit = wsSnap.items.find(
          (w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(targetId)
        );
        if (hit?.path) return hit.path;
      }
      if (Array.isArray(wsSnap?.items) && wsSnap.items[0]?.path) {
        return wsSnap.items[0].path;
      }
    } catch (error) {
      console.warn("[agent-mesh] could not resolve session cwd:", error);
    }
    return store.settings?.defaultCwd || "";
  }
  __name(resolveSessionCwd, "resolveSessionCwd");
  var NEW_DSH_SESSION_GRACE_MS = 1e4;
  function markDshSessionTouched(dshSessionId) {
    if (!dshSessionId || dshSessionId === "__hero__") return;
    store.recentlyCreatedDshIds.set(dshSessionId, Date.now());
  }
  __name(markDshSessionTouched, "markDshSessionTouched");
  function isRecentlyCreatedDshSession(dshSessionId) {
    const ts = store.recentlyCreatedDshIds.get(dshSessionId);
    if (!ts) return false;
    if (Date.now() - ts > NEW_DSH_SESSION_GRACE_MS) {
      store.recentlyCreatedDshIds.delete(dshSessionId);
      return false;
    }
    return true;
  }
  __name(isRecentlyCreatedDshSession, "isRecentlyCreatedDshSession");
  function getArchivedDshSessionIds() {
    try {
      const ids = getWorkspacesService()?.list?.getSnapshot?.()?.archivedSessionIds;
      if (Array.isArray(ids) && ids.length > 0) return new Set(ids);
    } catch (error) {
      console.warn("[agent-mesh] could not read archived sessions:", error);
    }
    return /* @__PURE__ */ new Set();
  }
  __name(getArchivedDshSessionIds, "getArchivedDshSessionIds");
  function isDshSessionArchived(dshSessionId, listSnap, archivedIds) {
    if (!dshSessionId) return false;
    const set = archivedIds || getArchivedDshSessionIds();
    if (set.has(dshSessionId)) return true;
    const row = listSnap?.byId?.[dshSessionId];
    return Boolean(row && (row.archived || row.archivedAt));
  }
  __name(isDshSessionArchived, "isDshSessionArchived");
  function isDshSessionOpenable(dshSessionId, listSnap, archivedIds) {
    if (!dshSessionId || dshSessionId === "__hero__") return false;
    const snap = listSnap || getSessionsService()?.list?.getSnapshot?.();
    if (isDshSessionArchived(dshSessionId, snap, archivedIds)) return false;
    if (snap && snap.phase === "ready") {
      return Boolean(snap.byId?.[dshSessionId]);
    }
    return true;
  }
  __name(isDshSessionOpenable, "isDshSessionOpenable");
  function collectAcpSessionsForDsh(dshSessionId) {
    const ids = /* @__PURE__ */ new Set();
    const binding = store.bindings[dshSessionId];
    if (binding?.acpSessionId) ids.add(binding.acpSessionId);
    const prefix = `${dshSessionId}:`;
    for (const [pair, acpId] of store.boundSessionByPair.entries()) {
      if (pair.startsWith(prefix) && acpId) ids.add(acpId);
    }
    return [...ids];
  }
  __name(collectAcpSessionsForDsh, "collectAcpSessionsForDsh");
  function clearBoundPairsForDsh(dshSessionId) {
    const prefix = `${dshSessionId}:`;
    for (const pair of [...store.boundSessionByPair.keys()]) {
      if (pair.startsWith(prefix)) store.boundSessionByPair.delete(pair);
    }
  }
  __name(clearBoundPairsForDsh, "clearBoundPairsForDsh");
  async function clearBindingAcpSession(dshSessionId, binding) {
    if (!dshSessionId || !binding?.adapterId || !binding.acpSessionId) return;
    if (store.clearingBindingIds.has(dshSessionId)) return;
    store.clearingBindingIds.add(dshSessionId);
    try {
      await apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
        method: "POST",
        body: JSON.stringify({
          adapterId: binding.adapterId,
          acpSessionId: ""
        })
      });
      if (store.bindings[dshSessionId]) {
        const next = { ...store.bindings[dshSessionId] };
        delete next.acpSessionId;
        store.bindings = { ...store.bindings, [dshSessionId]: next };
      }
    } catch (error) {
      store.reportError(error, "更新已归档会话绑定失败");
    } finally {
      store.clearingBindingIds.delete(dshSessionId);
    }
  }
  __name(clearBindingAcpSession, "clearBindingAcpSession");
  async function closeAcpSessionSafe(acpSessionId, options = {}) {
    if (!acpSessionId || store.closingSessionIds.has(acpSessionId)) return;
    store.closingSessionIds.add(acpSessionId);
    try {
      const dependentSwarms = store.swarms.filter(
        (entry) => entry?.coordinatorSessionId === acpSessionId && entry?.swarm?.id
      );
      for (const entry of dependentSwarms) {
        const swarmId = entry.swarm.id;
        if (store.closingSwarmIds.has(swarmId)) continue;
        store.closingSwarmIds.add(swarmId);
        try {
          await store.swarmAction(swarmId, "/shutdown", {});
          store.swarms = store.swarms.filter((item) => item.swarm.id !== swarmId);
        } catch (error) {
          console.warn("[agent-mesh] shutdown dependent swarm failed:", error);
        } finally {
          store.closingSwarmIds.delete(swarmId);
        }
      }
      await closeAcpSession(acpSessionId, options);
      store.clearBoundSession(acpSessionId);
      store.activityBySession.delete(acpSessionId);
      store.patchSession(acpSessionId, { status: "closed" });
      store.notify();
    } finally {
      store.closingSessionIds.delete(acpSessionId);
    }
  }
  __name(closeAcpSessionSafe, "closeAcpSessionSafe");
  function pruneDeadBindings() {
    const sessions = getSessionsService();
    const snap = sessions?.list?.getSnapshot?.();
    const archivedIds = getArchivedDshSessionIds();
    const ready = Boolean(snap && snap.phase === "ready");
    if (!ready && archivedIds.size === 0) return;
    const byId = snap?.byId || {};
    const candidateIds = /* @__PURE__ */ new Set([
      ...store.externalIds(),
      ...Object.keys(store.bindings || {})
    ]);
    let changed = false;
    for (const id of candidateIds) {
      if (!id || id === "__hero__") continue;
      const binding = store.bindings[id];
      const acpIds = collectAcpSessionsForDsh(id);
      if (isDshSessionArchived(id, snap, archivedIds)) {
        store.nudgedIds.delete(id);
        const liveIds = acpIds.filter((acpId) => {
          if (!store.sessionsLoaded) return true;
          const view = store.sessions.find((v) => v.session?.id === acpId);
          return Boolean(view && view.session?.status !== "closed");
        });
        if (liveIds.length > 0 || binding?.acpSessionId) {
          clearBoundPairsForDsh(id);
          changed = true;
          for (const acpId of liveIds) {
            void closeAcpSessionSafe(acpId, { worktree: false }).catch(
              (error) => store.reportError(error, "清理已归档会话失败")
            );
          }
          if (binding?.acpSessionId) {
            void clearBindingAcpSession(id, binding);
          }
        }
        continue;
      }
      if (!ready) continue;
      if (byId[id]) {
        store.seenInList.add(id);
        store.recentlyCreatedDshIds.delete(id);
        continue;
      }
      if (!store.seenInList.has(id) && isRecentlyCreatedDshSession(id)) continue;
      store.seenInList.delete(id);
      store.recentlyCreatedDshIds.delete(id);
      store.nudgedIds.delete(id);
      store.targetBySession.delete(id);
      clearBoundPairsForDsh(id);
      changed = true;
      for (const acpId of acpIds) {
        const view = store.sessions.find((v) => v.session?.id === acpId);
        if (!store.sessionsLoaded || view && view.session?.status !== "closed") {
          void closeAcpSessionSafe(acpId, {
            worktree: Boolean(view?.worktree) || binding?.workspaceMode === "worktree"
          }).catch((error) => store.reportError(error, "清理已删除会话失败"));
        }
      }
      if (binding && !store.deletingBindingIds.has(id)) {
        store.deletingBindingIds.add(id);
        void deleteBinding(id).catch((error) => store.reportError(error, "解除绑定失败")).finally(() => store.deletingBindingIds.delete(id));
      }
    }
    if (changed) {
      syncTakeover();
      store.scheduleNotify();
    }
  }
  __name(pruneDeadBindings, "pruneDeadBindings");
  function keepRowsVisible() {
    const sessions = getSessionsService();
    if (!sessions?.handleSessionStatus) {
      if (!warnedMissingStatus) {
        warnedMissingStatus = true;
        console.warn("[agent-mesh] sessions.handleSessionStatus unavailable; bound rows stay hidden");
      }
      return;
    }
    const snap = sessions.list?.getSnapshot?.();
    const byId = snap?.byId || {};
    const archivedIds = getArchivedDshSessionIds();
    for (const id of store.externalIds()) {
      if (store.nudgedIds.has(id)) continue;
      if (isDshSessionArchived(id, snap, archivedIds)) continue;
      const row = byId[id];
      if (!row) continue;
      store.nudgedIds.add(id);
      try {
        sessions.handleSessionStatus(id, true);
        sessions.handleSessionStatus(id, false);
      } catch (error) {
        console.warn("[agent-mesh] could not mark bound session row:", error);
      }
      const bindingTitle = store.bindings[id]?.title;
      if (bindingTitle && !row.title) void renameDshSession(id, bindingTitle);
    }
  }
  __name(keepRowsVisible, "keepRowsVisible");
  function syncTakeover() {
    const ids = store.externalIds();
    const signature = ids.slice().sort().join("|");
    if (signature === takeoverSignature) return;
    takeoverSignature = signature;
    takeoverDispose?.();
    takeoverDispose = null;
    if (ids.length === 0 || !appCtx?.slots?.register) return;
    takeoverDispose = appCtx.slots.register(
      {
        name: "conversation.composer",
        select: /* @__PURE__ */ __name((owner) => owner && owner.sessionId && store.isExternal(owner.sessionId) ? { sessionId: owner.sessionId } : null, "select")
      },
      MeshConversation
    );
  }
  __name(syncTakeover, "syncTakeover");
  async function renameDshSession(sessionId, title) {
    const sessions = appCtx?.get?.("sessions");
    if (!sessions || !title) return;
    try {
      if (sessions.using) {
        await sessions.using(
          sessionId,
          { source: "agent-mesh" },
          (reference) => reference.binding.session.rename(title)
        );
        return;
      }
      const binding = sessions.binding?.(sessionId);
      await binding?.session?.rename?.(title);
    } catch (error) {
      console.warn("[agent-mesh] rename failed:", error);
    }
  }
  __name(renameDshSession, "renameDshSession");
  function openDshSession(sessionId, options = {}) {
    if (!sessionId) return false;
    try {
      if (options.adapterId) {
        store.targetBySession.set(sessionId, options.adapterId);
        if (options.acpSessionId) {
          store.boundSessionByPair.set(`${sessionId}:${options.adapterId}`, options.acpSessionId);
        }
        syncTakeover();
        store.notify();
      }
      const uiWorkspace = getUiWorkspaceService();
      const layout = getLayoutService();
      let opened = false;
      if (typeof uiWorkspace?.openSession === "function") {
        uiWorkspace.openSession(sessionId);
        opened = true;
      } else {
        const sessions = getSessionsService();
        if (typeof sessions?.openSession === "function") {
          sessions.openSession(sessionId);
          opened = true;
        } else if (typeof sessions?.select === "function") {
          sessions.select(sessionId);
          opened = true;
        }
      }
      if (typeof layout?.selectPanel === "function") {
        layout.selectPanel(null);
      }
      if (!opened) {
        store.setError("无法打开关联对话：未检测到 DSH 工作区导航服务。");
        return false;
      }
      if (typeof requestAnimationFrame === "function" && typeof document !== "undefined") {
        requestAnimationFrame(() => {
          const input = document.querySelector(".am-mesh .am-editor, .am-mesh .am-textarea");
          input?.focus?.();
        });
      }
      return true;
    } catch (error) {
      console.warn("[agent-mesh] open session failed:", error);
      store.reportError(error, "打开关联对话失败");
      return false;
    }
  }
  __name(openDshSession, "openDshSession");
  async function createDshSession(cwd) {
    const sessions = appCtx?.get?.("sessions");
    if (!sessions?.create) return null;
    const workspaces = appCtx?.get?.("workspaces")?.list?.getSnapshot?.();
    const match = Array.isArray(workspaces?.items) ? workspaces.items.find((w) => w.path && cwd && w.path.toLowerCase() === cwd.toLowerCase()) : void 0;
    const created = match?.workspaceId ? await sessions.create({ workspaceId: match.workspaceId }) : await sessions.create(cwd ? { cwd } : {});
    if (typeof created === "string" && created) markDshSessionTouched(created);
    return created;
  }
  __name(createDshSession, "createDshSession");
  var bindingWrites = /* @__PURE__ */ new Map();
  async function writeBinding(dshSessionId, adapterId, extra) {
    const pair = `${dshSessionId}:${adapterId}`;
    const msgs = (store.messagesByPair.get(pair) || []).map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text
    }));
    try {
      await apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
        method: "POST",
        body: JSON.stringify({
          adapterId,
          // Omit an empty transcript: the server merges, and a page that has not restored its
          // history yet must never overwrite the saved messages with nothing.
          ...msgs.length > 0 ? { messages: msgs } : {},
          ...extra
        })
      });
    } catch (error) {
      store.reportError(error, "保存会话绑定失败");
    }
  }
  __name(writeBinding, "writeBinding");
  function persistBinding(dshSessionId, adapterId, extra) {
    if (!dshSessionId || dshSessionId === "__hero__") return Promise.resolve();
    const previous = (bindingWrites.get(dshSessionId) || Promise.resolve()).catch(() => void 0);
    const next = previous.then(() => writeBinding(dshSessionId, adapterId, extra));
    bindingWrites.set(dshSessionId, next);
    return next;
  }
  __name(persistBinding, "persistBinding");
  async function startConversation(options) {
    const { adapterId, baseSessionId, workspaceMode, workspaceId } = options;
    let cwd = options.cwd || "";
    let sessionId = null;
    try {
      if (workspaceId) {
        const items = appCtx?.get?.("workspaces")?.list?.getSnapshot?.()?.items || [];
        const workspace = items.find((w) => w.workspaceId === workspaceId);
        cwd = workspace?.path || cwd;
        sessionId = await appCtx.get("sessions").create({ workspaceId });
      } else {
        cwd = resolveSessionCwd(appCtx, baseSessionId);
        sessionId = await createDshSession(cwd);
      }
    } catch (error) {
      console.warn("[agent-mesh] create session failed:", error);
    }
    if (!sessionId) return null;
    const mode = workspaceMode || store.settings?.defaultWorkspaceMode || "inherit";
    store.workspaceModeByKey.set(sessionId, mode);
    store.targetBySession.set(sessionId, adapterId);
    if (options.draft) store.composerDrafts.set(sessionId, options.draft);
    syncTakeover();
    store.notify();
    openDshSession(sessionId);
    if (mode === "inherit") store.prewarmAgent(adapterId, cwd);
    await persistBinding(sessionId, adapterId, {
      title: displayAdapterName(adapterId),
      cwd,
      workspaceMode: mode
    });
    await renameDshSession(sessionId, displayAdapterName(adapterId));
    if (store.sseState !== "open") await store.refreshState();
    return sessionId;
  }
  __name(startConversation, "startConversation");
  async function sendToExternalAgent(opts) {
    const { sessionKey, adapterId, prompt, cwd, content, attachments } = opts;
    const pair = `${sessionKey}:${adapterId}`;
    const rawBoundSessionId = store.boundSessionByPair.get(pair);
    const rawBoundView = rawBoundSessionId ? store.sessions.find((v) => v.session?.id === rawBoundSessionId) : null;
    const boundSessionId = rawBoundSessionId && rawBoundView?.session?.status === "closed" ? void 0 : rawBoundSessionId;
    const wsMode = store.getWorkspaceMode(sessionKey);
    const adapter = store.adapters.find((a) => a.id === adapterId);
    const modelId = store.selectedModelByPair.get(pair) || adapter?.defaultModelId;
    const reasoningEffort = store.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort;
    const modeId = store.selectedModeByPair.get(pair) || adapter?.defaultModeId;
    const permissionPolicy = store.selectedPermissionByPair.get(pair) || adapter?.permissionPolicy || store.settings?.defaultPermissionPolicy;
    if (store.busyPairs.has(pair)) return false;
    store.busyPairs.add(pair);
    store.appendMessage(pair, {
      role: "user",
      text: prompt,
      ...attachments && attachments.length ? { attachments } : {}
    });
    void persistBinding(sessionKey, adapterId);
    const firstTitle = prompt.replace(/\s+/g, " ").trim().slice(0, 28) || displayAdapterName(adapterId);
    const startedAt = Date.now();
    let replyChars = 0;
    try {
      const data = await apiJson("/agent-mesh/api/ask", {
        method: "POST",
        body: JSON.stringify({
          adapterId,
          prompt,
          ...content && content.length ? { content } : {},
          cwd: cwd || void 0,
          sessionId: boundSessionId || void 0,
          workspaceMode: boundSessionId ? void 0 : wsMode,
          modelId: modelId || void 0,
          reasoningEffort: reasoningEffort || void 0,
          modeId: modeId || void 0,
          permissionPolicy: permissionPolicy || void 0,
          // Lets the stop button reach this turn before its session id comes back.
          requestKey: pair
        })
      });
      if (data.error) throw new Error(data.error);
      if (data.sessionId) {
        store.boundSessionByPair.set(pair, data.sessionId);
      }
      if (data.turn?.usage) {
        store.tokenTotalsByPair.set(pair, data.turn.usage);
      }
      const list = store.messagesByPair.get(pair) || [];
      const hasStreamedReply = list.some((m) => m.role === "assistant" && m.streaming);
      store.messagesByPair.set(
        pair,
        list.map((m) => m.streaming ? { ...m, streaming: false } : m)
      );
      if (!hasStreamedReply && data.turn?.text) {
        store.appendMessage(pair, { role: "assistant", text: data.turn.text });
      }
      replyChars = (data.turn?.text || "").length;
      const existingTitle = store.bindings[sessionKey]?.title;
      const isFirstTurn = (store.messagesByPair.get(pair) || []).filter((m) => m.role === "user").length <= 1;
      const title = isFirstTurn ? firstTitle : existingTitle || firstTitle;
      await persistBinding(sessionKey, adapterId, {
        acpSessionId: data.sessionId,
        title,
        cwd: data.cwd || cwd || "",
        workspaceMode: data.workspaceMode || wsMode,
        modelId,
        reasoningEffort,
        modeId,
        permissionPolicy
      });
      if (isFirstTurn) await renameDshSession(sessionKey, title);
      if (store.sseState !== "open") await store.refreshState();
    } catch (err) {
      store.appendMessage(pair, {
        role: "error",
        text: describeError(err, "发送失败")
      });
      void persistBinding(sessionKey, adapterId);
    } finally {
      store.busyPairs.delete(pair);
      const prev = store.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
      store.bumpStats(pair, {
        turns: prev.turns + 1,
        sentChars: prev.sentChars + prompt.length,
        recvChars: prev.recvChars + replyChars,
        lastMs: Date.now() - startedAt
      });
      void flushQueue(sessionKey, adapterId, cwd);
    }
    return true;
  }
  __name(sendToExternalAgent, "sendToExternalAgent");
  async function flushQueue(sessionKey, adapterId, cwd) {
    const pair = `${sessionKey}:${adapterId}`;
    if (store.busyPairs.has(pair)) return;
    const queue = store.queueByPair.get(pair) || [];
    if (queue.length === 0) return;
    const [next, ...rest] = queue;
    store.queueByPair.set(pair, rest);
    store.notify();
    await sendToExternalAgent({
      sessionKey,
      adapterId,
      prompt: next.text,
      content: next.content,
      attachments: next.attachments,
      cwd
    });
  }
  __name(flushQueue, "flushQueue");
  async function steerQueuedItem(opts) {
    const { sessionKey, adapterId, cwd, itemId } = opts;
    const pair = `${sessionKey}:${adapterId}`;
    const queue = store.queueByPair.get(pair) || [];
    const item = queue.find((entry) => entry.id === itemId);
    if (!item) return;
    store.queueByPair.set(
      pair,
      queue.filter((entry) => entry.id !== itemId)
    );
    store.notify();
    const rawBoundSessionId = store.boundSessionByPair.get(pair);
    const rawBoundView = rawBoundSessionId ? store.sessions.find((v) => v.session?.id === rawBoundSessionId) : null;
    const boundSessionId = rawBoundSessionId && rawBoundView?.session?.status === "closed" ? void 0 : rawBoundSessionId;
    if (boundSessionId) {
      try {
        await cancelSession(boundSessionId);
      } catch (error) {
        store.reportError(error, "中断当前回合失败");
      }
    }
    for (let attempt = 0; attempt < 40 && store.busyPairs.has(pair); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    if (store.busyPairs.has(pair)) {
      store.queueByPair.set(pair, [item, ...store.queueByPair.get(pair) || []]);
      store.notify();
      return;
    }
    await sendToExternalAgent({
      sessionKey,
      adapterId,
      prompt: item.text,
      content: item.content,
      attachments: item.attachments,
      cwd
    });
  }
  __name(steerQueuedItem, "steerQueuedItem");
  function openRightPane(options = {}) {
    store.setRightPaneState(options);
    const right = appCtx?.get?.("sidebarRight");
    const dshSessionId = options.dshSessionId || store.splitSessionId || appCtx?.get?.("sessions")?.list?.getSnapshot?.()?.current || "";
    const params = {
      ...dshSessionId ? { dshSessionId } : {},
      ...options.swarmId ? { swarmId: options.swarmId } : {},
      ...options.mode ? { mode: options.mode } : {}
    };
    try {
      if (typeof right?.openTab === "function") {
        right.openTab(RIGHT_TAB_ID, { params });
        return "";
      }
      if (dshSessionId && typeof right?.openTabIn === "function") {
        right.openTabIn(dshSessionId, RIGHT_TAB_ID, { params });
        return "";
      }
      const betterSidebar = appCtx?.get?.("betterSidebar");
      if (typeof betterSidebar?.openTab === "function") {
        betterSidebar.openTab(
          { type: "agent-mesh", id: "agent-mesh", title: "协同看板" },
          dshSessionId ? { sessionId: dshSessionId } : void 0
        );
        return "";
      }
      return "当前界面没有可用的右侧面板。";
    } catch (error) {
      return describeError(error, "打开右侧面板失败");
    }
  }
  __name(openRightPane, "openRightPane");
  function openBoardPage() {
    const layout = getLayoutService();
    if (typeof layout?.selectPanel !== "function") return false;
    try {
      layout.selectPanel(BOARD_PANEL_KEY);
      return true;
    } catch (error) {
      store.setError(describeError(error, "打开全屏协同页失败"));
      return false;
    }
  }
  __name(openBoardPage, "openBoardPage");

  // packages/dsh-plugin-agent-mesh/ui/src/components/settings.ts
  function WorkspaceRowLeading(props) {
    const [external, adapterId] = useMeshStore(
      (s) => props.sessionId ? [s.isExternal(props.sessionId), s.targetFor(props.sessionId)] : [false, "dsh"]
    );
    if (!props.sessionId || !external || adapterId === "dsh") return null;
    return h(
      "span",
      { className: "am-row-logo", title: displayAdapterName(adapterId) },
      h(AgentLogo, { adapterId, size: 14 })
    );
  }
  __name(WorkspaceRowLeading, "WorkspaceRowLeading");
  function summarizeAdapterDefaults(adapter, settings) {
    const cfg = settings?.adapters?.[adapter.id] || {};
    const caps = extractCaps(adapter, null);
    const parts = [];
    if (cfg.defaultModelId) {
      const hit = caps.models?.options?.find((m) => m.id === cfg.defaultModelId);
      parts.push(hit?.label || cfg.defaultModelId);
    } else {
      parts.push("默认模型");
    }
    if (cfg.defaultReasoningEffort) {
      parts.push(localizeOption(EFFORT_LABELS, cfg.defaultReasoningEffort, cfg.defaultReasoningEffort));
    }
    if (cfg.permissionPolicy) {
      const perm = PERMISSION_POLICY_OPTIONS.find((p) => p.id === cfg.permissionPolicy);
      parts.push(perm?.label || cfg.permissionPolicy);
    }
    if (cfg.workspaceMode === "worktree") parts.push("独立工作树");
    else if (cfg.workspaceMode === "inherit") parts.push("当前目录");
    return parts.join(" · ");
  }
  __name(summarizeAdapterDefaults, "summarizeAdapterDefaults");
  function AgentProfileCard(props) {
    const s = useMeshStore();
    const adapter = props.adapter;
    const [localOverride, setLocalOverride] = React.useState({});
    const [commandDraft, setCommandDraft] = React.useState(null);
    const [advancedOpen, setAdvancedOpen] = React.useState(false);
    const [saveMsg, setSaveMsg] = React.useState("");
    const caps = extractCaps(adapter, null);
    const isProbing = s.probingIds.has(adapter.id);
    const stored = s.settings?.adapters?.[adapter.id] || {};
    const current = { ...stored, ...localOverride };
    const persistPatch = /* @__PURE__ */ __name(async (patchObj) => {
      setLocalOverride((prev) => ({ ...prev, ...patchObj }));
      setSaveMsg("保存中…");
      try {
        const data = await saveSettings({
          adapters: {
            ...s.settings?.adapters || {},
            [adapter.id]: {
              ...s.settings?.adapters?.[adapter.id] || {},
              ...localOverride,
              ...patchObj
            }
          }
        });
        setLocalOverride({});
        setSaveMsg("已自动保存");
        if (data?.settings || data?.adapters) {
          s.applySnapshot({
            ...data.settings ? { settings: data.settings } : {},
            ...data.adapters ? { adapters: data.adapters } : {}
          });
        } else {
          await s.refreshState();
        }
        setTimeout(() => setSaveMsg(""), 1800);
      } catch (error) {
        setSaveMsg(describeError(error, "保存失败"));
      }
    }, "persistPatch");
    const isEnabled = current.enabled !== void 0 ? Boolean(current.enabled) : adapter.enabled !== false;
    const probed = Boolean(adapter.capabilities);
    const status = !adapter.found ? "missing" : !isEnabled ? "disabled" : "ready";
    const effectiveCommand = commandDraft !== null ? commandDraft : current.command || "";
    const capBadges = [];
    if (caps.models) capBadges.push(`${caps.models.options.length} 模型`);
    if (caps.efforts) capBadges.push("支持思考强度");
    if (caps.modes) capBadges.push(`${caps.modes.options.length} 运行模式`);
    return h(
      "div",
      { className: "am-profile" },
      h(
        "div",
        { className: "am-profile-head" },
        h(
          "div",
          { className: "am-profile-id" },
          h(
            "span",
            { className: "am-agent-avatar" },
            h(AgentFace, { adapterId: adapter.id, size: 28 })
          ),
          h(
            "div",
            null,
            h("h3", { className: "am-profile-name" }, displayAdapterName(adapter.id, adapter.title)),
            h(
              "div",
              { className: "am-profile-meta" },
              h(StatusPill, {
                status,
                ...status === "missing" && adapter.tier === "official-acp-adapter" ? { label: "未安装 ACP 适配器" } : {}
              }),
              ...capBadges.map((tag) => h("span", { key: tag, className: "am-tag" }, tag)),
              saveMsg ? h("span", { className: "am-save-badge" }, saveMsg) : null
            )
          )
        ),
        h(
          "div",
          { className: "am-row-actions" },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              disabled: !adapter.found || !isEnabled || isProbing,
              onClick: /* @__PURE__ */ __name(() => void s.probeAdapter(adapter.id), "onClick")
            },
            isProbing ? "探测中…" : "重新探测"
          ),
          props.onClose ? h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: props.onClose },
            "收起"
          ) : null
        )
      ),
      h(
        "div",
        { className: "am-profile-section" },
        h(
          "div",
          { className: "am-defaults" },
          h(
            "label",
            { className: "am-field" },
            "默认模型",
            caps.models ? h(
              "select",
              {
                className: "am-select",
                value: current.defaultModelId || "",
                onChange: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModelId: e.target.value }), "onChange")
              },
              h("option", { value: "" }, "跟随 CLI 默认"),
              ...renderSelectOptions(caps.models.options)
            ) : h("input", {
              className: "am-input",
              value: current.defaultModelId || "",
              disabled: probed && !current.defaultModelId,
              placeholder: probed ? "该 CLI 未提供模型列表" : "探测后可选",
              onChange: /* @__PURE__ */ __name((e) => setLocalOverride((prev) => ({ ...prev, defaultModelId: e.target.value })), "onChange"),
              onBlur: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModelId: e.target.value }), "onBlur")
            })
          ),
          h(
            "label",
            {
              className: "am-field",
              title: "各 CLI 原生声明的运行模式；如需自动放行工具调用请配置下方「权限策略」"
            },
            "运行模式",
            caps.modes ? h(
              "select",
              {
                className: "am-select",
                value: current.defaultModeId || "",
                onChange: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModeId: e.target.value }), "onChange")
              },
              h("option", { value: "" }, "跟随 CLI 默认"),
              ...caps.modes.options.map(
                (m) => h(
                  "option",
                  { key: m.id, value: m.id, title: m.description || void 0 },
                  localizeOption(MODE_LABELS, m.id, m.label)
                )
              )
            ) : h("input", {
              className: "am-input",
              value: current.defaultModeId || "",
              disabled: probed && !current.defaultModeId,
              placeholder: probed ? "该 CLI 未提供模式切换" : "探测后可选",
              onChange: /* @__PURE__ */ __name((e) => setLocalOverride((prev) => ({ ...prev, defaultModeId: e.target.value })), "onChange"),
              onBlur: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModeId: e.target.value }), "onBlur")
            })
          )
        ),
        caps.efforts && caps.efforts.options.length > 0 ? h(
          "div",
          { className: "am-field" },
          "默认思考 / 推理强度",
          h(
            "div",
            { className: "am-effort-pills" },
            h(
              "button",
              {
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(!current.defaultReasoningEffort),
                onClick: /* @__PURE__ */ __name(() => void persistPatch({ defaultReasoningEffort: "" }), "onClick")
              },
              "跟随默认"
            ),
            ...caps.efforts.options.map(
              (o) => h(
                "button",
                {
                  key: o.id,
                  type: "button",
                  className: "am-chip-toggle",
                  "data-on": String(current.defaultReasoningEffort === o.id),
                  onClick: /* @__PURE__ */ __name(() => void persistPatch({ defaultReasoningEffort: o.id }), "onClick")
                },
                localizeOption(EFFORT_LABELS, o.id, o.label)
              )
            )
          )
        ) : null,
        h(
          "div",
          { className: "am-field" },
          "权限策略",
          h(
            "div",
            { className: "am-effort-pills" },
            h(
              "button",
              {
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(!current.permissionPolicy),
                onClick: /* @__PURE__ */ __name(() => void persistPatch({ permissionPolicy: "" }), "onClick")
              },
              "跟随全局"
            ),
            ...PERMISSION_POLICY_OPTIONS.map(
              (p) => h(
                "button",
                {
                  key: p.id,
                  type: "button",
                  className: "am-chip-toggle",
                  "data-on": String(current.permissionPolicy === p.id),
                  onClick: /* @__PURE__ */ __name(() => void persistPatch({ permissionPolicy: p.id }), "onClick")
                },
                p.label
              )
            )
          )
        ),
        h(
          "div",
          { className: "am-field" },
          "工作区模式",
          h(
            "div",
            { className: "am-effort-pills" },
            ...[
              { id: "", label: "跟随全局" },
              { id: "worktree", label: "独立工作树" },
              { id: "inherit", label: "当前目录" }
            ].map(
              (opt) => h(
                "button",
                {
                  key: opt.id || "default",
                  type: "button",
                  className: "am-chip-toggle",
                  "data-on": String((current.workspaceMode || "") === opt.id),
                  onClick: /* @__PURE__ */ __name(() => void persistPatch({ workspaceMode: opt.id }), "onClick")
                },
                opt.label
              )
            )
          )
        )
      ),
      h(
        "div",
        { className: "am-adv-box" },
        h(
          "button",
          {
            type: "button",
            className: "am-adv-toggle",
            "aria-expanded": String(advancedOpen),
            onClick: /* @__PURE__ */ __name(() => setAdvancedOpen((v) => !v), "onClick")
          },
          advancedOpen ? "▾ 高级设置与启动路径" : "▸ 高级设置与启动路径"
        ),
        advancedOpen ? h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "10px" } },
          h(
            "div",
            { className: "am-field" },
            "自动发现的 CLI 启动命令",
            h(
              "div",
              { className: "am-mono" },
              adapter.found ? `${adapter.command} ${(adapter.args || []).join(" ")}`.trim() : adapter.notes || "未在系统 PATH 或标准安装目录检测到该 CLI"
            )
          ),
          h(
            "div",
            { className: "am-field" },
            "可执行文件覆盖路径（留空自动发现）",
            h(
              "div",
              { className: "am-adv-row" },
              h("input", {
                className: "am-input",
                value: effectiveCommand,
                placeholder: "留空自动发现",
                onChange: /* @__PURE__ */ __name((e) => setCommandDraft(e.target.value), "onChange"),
                onKeyDown: /* @__PURE__ */ __name((e) => {
                  if (e.key === "Enter" && !e.nativeEvent?.isComposing) {
                    e.preventDefault();
                    void persistPatch({ command: effectiveCommand.trim() });
                    setCommandDraft(null);
                  }
                }, "onKeyDown")
              }),
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny primary",
                  disabled: commandDraft === null || commandDraft === (current.command || ""),
                  onClick: /* @__PURE__ */ __name(() => {
                    void persistPatch({ command: effectiveCommand.trim() });
                    setCommandDraft(null);
                  }, "onClick")
                },
                "应用路径"
              )
            )
          )
        ) : null
      )
    );
  }
  __name(AgentProfileCard, "AgentProfileCard");
  function AgentRoster() {
    const s = useMeshStore();
    const adapters = s.adapters;
    const [expandedId, setExpandedId] = React.useState(
      () => adapters[0]?.id || null
    );
    const [showMissing, setShowMissing] = React.useState(false);
    const selected = expandedId === "" ? null : adapters.find((a) => a.id === expandedId) || (expandedId === null ? adapters[0] : null);
    if (adapters.length === 0) {
      return h("div", { className: "am-empty-card" }, "尚未发现任何本机 Agent CLI。");
    }
    const installedAdapters = adapters.filter((a) => a.found);
    const missingAdapters = adapters.filter((a) => !a.found);
    const visiblePrimary = installedAdapters.length > 0 ? installedAdapters : adapters;
    const toggleAdapterEnabled = /* @__PURE__ */ __name(async (adapter, nextEnabled) => {
      try {
        const data = await saveSettings({
          adapters: {
            ...s.settings?.adapters || {},
            [adapter.id]: {
              ...s.settings?.adapters?.[adapter.id] || {},
              enabled: nextEnabled
            }
          }
        });
        if (data?.settings || data?.adapters) {
          s.applySnapshot({
            ...data.settings ? { settings: data.settings } : {},
            ...data.adapters ? { adapters: data.adapters } : {}
          });
        } else {
          await s.refreshState();
        }
      } catch (error) {
        s.reportError(error, "切换智能体启用状态失败");
      }
    }, "toggleAdapterEnabled");
    const renderCard = /* @__PURE__ */ __name((a) => {
      const cfg = s.settings?.adapters?.[a.id] || {};
      const isEnabled = cfg.enabled !== void 0 ? Boolean(cfg.enabled) : a.enabled !== false;
      const status = !a.found ? "missing" : !isEnabled ? "disabled" : "ready";
      const isSelected = selected?.id === a.id;
      const caps = extractCaps(a, null);
      const capTags = [];
      if (caps.models) capTags.push(`${caps.models.options.length} 模型`);
      if (caps.efforts) capTags.push("思考强度");
      if (caps.modes) capTags.push(`${caps.modes.options.length} 模式`);
      return h(
        "div",
        {
          key: a.id,
          className: "am-agent-card",
          "data-selected": String(isSelected),
          "data-disabled": String(!a.found || !isEnabled),
          onClick: /* @__PURE__ */ __name(() => setExpandedId((prev) => prev === a.id ? "" : a.id), "onClick")
        },
        h(
          "div",
          { className: "am-agent-card-top" },
          h(
            "div",
            { className: "am-agent-card-id" },
            h(
              "span",
              { className: "am-agent-avatar" },
              h(AgentFace, { adapterId: a.id, size: 28 })
            ),
            h(
              "div",
              { className: "am-row-text" },
              h("div", { className: "am-agent-card-title" }, displayAdapterName(a.id, a.title)),
              h(
                "div",
                { className: "am-agent-card-sub" },
                h(StatusPill, {
                  status,
                  ...status === "missing" && a.tier === "official-acp-adapter" ? { label: "未安装 ACP 适配器" } : {}
                })
              )
            )
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-switch-toggle",
              "data-on": String(isEnabled),
              title: isEnabled ? "已启用（点击停用）" : "已停用（点击启用）",
              onClick: /* @__PURE__ */ __name((e) => {
                e.stopPropagation();
                void toggleAdapterEnabled(a, !isEnabled);
              }, "onClick")
            },
            h("span", { className: "am-switch-knob" })
          )
        ),
        h(
          "div",
          { className: "am-agent-summary", title: summarizeAdapterDefaults(a, s.settings) },
          a.found ? summarizeAdapterDefaults(a, s.settings) : a.notes || "尚未在本机检测到该 CLI"
        ),
        capTags.length > 0 ? h(
          "div",
          { className: "am-agent-caps" },
          ...capTags.map((tag) => h("span", { key: tag, className: "am-tag" }, tag))
        ) : null,
        h(
          "div",
          { className: "am-agent-card-foot" },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-on": String(isSelected),
              onClick: /* @__PURE__ */ __name((e) => {
                e.stopPropagation();
                setExpandedId((prev) => prev === a.id ? "" : a.id);
              }, "onClick")
            },
            isSelected ? "收起配置" : "配置"
          )
        )
      );
    }, "renderCard");
    return h(
      "div",
      { className: "am-roster" },
      h(
        "div",
        { className: "am-agent-toolbar" },
        h(
          "span",
          { className: "am-notice" },
          `本机已就绪 ${installedAdapters.length} 个智能体 · 点击卡片调整默认模型与权限（自动保存）`
        )
      ),
      h("div", { className: "am-agent-grid" }, ...visiblePrimary.map(renderCard)),
      selected ? h(AgentProfileCard, {
        key: selected.id,
        adapter: selected,
        onClose: /* @__PURE__ */ __name(() => setExpandedId(""), "onClose")
      }) : null,
      installedAdapters.length > 0 && missingAdapters.length > 0 ? h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "10px" } },
        h(
          "button",
          {
            type: "button",
            className: "am-agent-more-btn",
            "aria-expanded": String(showMissing),
            onClick: /* @__PURE__ */ __name(() => setShowMissing((v) => !v), "onClick")
          },
          showMissing ? `▾ 收起未安装的扩展 CLI（${missingAdapters.length}）` : `▸ 更多可扩展 CLI（${missingAdapters.length} 个未安装）`
        ),
        showMissing ? h("div", { className: "am-agent-grid" }, ...missingAdapters.map(renderCard)) : null
      ) : null
    );
  }
  __name(AgentRoster, "AgentRoster");
  function ActiveSessionsSection() {
    const s = useMeshStore();
    const [diffText, setDiffText] = React.useState("");
    const activeSessions = s.sessions.filter((v) => v.session?.status !== "closed");
    const listSnap = getSessionsService()?.list?.getSnapshot?.();
    const archivedIds = getArchivedDshSessionIds();
    if (activeSessions.length === 0) {
      return h("div", { className: "am-empty-card" }, "当前没有运行中的外部 Agent 会话。");
    }
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "14px" } },
      h(
        "div",
        { className: "am-list" },
        ...activeSessions.map((v) => {
          const linkedDshId = s.findDshSessionByAcpSession(v.session.id);
          const canOpen = Boolean(
            linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds)
          );
          return h(
            "div",
            { key: v.session.id, className: "am-row" },
            h(
              "div",
              { className: "am-row-main" },
              h(AgentLogo, { adapterId: v.session.adapterId, size: 18 }),
              h(
                "div",
                { className: "am-row-text" },
                h(
                  "div",
                  { className: "am-row-title" },
                  displayAdapterName(v.session.adapterId),
                  h(StatusPill, { status: v.session.status })
                ),
                h(
                  "div",
                  { className: "am-row-hint" },
                  v.worktree ? `工作树 ${v.worktree.branch}` : v.session.cwd
                )
              )
            ),
            h(
              "div",
              { className: "am-row-actions" },
              canOpen ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny",
                  onClick: /* @__PURE__ */ __name(() => openDshSession(linkedDshId, {
                    adapterId: v.session.adapterId,
                    acpSessionId: v.session.id
                  }), "onClick")
                },
                "打开"
              ) : null,
              h(WorktreeActions, {
                sessionId: v.session.id,
                worktree: Boolean(v.worktree),
                onDiff: setDiffText,
                onMerge: /* @__PURE__ */ __name((result, dryRun) => {
                  setDiffText(describeMerge(result, dryRun));
                  void s.refreshState();
                }, "onMerge"),
                onClosed: /* @__PURE__ */ __name(() => {
                  s.clearBoundSession(v.session.id);
                  s.patchSession(v.session.id, { status: "closed" });
                  if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === v.session.id) {
                    void clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
                  }
                  void s.refreshState();
                }, "onClosed")
              })
            )
          );
        })
      ),
      diffText ? h("pre", { className: "am-diff-box" }, diffText) : null
    );
  }
  __name(ActiveSessionsSection, "ActiveSessionsSection");
  var SKILL_STATE_GLYPHS = {
    linked: "✓",
    native: "○",
    redundant: "⇄",
    conflict: "✗",
    dangling: "－",
    missing: "＋"
  };
  function skillStateGlyph(state) {
    if (!state) return "·";
    return SKILL_STATE_GLYPHS[state] ?? "·";
  }
  __name(skillStateGlyph, "skillStateGlyph");
  function SkillSyncSection() {
    const s = useMeshStore();
    const [scope, setScope] = React.useState("global");
    const [projectDir, setProjectDir] = React.useState("");
    const [prune, setPrune] = React.useState(false);
    const [statusMsg, setStatusMsg] = React.useState("");
    const scan = /* @__PURE__ */ __name(() => void s.refreshSkills(scope, projectDir.trim()), "scan");
    React.useEffect(() => {
      if (!s.skillsReport) void s.refreshSkills("global");
    }, []);
    const runSync = /* @__PURE__ */ __name(async (dryRun) => {
      setStatusMsg(dryRun ? "预演中…" : "同步中…");
      try {
        const data = await runSkillSync({
          scope,
          projectDir: projectDir.trim() || void 0,
          dryRun,
          prune
        });
        s.skillsReport = data.inspectionAfter;
        const count = (data.actions || []).filter(
          (a) => a.action === "linked" || a.action === "would_link"
        ).length;
        setStatusMsg(dryRun ? `预演完成：待同步 ${count} 项` : `同步完成：新建 ${count} 项链接`);
        s.notify();
      } catch (error) {
        setStatusMsg(describeError(error, "同步失败"));
      }
    }, "runSync");
    const report = s.skillsReport;
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "14px" } },
      h(
        "div",
        { className: "am-head-row" },
        h(
          "div",
          null,
          h("div", { className: "am-row-title" }, "Skill 可见性"),
          h(
            "div",
            { className: "am-row-hint" },
            report ? `源目录：${report.sourceDir} · ${report.skills.length} 个 Skill · 每家只走「原生读取」或「软链」其中一条，避免重复注入` : "每家 CLI 要么自己读 ~/.agents/skills，要么靠软链；扫描后逐家标注"
          )
        ),
        h(
          "div",
          { className: "am-row-actions" },
          h(
            "select",
            {
              className: "am-select",
              value: scope,
              title: "同步范围",
              onChange: /* @__PURE__ */ __name((event) => setScope(event.target.value), "onChange")
            },
            h("option", { value: "global" }, "全局"),
            h("option", { value: "project" }, "项目")
          ),
          scope === "project" ? h("input", {
            className: "am-input",
            style: { width: "180px" },
            value: projectDir,
            placeholder: "项目目录",
            onChange: /* @__PURE__ */ __name((event) => setProjectDir(event.target.value), "onChange")
          }) : null,
          h(
            "label",
            { className: "am-check" },
            h("input", {
              type: "checkbox",
              checked: prune,
              onChange: /* @__PURE__ */ __name((event) => setPrune(event.target.checked), "onChange")
            }),
            "清理悬空链接"
          ),
          h("button", { type: "button", className: "am-btn", onClick: scan }, "扫描"),
          h("button", { type: "button", className: "am-btn", onClick: /* @__PURE__ */ __name(() => void runSync(true), "onClick") }, "预演"),
          h(
            "button",
            { type: "button", className: "am-btn primary", onClick: /* @__PURE__ */ __name(() => void runSync(false), "onClick") },
            "同步软链"
          )
        )
      ),
      statusMsg ? h("div", { className: "am-notice" }, statusMsg) : null,
      report && (report.issues || []).length > 0 ? h(
        "div",
        { className: "am-notice", style: { display: "flex", flexDirection: "column", gap: "4px" } },
        h("strong", null, "frontmatter 兼容性诊断（会让某些 CLI 直接看不见）"),
        ...(report.issues || []).map(
          (issue, index) => h("div", { key: `${issue.name}-${index}` }, `! ${issue.name}：${issue.detail || issue.code || ""}`)
        )
      ) : null,
      report ? h(
        "div",
        { className: "am-list" },
        ...(report.targets || []).map(
          (t) => h(
            "div",
            { key: t.target.id, className: "am-row" },
            h(
              "div",
              { className: "am-row-text" },
              h("div", { className: "am-row-title" }, t.target.label),
              h("div", { className: "am-row-hint" }, t.target.targetDir),
              (t.entries || []).length > 0 ? h(
                "div",
                {
                  className: "am-row-hint",
                  style: { display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "4px" }
                },
                ...(t.entries || []).map(
                  (entry) => h(
                    "span",
                    {
                      key: `${t.target.id}-${entry.name}`,
                      title: entry.reason || entry.state || "",
                      style: { whiteSpace: "nowrap" }
                    },
                    `${skillStateGlyph(entry.state)} ${entry.name}`
                  )
                )
              ) : null
            ),
            h(
              "span",
              { className: "am-notice", style: { whiteSpace: "nowrap", flex: "none" } },
              t.target.native ? `原生可见 ${Number(t.counts.native ?? 0)} · 重复 ${Number(t.counts.redundant ?? 0)} · 冲突 ${t.counts.conflict}` : `已链 ${t.counts.linked} · 缺失 ${t.counts.missing} · 冲突 ${t.counts.conflict}`
            )
          )
        )
      ) : null
    );
  }
  __name(SkillSyncSection, "SkillSyncSection");
  function GlobalDefaultsSection() {
    const s = useMeshStore();
    const [draft, setDraft] = React.useState(null);
    const [saveMsg, setSaveMsg] = React.useState("");
    React.useEffect(() => {
      if (s.settings && !draft) setDraft(structuredClone(s.settings));
    }, [s.settings]);
    const settings = draft || s.settings;
    if (!settings) return null;
    const save = /* @__PURE__ */ __name(async () => {
      setSaveMsg("保存中…");
      try {
        const data = await saveSettings(settings);
        setDraft(structuredClone(data.settings));
        setSaveMsg("已保存");
        if (data?.settings || data?.adapters) {
          s.applySnapshot({
            ...data.settings ? { settings: data.settings } : {},
            ...data.adapters ? { adapters: data.adapters } : {}
          });
        } else {
          await s.refreshState();
        }
        setTimeout(() => setSaveMsg(""), 2e3);
      } catch (error) {
        setSaveMsg(describeError(error, "保存失败"));
      }
    }, "save");
    return h(
      "div",
      null,
      h("p", { className: "am-group-title" }, "全局默认"),
      h(
        "div",
        { className: "am-list" },
        h(
          "div",
          { className: "am-row" },
          h(
            "div",
            { className: "am-row-text" },
            h("div", { className: "am-row-title" }, "工具执行审批策略"),
            h("div", { className: "am-row-hint" }, "外部 Agent 请求改文件或执行命令时的默认权限处理方式")
          ),
          h(
            "select",
            {
              className: "am-select",
              value: settings.defaultPermissionPolicy,
              onChange: /* @__PURE__ */ __name((e) => setDraft({
                ...settings,
                defaultPermissionPolicy: e.target.value
              }), "onChange")
            },
            ...PERMISSION_POLICY_OPTIONS.map(
              (p) => h("option", { key: p.id, value: p.id }, p.label)
            )
          )
        ),
        h(
          "div",
          { className: "am-row" },
          h(
            "div",
            { className: "am-row-text" },
            h("div", { className: "am-row-title" }, "默认工作区模式"),
            h("div", { className: "am-row-hint" }, "单任务可直接在当前目录执行，并行开发推荐独立工作树")
          ),
          h(
            "select",
            {
              className: "am-select",
              value: settings.defaultWorkspaceMode,
              onChange: /* @__PURE__ */ __name((e) => setDraft({ ...settings, defaultWorkspaceMode: e.target.value }), "onChange")
            },
            h("option", { value: "worktree" }, "独立工作树"),
            h("option", { value: "inherit" }, "当前目录")
          )
        ),
        h(
          "div",
          { className: "am-row" },
          h(
            "div",
            { className: "am-row-text" },
            h("div", { className: "am-row-title" }, "默认工作目录"),
            h("div", { className: "am-row-hint" }, "留空则自动跟随当前会话所在项目目录")
          ),
          h("input", {
            className: "am-input",
            placeholder: "自动跟随当前项目",
            value: settings.defaultCwd,
            onChange: /* @__PURE__ */ __name((e) => setDraft({ ...settings, defaultCwd: e.target.value }), "onChange")
          })
        )
      ),
      h(
        "div",
        { className: "am-footer-bar", style: { marginTop: "10px" } },
        saveMsg ? h("span", { className: "am-notice" }, saveMsg) : null,
        h("button", { type: "button", className: "am-btn primary", onClick: /* @__PURE__ */ __name(() => void save(), "onClick") }, "保存更改")
      )
    );
  }
  __name(GlobalDefaultsSection, "GlobalDefaultsSection");

  // packages/dsh-plugin-agent-mesh/ui/src/i18n.ts
  var NS = "agentMesh";
  var zh = {
    nav: "Agent Mesh",
    panel: "Agent 协同",
    newSession: "新建会话"
  };
  var en = {
    nav: "Agent Mesh",
    panel: "Agent Mesh",
    newSession: "New Session"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/pages.ts
  function AgentMeshSettingsPage() {
    useMeshStore();
    const [tab, setTab] = React.useState("config");
    return h(
      "div",
      { className: "am-page am-root" },
      h(
        "div",
        null,
        h("h2", { className: "am-h1" }, "Agent Mesh"),
        h("p", { className: "am-sub" }, "管理本机已安装的官方 Agent CLI、默认配置与 Skill 同步。")
      ),
      h(ErrorRow),
      h(
        "div",
        { className: "am-tabs" },
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "config"), onClick: /* @__PURE__ */ __name(() => setTab("config"), "onClick") },
          "智能体"
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "defaults"), onClick: /* @__PURE__ */ __name(() => setTab("defaults"), "onClick") },
          "全局默认"
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "skills"), onClick: /* @__PURE__ */ __name(() => setTab("skills"), "onClick") },
          "Skill 软链同步"
        )
      ),
      tab === "config" ? h(AgentRoster, {}) : null,
      tab === "defaults" ? h(GlobalDefaultsSection) : null,
      tab === "skills" ? h(SkillSyncSection) : null
    );
  }
  __name(AgentMeshSettingsPage, "AgentMeshSettingsPage");
  function AgentMeshBoardPage() {
    const s = useMeshStore();
    const [tab, setTab] = React.useState("agents");
    const activeSessions = s.sessions.filter((v) => v.session?.status !== "closed");
    return h(
      "div",
      { className: "am-board am-root" },
      h(
        "div",
        { className: "am-head-row" },
        h(
          "div",
          null,
          h("h2", { className: "am-h1" }, "Agent 协同"),
          h("p", { className: "am-sub" }, "连接档案、默认模型与运行中的会话。")
        )
      ),
      h(ErrorRow),
      s.pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: s.pendingApprovals }) : null,
      h(
        "div",
        { className: "am-tabs" },
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "agents"), onClick: /* @__PURE__ */ __name(() => setTab("agents"), "onClick") },
          "智能体"
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "sessions"), onClick: /* @__PURE__ */ __name(() => setTab("sessions"), "onClick") },
          `活跃会话 (${activeSessions.length})`
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "swarm"), onClick: /* @__PURE__ */ __name(() => setTab("swarm"), "onClick") },
          `协同${s.swarms.length > 0 ? ` (${s.swarms.length})` : ""}`
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "defaults"), onClick: /* @__PURE__ */ __name(() => setTab("defaults"), "onClick") },
          "全局默认"
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "skills"), onClick: /* @__PURE__ */ __name(() => setTab("skills"), "onClick") },
          "Skill 软链同步"
        )
      ),
      tab === "agents" ? h(AgentRoster, {}) : null,
      tab === "sessions" ? h(ActiveSessionsSection) : null,
      tab === "swarm" ? h(SwarmSection) : null,
      tab === "defaults" ? h(GlobalDefaultsSection) : null,
      tab === "skills" ? h(SkillSyncSection) : null
    );
  }
  __name(AgentMeshBoardPage, "AgentMeshBoardPage");

  // packages/dsh-plugin-agent-mesh/ui/src/app.ts
  function applyAgentMesh(ctx) {
    setAppCtx(ctx);
    const t = ctx.locale.bind(NS);
    ctx.effect(
      () => ctx.locale.register(NS, { zh, en }),
      "agent-mesh: locale dictionaries"
    );
    ctx.effect(() => {
      if (typeof document === "undefined") return void 0;
      const style = document.createElement("style");
      style.textContent = cssTemplate();
      document.head.appendChild(style);
      return () => style.remove();
    }, "agent-mesh: native styles");
    ctx.effect(() => {
      syncTakeover();
      return () => resetTakeover();
    }, "agent-mesh: composer takeover");
    const watchedLists = /* @__PURE__ */ new Set();
    const bindHostList = /* @__PURE__ */ __name((listStore) => {
      if (!listStore?.subscribe || watchedLists.has(listStore)) return void 0;
      watchedLists.add(listStore);
      const onHostChange = /* @__PURE__ */ __name(() => {
        keepRowsVisible();
        pruneDeadBindings();
        store.scheduleNotify();
      }, "onHostChange");
      const unsub = listStore.subscribe(onHostChange);
      onHostChange();
      return () => {
        watchedLists.delete(listStore);
        if (typeof unsub === "function") unsub();
      };
    }, "bindHostList");
    ctx.effect(
      () => bindHostList(ctx.get?.("sessions")?.list),
      "agent-mesh: direct sessions list watcher"
    );
    ctx.effect(
      () => bindHostList(ctx.get?.("workspaces")?.list),
      "agent-mesh: direct workspaces list watcher"
    );
    try {
      ctx.inject?.(["sessions"], (scope) => {
        const sessionsSvc = scope.get?.("sessions") || scope.sessions;
        scope.effect?.(() => {
          setInjectedSessionsSvc(sessionsSvc || null);
          const unbind = bindHostList(sessionsSvc?.list);
          return () => {
            if (injectedSessionsSvc === sessionsSvc) setInjectedSessionsSvc(null);
            unbind?.();
          };
        }, "agent-mesh: sessions list watcher");
      });
      ctx.inject?.(["workspaces"], (scope) => {
        const wsSvc = scope.get?.("workspaces") || scope.workspaces;
        scope.effect?.(() => {
          setInjectedWorkspacesSvc(wsSvc || null);
          const unbind = bindHostList(wsSvc?.list);
          return () => {
            if (injectedWorkspacesSvc === wsSvc) setInjectedWorkspacesSvc(null);
            unbind?.();
          };
        }, "agent-mesh: workspaces list watcher");
      });
      ctx.inject?.(["uiWorkspace"], (scope) => {
        const uiWsSvc = scope.get?.("uiWorkspace") || scope.uiWorkspace;
        scope.effect?.(() => {
          setInjectedUiWorkspaceSvc(uiWsSvc || null);
          return () => {
            if (injectedUiWorkspaceSvc === uiWsSvc) setInjectedUiWorkspaceSvc(null);
          };
        }, "agent-mesh: uiWorkspace binding");
      });
      ctx.inject?.(["layout"], (scope) => {
        const layoutSvc = scope.get?.("layout") || scope.layout;
        scope.effect?.(() => {
          setInjectedLayoutSvc(layoutSvc || null);
          return () => {
            if (injectedLayoutSvc === layoutSvc) setInjectedLayoutSvc(null);
          };
        }, "agent-mesh: layout binding");
      });
    } catch (error) {
      console.warn("[agent-mesh] host session watcher failed:", error);
    }
    try {
      ctx.slots.inject(
        "sidebar.panellist",
        () => ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: "agent-mesh",
            order: 18,
            label: /* @__PURE__ */ __name(() => t("panel"), "label"),
            locale: NS
          },
          AgentMeshNavIcon
        )
      );
      ctx.slots.inject(
        "main",
        () => ctx.slots.register(
          {
            name: "main",
            key: "agent-mesh",
            locale: NS,
            inject: /* @__PURE__ */ __name(() => ({ ctx }), "inject")
          },
          AgentMeshBoardPage
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          {
            name: "settings.section",
            id: "agent-mesh",
            order: 18,
            label: /* @__PURE__ */ __name(() => t("nav"), "label"),
            locale: NS
          },
          AgentMeshSettingsPage
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.slots.inject(
        "sidebar.session.row.leading",
        () => ctx.slots.register(
          {
            name: "sidebar.session.row.leading",
            id: "agent-mesh-logo",
            order: 1,
            inject: /* @__PURE__ */ __name((sessionId) => ({ sessionId }), "inject")
          },
          WorkspaceRowLeading
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.slots.inject(
        "conversation.input.left",
        () => ctx.slots.register(
          {
            name: "conversation.input.left",
            id: "agent-mesh-switch",
            order: 5,
            inject: /* @__PURE__ */ __name((sessionId) => ({ sessionId }), "inject")
          },
          ComposerAgentSwitch
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.inject?.(["sidebarRightTabs"], (scope) => {
        const tabs = scope.get?.("sidebarRightTabs");
        const registerTab = tabs?.register;
        if (!registerTab) return;
        scope.effect?.(
          () => registerTab({
            id: RIGHT_TAB_ID,
            kind: RIGHT_TAB_ID,
            patterns: ["agent-mesh://**"],
            priority: "plugin",
            canOpen: /* @__PURE__ */ __name(() => true, "canOpen"),
            title: /* @__PURE__ */ __name(() => "协同看板", "title")
          }),
          "agent-mesh: right sidebar tab type"
        );
      });
      ctx.slots.inject(
        "sidebar.right.pane.tab.title",
        () => ctx.slots.register(
          {
            name: "sidebar.right.pane.tab.title",
            key: RIGHT_TAB_ID,
            locale: NS,
            inject: /* @__PURE__ */ __name((sessionId) => ({ sessionId }), "inject")
          },
          RightPaneTabTitle
        )
      );
      ctx.slots.inject(
        "sidebar.right.pane.tab",
        () => ctx.slots.register(
          {
            name: "sidebar.right.pane.tab",
            key: RIGHT_TAB_ID,
            locale: NS,
            inject: /* @__PURE__ */ __name((sessionId) => ({ ctx, sessionId }), "inject")
          },
          RightPaneConversation
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.inject?.(["betterSidebar"], (scope) => {
        const sidebar = scope.get?.("betterSidebar");
        const registerTab = sidebar?.registerTab;
        if (!registerTab) return;
        scope.effect?.(
          () => registerTab({
            id: "agent-mesh",
            title: /* @__PURE__ */ __name(() => "协同看板", "title"),
            description: /* @__PURE__ */ __name(() => "查看 Swarm 协作图、留言板与成员实时过程", "description"),
            icon: /* @__PURE__ */ __name((size) => h(AgentMeshNavIcon, { size }), "icon"),
            order: 35,
            single: true,
            component: /* @__PURE__ */ __name((tabProps) => h(RightPaneConversation, {
              ctx,
              sessionId: tabProps?.scope?.sessionId || tabProps?.sessionId
            }), "component")
          }),
          "agent-mesh: betterSidebar tab"
        );
      });
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
  }
  __name(applyAgentMesh, "applyAgentMesh");

  // packages/dsh-plugin-agent-mesh/ui/src/module.ts
  function buildTestables() {
    return {
      store,
      commandInsertText,
      skillInvokeText,
      matchCommandItems,
      skillComposerCommands,
      sortCommandItems,
      apiJson,
      describeError,
      StatusPill,
      WorktreeActions,
      TranscriptView,
      ExecutionLog,
      groupTranscriptItems,
      groupTranscriptTurns,
      turnTimers,
      streamReveal,
      parseMarkdownProgress,
      loadSessionDiff,
      mergeSession,
      closeAcpSession,
      describeMerge,
      decideApproval,
      runSkillSync,
      saveSettings,
      STATUS_TONES,
      STATUS_LABELS,
      SwarmSection,
      SwarmWorkbench,
      AttentionInbox,
      buildSpawnPayload,
      SwarmStartForm,
      SwarmMemberCard,
      SwarmProposalCard,
      SwarmTopology: getSwarmTopology(),
      memberSignals,
      directedEdges,
      AgentSwitch,
      ComposerAgentSwitch,
      WorktreeToggle,
      ModelConfigSwitch,
      PermissionSwitch,
      AgentProfileCard,
      AgentRoster,
      MeshConversation,
      MeshComposer,
      RightPaneSwarm,
      SwarmMemberFocusView,
      SystemWrapperCard,
      SYSTEM_WRAPPER_LABELS,
      splitSystemWrappers,
      summarizeSystemWrapper,
      SwarmGraphTab,
      SwarmMembersTab,
      SwarmRecoveredList,
      SwarmWorktreeHealthRows,
      SwarmColdResumeNotice,
      SkillBoardTab,
      RightPaneConversation,
      SwarmComposerBar,
      AgentSlotPopover,
      matchMentionTrigger,
      resolveSwarmSlots,
      parseMentionedMembers,
      sortMembersTree,
      planFocusedSend,
      extractCaps,
      MODE_LABELS,
      PERMISSION_POLICY_OPTIONS,
      setSessionPermissionPolicy,
      pruneDeadBindings,
      isDshSessionArchived,
      isDshSessionOpenable,
      ActiveSessionsSection
    };
  }
  __name(buildTestables, "buildTestables");
  function createModule() {
    return {
      inject: ["slots", "locale"],
      apply: applyAgentMesh,
      __testables: buildTestables()
    };
  }
  __name(createModule, "createModule");

  // packages/dsh-plugin-agent-mesh/ui/src/index.ts
  var loader = window.__ModuleLoader__;
  if (!loader) {
    throw new Error("[agent-mesh] window.__ModuleLoader__ is missing; the panel must be loaded by DSH");
  }
  loader.load({
    id: "@agent-mesh/dsh-plugin-agent-mesh",
    factory: /* @__PURE__ */ __name((require2) => {
      setReact(require2("react"));
      return createModule();
    }, "factory")
  });
})();
