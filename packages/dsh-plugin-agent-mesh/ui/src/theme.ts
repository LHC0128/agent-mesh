/**
 * status tones/labels, control labels, layout constants and the stylesheet template.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmPermissionPolicyOption } from './ui-types.js';
import { hostLayoutCss } from './host-layout.js';
import { tr } from './i18n/index.js';

export const STATUS_TONES: Record<string, string> = {
  idle: 'ok',
  running: 'warn',
  error: 'err',
  closed: 'muted',
  active: 'ok',
  needs_attention: 'warn',
  stopped: 'muted',
  ready: 'ok',
  disabled: 'warn',
  missing: 'warn',
  paused: 'warn',
  spawning: 'warn',
  queued: 'warn',
  working: 'warn',
  waiting: 'muted',
  proposed: 'muted',
  failed: 'err',
  killed: 'muted',
};

export const STATUS_LABELS: Record<string, string> = {
  get idle() { return tr('common.statusIdle'); },
  get running() { return tr('common.statusRunning'); },
  get error() { return tr('common.statusError'); },
  get closed() { return tr('common.statusClosed'); },
  get active() { return tr('common.statusActive'); },
  get needs_attention() { return tr('common.statusNeedsAttention'); },
  get stopped() { return tr('common.statusStopped'); },
  get ready() { return tr('common.statusReady'); },
  get disabled() { return tr('common.statusDisabled'); },
  get missing() { return tr('common.statusMissing'); },
  get paused() { return tr('common.statusPaused'); },
  get spawning() { return tr('common.statusSpawning'); },
  get queued() { return tr('common.statusQueued'); },
  get working() { return tr('common.statusWorking'); },
  get waiting() { return tr('common.statusWaiting'); },
  get proposed() { return tr('common.statusProposed'); },
  get failed() { return tr('common.statusFailed'); },
  get killed() { return tr('common.statusKilled'); },
};


export function sseDownText(): string {
  return tr('common.sseDownLong');
}


export const RIGHT_TAB_ID = 'agent-mesh-chat';

/** Key of the plugin's full-canvas page registered into the host 'main' slot. */
export const BOARD_PANEL_KEY = 'agent-mesh';


export const MODE_LABELS: Record<string, string> = {
  get default() { return tr('common.modeDefault'); },
  get auto() { return tr('common.modeAuto'); },
  get plan() { return tr('common.modePlan'); },
  get 'accept-edits'() { return tr('common.modeAcceptEdits'); },
  get acceptedits() { return tr('common.modeAcceptEdits'); },
  get dontask() { return tr('common.modeDontAsk'); },
  get yolo() { return tr('common.modeFullAccess'); },
  get bypass() { return tr('common.modeFullAccess'); },
  get 'bypass-permissions'() { return tr('common.modeFullAccess'); },
  get bypasspermissions() { return tr('common.modeFullAccess'); },
  get 'full-access'() { return tr('common.modeFullAccess'); },
  get full_access() { return tr('common.modeFullAccess'); },
  get 'read-only'() { return tr('common.modeReadOnly'); },
  get readonly() { return tr('common.modeReadOnly'); },
  get architect() { return tr('common.modeArchitect'); },
  get ask() { return tr('common.modeAsk'); },
};

export const PERMISSION_POLICY_OPTIONS: AmPermissionPolicyOption[] = [
  {
    id: 'auto_allow',
    // Not the agent mode name ("完全访问权限"): this answers the agent's requests, it does not stop them.
    get label() { return tr('common.policyAutoAllow'); },
    get shortLabel() { return tr('common.policyAutoAllowShort'); },
  },
  {
    id: 'ask_user',
    get label() { return tr('common.policyAskUser'); },
    get shortLabel() { return tr('common.modeAsk'); },
  },
  {
    id: 'read_only',
    get label() { return tr('common.policyReadOnly'); },
    get shortLabel() { return tr('common.policyReadOnlyShort'); },
  },
];

export const EFFORT_LABELS: Record<string, string> = {
  get off() { return tr('common.effortOff'); },
  get none() { return tr('common.effortOff'); },
  get minimal() { return tr('common.effortMinimal'); },
  get low() { return tr('common.effortLow'); },
  get medium() { return tr('common.effortMedium'); },
  get high() { return tr('common.effortHigh'); },
  get max() { return tr('common.effortMax'); },
  get xhigh() { return tr('common.effortXhigh'); },
  get default() { return tr('common.effortDefault'); },
  get ultra() { return tr('common.effortUltra'); },
};

/** The panel stylesheet. Function-scoped so the emitted bundle keeps the literal const-CSS
 *  template marker that tests/client-invariants.test.mjs extracts; the string is unchanged. */
export function cssTemplate(): string {
  const CSS = `
:root,.am-root{--am-radius-xs:6px;--am-radius-sm:8px;--am-radius-md:12px;--am-radius-lg:16px;--am-radius-pill:999px;--am-space-1:4px;--am-space-2:6px;--am-space-3:8px;--am-space-4:10px;--am-space-5:12px;--am-space-6:16px;--am-space-7:20px}
body,.am-root{--am-font-base:var(--dsh-content-font-size,14px);--am-font-delta:calc(var(--am-font-base) - 14px);--am-code-base:var(--dsh-code-font-size,11px);--am-code-delta:calc(var(--am-code-base) - 11px);--am-font-code:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);--am-text-2xs:clamp(9px,calc(10px + var(--am-font-delta) * 0.5),14px);--am-text-xs:clamp(10px,calc(11px + var(--am-font-delta) * 0.75),17px);--am-text-sm:clamp(10px,calc(12px + var(--am-font-delta)),20px);--am-text-md:var(--dsh-content-font-size-secondary,clamp(10px,calc(13px + var(--am-font-delta)),20px));--am-text-lg:var(--am-font-base);--am-text-xl:calc(16px + var(--am-font-delta));--am-text-code:calc(12px + var(--am-code-delta));--am-text-code-block:var(--am-code-base)}
.am-root{font-family:var(--dsw-font-family,var(--dsw-font-family-sans,inherit));color:var(--dsw-alias-label-primary,#111827)}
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
.am-inline-tools{display:inline-flex;align-items:center;gap:2px;font-family:var(--dsw-font-family,var(--dsw-font-family-sans,inherit))}
.am-inline-tools[data-compact="true"] :is(.am-switch-label,.am-ws-label,.am-switch-caret){display:none}
.am-inline-tools[data-compact="true"] :is(.am-switch,.am-tool-btn){width:28px;padding:0;justify-content:center}
.am-logo-fallback{display:inline-flex;align-items:center;justify-content:center;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-weight:600;flex:none}

/* takeover: one transcript + one composer, replacing the resident composer */
 .am-mesh{box-sizing:border-box;position:relative;display:flex;flex-direction:column;gap:var(--am-space-4);min-width:0;width:min(var(--dsh-composer-card-max-width,calc(var(--dsh-chat-content-width,720px) + 32px)),calc(100% - 16px));margin:0 auto;height:calc(var(--dsh-conversation-viewport-height,70vh) - 20px);min-height:320px;container:am-chat / inline-size}
 .am-mesh:not(.am-mesh-pane) > :is(.am-plan,.am-scroll-wrap,.am-mesh-body){box-sizing:border-box;width:100%;min-width:0;max-width:var(--dsh-chat-content-width,100%);align-self:center}
 .am-width-handle{position:absolute;top:0;bottom:0;z-index:1;cursor:col-resize;touch-action:none}
 .am-width-handle[data-side="left"]{right:calc(50% + var(--dsh-chat-content-width,720px) / 2 + 24px);width:min(10px,calc((var(--am-column-width,0px) - var(--dsh-chat-end-inset,0px) - var(--dsh-chat-content-width,720px)) / 2 - 48px))}
 .am-width-handle[data-side="right"]{left:calc(50% + var(--dsh-chat-content-width,720px) / 2 + 24px);width:min(10px,calc((var(--am-column-width,0px) - var(--dsh-chat-end-inset,0px) - var(--dsh-chat-content-width,720px)) / 2 - 48px))}
 .am-width-handle::after{content:'';position:absolute;top:0;bottom:0;width:2px;border-radius:2px;background:linear-gradient(to bottom,transparent calc(var(--am-width-handle-pointer-y,50%) - 36px),var(--dsw-alias-scrollbar-bg-l1,rgba(128,128,128,.36)) calc(var(--am-width-handle-pointer-y,50%) - 8px),var(--dsw-alias-scrollbar-bg-l1,rgba(128,128,128,.36)) calc(var(--am-width-handle-pointer-y,50%) + 8px),transparent calc(var(--am-width-handle-pointer-y,50%) + 36px));opacity:0;pointer-events:none}
 .am-width-handle[data-side="left"]::after{right:4px}
 .am-width-handle[data-side="right"]::after{left:4px}
 .am-width-handle[data-dragging]::after{opacity:1}
 @media (hover:hover){.am-width-handle:hover::after{opacity:1}}
.am-mesh-focus > .am-empty-card{margin:auto 0}
.am-focus-empty{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;justify-content:center}
 /* A blank conversation is the composer alone, so switching Agent never moves the box. */
 .am-mesh-blank{height:auto;min-height:0;gap:0;width:min(var(--dsh-composer-card-max-width,912px),100%)}
 .am-mesh-blank > *:not(.am-composer):not(.am-status-row){display:none}
 .am-mesh-blank > .am-status-row:not(:has(.am-toasts)){display:none}
 .am-mesh-blank > .am-status-row:has(.am-toasts) > *:not(.am-toasts){display:none}
.am-mesh-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);padding:0 var(--am-space-1);min-height:26px}
.am-mesh-id{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-id .am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* left main conversation focused on one swarm member */
.am-focus-bar{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;padding:8px 11px;border-radius:var(--am-radius-md);border:0.5px solid color-mix(in srgb,var(--am-accent) 38%,transparent);background:var(--am-accent-tint);font-size:var(--am-text-sm);color:var(--dsw-alias-label-primary,#111827);flex:none}
.am-focus-main{display:flex;align-items:center;gap:var(--am-space-3);min-width:0;flex:1 1 220px}
.am-focus-face{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex:none;border-radius:var(--am-radius-pill);background:var(--dsw-alias-bg-base,#fff);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24))}
.am-focus-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.am-focus-title{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:600;min-width:0}
.am-focus-meta{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-focus-composer{flex:none;margin-top:auto}
.am-focus-composer-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 14px 5px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));min-width:0}
.am-focus-composer-route{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;overflow:hidden}
.am-focus-input{min-height:44px;font-family:inherit}
.am-focus-input:disabled{opacity:.65;cursor:not-allowed}
.am-focus-bar-left{min-width:0;flex:1 1 auto}
.am-focus-route-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px 0 6px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;white-space:nowrap;flex:none}
.am-focus-route-pill[data-gate="blocked"]{border-color:color-mix(in srgb,var(--am-danger) 45%,transparent);color:var(--am-danger)}
.am-focus-feedback{font-size:var(--am-text-xs);line-height:1.4;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.am-focus-feedback[data-gate="queued"]{color:var(--am-accent)}
.am-focus-feedback[data-gate="blocked"]{color:var(--am-danger)}
.am-skill-project-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.am-skill-project-bar .am-select,.am-skill-project-bar .am-input{flex:1 1 220px;min-width:180px}
.am-skill-sync-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:12px 14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-skill-sync-strip{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.am-skill-sync-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;white-space:nowrap}
.am-skill-sync-pill[data-tone="ok"]{color:var(--am-ok);background:var(--am-ok-tint);border-color:color-mix(in srgb,var(--am-ok-dot) 32%,transparent)}
.am-skill-sync-pill[data-tone="warn"]{color:var(--am-warn);background:var(--am-warn-tint);border-color:color-mix(in srgb,var(--am-warn) 35%,transparent)}
.am-skill-sync-pill[data-tone="err"]{color:var(--am-danger);background:var(--am-danger-tint);border-color:color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-skill-sync-alerts{display:flex;flex-direction:column;gap:3px;padding:7px 10px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-warn) 38%,transparent);background:var(--am-warn-tint);font-size:var(--am-text-xs);color:var(--am-warn);min-width:0}
.am-skill-sync-entry{white-space:nowrap}
.am-skill-sync-entry[data-state="conflict"]{color:var(--am-danger);font-weight:600}
.am-skill-sync-entry[data-state="missing"],.am-skill-sync-entry[data-state="dangling"]{color:var(--am-warn);font-weight:500}
.am-skill-sync-entry[data-state="redundant"]{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-skill-agent-tabs{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.am-skill-agent-tab{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);font-weight:500;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,color .12s}
.am-skill-agent-tab:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-skill-agent-tab[data-active="true"]{background:var(--am-accent-tint);border-color:color-mix(in srgb,var(--am-accent) 45%,transparent);color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-skill-count{font-size:var(--am-text-xs);font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#6b7280);padding:0 5px;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle)}
.am-skill-agent-tab[data-active="true"] .am-skill-count{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827)}
.am-skill-panel{display:flex;flex-direction:column;gap:12px;min-width:0;overflow:hidden;padding:12px 14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-elevated,rgba(127,127,127,.03))}
.am-skill-panel-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;min-width:0}
.am-skill-panel-id{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;flex:1 1 260px}
.am-skill-search-wrap{display:inline-flex;align-items:center;gap:6px;flex:0 1 280px;min-width:180px}
.am-skill-search{width:100%;min-width:0}
.am-skill-cat-bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.am-skill-cat-pill{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));background:transparent;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap}
.am-skill-cat-pill:hover{background:var(--am-fill-subtle);color:var(--dsw-alias-label-primary,#111827)}
.am-skill-cat-pill[data-active="true"]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#fff)}
.am-skill-groups{display:flex;flex-direction:column;gap:14px;min-width:0}
.am-skill-group{display:flex;flex-direction:column;gap:6px;min-width:0}
.am-skill-group-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0;padding:0 2px}
.am-skill-group-title{font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-skill-group-hint{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-skill-list{width:100%;min-width:0;border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));border-radius:var(--am-radius-sm);overflow:hidden;background:var(--dsw-alias-bg-base,transparent)}
.am-skill-row{display:flex;align-items:center;gap:10px;min-width:0;padding:7px 10px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14))}
.am-skill-row:first-child{border-top:0}
.am-skill-row:hover{background:var(--am-fill-subtle)}
.am-skill-name{font-family:var(--am-font-code);font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-primary,#111827);flex:0 1 260px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-skill-ns{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-skill-desc{font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);flex:1 1 240px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-skill-meta{display:inline-flex;align-items:center;gap:6px;flex:none}
/* folded system prompt wrappers: compact summary by default, original text on demand */
.am-sys-wrap{display:flex;flex-direction:column;margin:6px 0;border-radius:var(--am-radius-md);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--am-fill-subtle);overflow:hidden}
.am-sys-wrap-head{display:flex;align-items:center;min-width:0}
.am-sys-wrap-toggle{display:flex;align-items:center;gap:6px;width:100%;min-width:0;padding:6px 10px;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-size:var(--am-text-xs);line-height:1.4;text-align:left;cursor:pointer}
.am-sys-wrap-toggle:hover{background:var(--am-fill-strong)}
.am-sys-wrap-caret{flex:none}
.am-sys-wrap-title{font-weight:600;white-space:nowrap}
.am-sys-wrap-meta{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-sys-wrap-action{margin-left:auto;flex:none;text-decoration:underline}
.am-sys-wrap-raw{margin:0;padding:8px 10px 10px;max-height:240px;overflow:auto;white-space:pre-wrap;word-break:break-word;border-top:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.3));color:var(--dsw-alias-label-secondary,#4b5563);font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.5}
.am-sys-wrap-text{white-space:pre-wrap}
.am-mesh-body{flex:1;min-height:0;overflow-y:auto;scrollbar-gutter:stable;overscroll-behavior:contain;display:flex;flex-direction:column;gap:var(--am-space-7);padding:4px 6px 10px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26)) transparent}
.am-mesh-body::-webkit-scrollbar{width:8px;height:8px}
.am-mesh-body::-webkit-scrollbar-thumb{border:2px solid transparent;background-clip:content-box;border-radius:var(--am-radius-pill);background-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26))}
.am-mesh-body::-webkit-scrollbar-thumb:hover{background-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.42))}
.am-empty-state{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--am-space-3);margin:auto;padding:36px 20px;text-align:center;animation:am-fade-in .3s ease-out}
.am-empty-face{display:inline-flex;margin-bottom:2px}
.am-empty-title{font-size:var(--am-text-lg);font-weight:600;color:var(--dsw-alias-label-primary,#111827)}
.am-empty-hint{max-width:340px;font-size:var(--am-text-sm);line-height:1.6;color:var(--dsw-alias-label-tertiary,#6b7280)}

.am-msg{font-size:var(--am-text-lg);line-height:1.65;word-break:break-word}
.am-msg.user{position:relative;align-self:flex-end;max-width:min(76%,560px);padding:9px 14px;border-radius:16px 16px 5px 16px;background:rgba(128,128,128,.14);background:var(--am-fill-subtle);color:var(--dsw-alias-label-primary,#111827);white-space:pre-wrap;transition:background .16s ease}
.am-msg.user:hover{background:rgba(128,128,128,.22);background:color-mix(in srgb,var(--dsw-alias-label-primary,#111827) 10%,transparent)}
.am-msg-actions{display:flex;justify-content:flex-end;gap:4px;margin-top:4px;opacity:0;transition:opacity .12s}
.am-native-user{position:relative;align-self:flex-end;max-width:min(calc(var(--dsh-chat-content-width,748px) * .702),82%);white-space:pre-wrap;overflow-wrap:anywhere}
:is(.am-msg.user,.am-native-user):is(:hover,:focus-within) .am-msg-actions{opacity:1}
.am-msg-action-btn{border:0;background:transparent;padding:1px 6px;border-radius:var(--am-radius-xs);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:inherit;font-size:var(--am-text-2xs);font-weight:500;cursor:pointer}
.am-msg-action-btn:hover{background:var(--am-fill-strong);color:var(--dsw-alias-label-primary,#111827)}
.am-msg.assistant{position:relative;max-width:100%;color:var(--dsw-alias-label-primary,#111827);display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:var(--am-space-4);align-items:start}
.am-msg.error{font-size:var(--am-text-sm);color:var(--am-danger);padding:2px 4px}
.am-md p{margin:0 0 9px}
.am-md p:last-child{margin-bottom:0}
.am-md h1,.am-md h2,.am-md h3,.am-md h4,.am-md h5,.am-md h6{margin:12px 0 6px;font-weight:600;line-height:1.35}
.am-md h1{font-size:1.25em}
.am-md h2{font-size:1.12em}
.am-md h3{font-size:1.04em}
.am-md h1:first-child,.am-md h2:first-child,.am-md h3:first-child{margin-top:0}
.am-md hr{margin:10px 0;border:0;border-top:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-md ul,.am-md ol{margin:0 0 9px;padding-left:20px}
.am-md ul:last-child,.am-md ol:last-child{margin-bottom:0}
.am-md li{margin:2px 0}
.am-md blockquote{margin:0 0 9px;padding:2px 0 2px 10px;border-left:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));color:var(--dsw-alias-label-secondary,#4b5563)}
.am-md strong{font-weight:600}
.am-md code{padding:1px 5px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);font-family:var(--am-font-code);font-size:var(--am-text-code);line-height:1.45}
.am-md pre{margin:0;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);background:var(--am-fill-subtle);overflow:auto}
.am-md pre code{padding:0;background:transparent;font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.55}
.am-md a{color:inherit;text-decoration:underline}
.am-md-host{min-width:0;overflow-wrap:anywhere;white-space:normal}
.am-msg.assistant .am-md-host{overflow-wrap:anywhere}
.am-think{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-think-toggle{border:0;background:transparent;padding:0;color:inherit;font-weight:500;font-size:var(--am-text-sm);cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-1)}
.am-think-body{margin-top:4px;padding:var(--am-space-2) var(--am-space-4);border-left:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));white-space:pre-wrap;font-size:var(--am-text-sm)}
.am-tool{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:var(--am-font-code);padding:1px 2px}
.am-tool[data-status="failed"],.am-tool[data-status="error"]{color:var(--am-danger)}

.am-composer,.am-composer *,.am-status-row{box-sizing:border-box}
.am-page,.am-page *,.am-board,.am-board *{box-sizing:border-box}
.am-composer{position:relative;container-type:inline-size;container-name:am-composer;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:28px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));padding:8px 0 0;display:flex;flex-direction:column;gap:12px;box-shadow:0 2px 12px rgba(0,0,0,.04)}
.am-composer > .am-attach-row,.am-composer > .am-queue,.am-composer > .am-error-inline{padding:0 14px}
.am-textarea{width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-lg);line-height:calc(24px + var(--am-font-delta,0px));resize:none;outline:none;min-height:36px;max-height:var(--dsh-composer-text-max-height,336px);padding:4px 14px 0;overflow-y:auto}
.am-bar{display:flex;align-items:center;gap:var(--am-space-3);flex-wrap:nowrap;padding:0 var(--am-space-5) var(--am-space-3);min-height:42px}
.am-bar > .am-ctrl-group{flex-wrap:nowrap;min-width:0;flex:1 1 0}
.am-bar > .am-ctrl-group:last-child{flex:none;margin-left:auto}
[data-role="model-switch"]{min-width:0;flex:0 1 auto}
[data-role="model-trigger"]{min-width:0;max-width:100%;overflow:hidden}
.am-model-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-status-row{display:flex;align-items:center;justify-content:center;gap:var(--am-space-5);min-height:24px;padding:0 var(--am-space-6) var(--am-space-1);margin-top:-4px}
.am-ctrl-group{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-1)}
.am-ghost-select{height:26px;max-width:144px;min-width:0;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;outline:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-ghost-select:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-ghost-input{height:26px;width:150px;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);outline:none}
.am-ghost-input::placeholder{color:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-send-circle{width:32px;height:32px;border-radius:var(--am-radius-pill);corner-shape:round;border:0;background:var(--dsw-alias-button-info-fill,#4d6bfe);color:var(--dsw-alias-label-on-color,#fff);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;transition:background-color 100ms ease}
.am-send-circle:hover:not(:disabled){background:var(--dsw-alias-button-info-hover,#3b5bfc)}
.am-send-circle:disabled{opacity:.4;cursor:default}
.am-send-circle[data-sending="true"]:disabled{opacity:1;cursor:progress}
.am-send-spinner{animation:am-spin 800ms linear infinite}

.am-btn{box-sizing:border-box;height:28px;padding:0 10px;border-radius:var(--dsw-radius-sm,var(--am-radius-sm));border:0;box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsh-button-outline-color,var(--dsw-alias-border-l3,rgba(128,128,128,.32)));background:transparent;color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-weight:400;font-size:var(--am-text-sm);line-height:18px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap;flex:none}
.am-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,rgba(128,128,128,.14))}
.am-btn:disabled{opacity:.4;cursor:not-allowed}
.am-btn[data-on="true"]{background:var(--am-fill-strong);box-shadow:inset 0 0 0 1px var(--dsw-alias-label-secondary,#4b5563);color:var(--dsw-alias-label-primary,#111827)}
.am-btn.primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary,#111827));box-shadow:none;color:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-bg-base,#ffffff))}
.am-btn.primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary,#111827)))}
.am-btn.tiny{height:24px;padding:0 var(--am-space-3);font-size:var(--am-text-sm);border-radius:var(--am-radius-xs)}
.am-btn.danger{color:var(--dsw-alias-state-error-primary,var(--am-danger));box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) color-mix(in srgb,var(--dsw-alias-state-error-primary,var(--am-danger)) 35%,transparent)}
.am-btn.danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08)))}
.am-tool-btn{height:26px;padding:0 8px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none;transition:background .12s,color .12s}
.am-tool-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn[data-on="true"]{background:var(--am-fill-strong);color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn:disabled{opacity:.45;cursor:not-allowed}
.am-tool-btn.icon-only{width:26px;padding:0;justify-content:center}
.am-cfg-trigger-effort{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-cfg-card{position:absolute;left:0;bottom:calc(100% + 8px);z-index:42;min-width:252px;width:max-content;max-width:320px;padding:6px;border-radius:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-base,#fff));backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:0 10px 30px rgba(0,0,0,.14);display:flex;flex-direction:column;gap:2px}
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
.am-cfg-opt:disabled{opacity:.45;cursor:not-allowed}
.am-cfg-opt:disabled:hover{background:transparent}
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
.am-mono{font-family:var(--am-font-code);font-size:var(--am-text-code);color:var(--dsw-alias-label-tertiary,#6b7280);word-break:break-all;overflow-wrap:anywhere}

/* single agent switcher (composer tool row) */
.am-switch-wrap{position:relative;display:inline-flex;flex:none}
.am-switch{height:26px;padding:0 var(--am-space-3);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-2);white-space:nowrap;flex:none}
.am-switch:has(> .am-face){height:36px;gap:8px;font-size:14px}
.am-menu-item:has(> .am-face){height:40px}
.am-switch:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-switch-caret{font-size:var(--am-text-xs);opacity:.6}
.am-menu{position:absolute;left:0;bottom:calc(100% + 6px);z-index:40;min-width:200px;width:max-content;max-width:280px;padding:var(--am-space-2);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-base,#fff));backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:2px}
.am-menu[data-open="down"]{bottom:auto;top:calc(100% + 6px)}
.am-menu-item{display:flex;align-items:center;gap:var(--am-space-3);width:100%;height:34px;padding:0 10px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;text-align:left;white-space:nowrap;transition:background .1s}
.am-menu-item:hover{background:rgba(128,128,128,.11)}
.am-menu-item[data-active="true"]{background:var(--am-accent-tint);box-shadow:inset 2px 0 0 var(--am-accent)}
.am-menu-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-menu-check{margin-left:auto;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);flex:none}
.am-menu-item .am-menu-hint{margin-left:auto;font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-pop-item .am-menu-hint{margin-left:auto;flex:1 1 auto;min-width:0;font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
.am-pop-cmd-name{flex:0 0 auto;max-width:48%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:inherit;font-size:inherit;line-height:1.45;font-weight:400}
.am-pop-cmd-arg{flex:none;white-space:nowrap;font-family:inherit;font-size:var(--am-text-sm);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-pop-cmd-hint{flex:1 1 auto;min-width:0;font-size:var(--am-text-sm);line-height:1.4;font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}
.am-pop-mention-label{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-interject-btn{height:28px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid color-mix(in srgb,var(--am-accent) 42%,transparent);background:var(--am-accent-tint);color:var(--am-accent);font-family:inherit;font-size:var(--am-text-xs);font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;flex:none;transition:background .12s,border-color .12s}
.am-interject-btn:hover:not(:disabled){background:color-mix(in srgb,var(--am-accent) 18%,transparent);border-color:var(--am-accent)}
.am-interject-btn:disabled{opacity:.45;cursor:not-allowed}
.am-check{display:flex;align-items:center;gap:var(--am-space-2);padding:5px 8px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;user-select:none;white-space:nowrap}

.am-approval-list{display:flex;flex-direction:column;gap:6px}
.am-approval-row{border:0.5px solid color-mix(in srgb,var(--am-warn) 55%,transparent);border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);background:var(--am-warn-tint);display:flex;flex-direction:column;gap:6px;font-size:var(--am-text-sm);min-width:0}
.am-approval-head{display:flex;align-items:center;gap:6px;min-width:0}
.am-approval-agent{font-weight:600;white-space:nowrap;flex:none}
.am-approval-kind{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:var(--am-radius-xs);background:color-mix(in srgb,var(--am-warn) 16%,transparent);color:var(--am-warn);font-size:var(--am-text-2xs);font-weight:600;white-space:nowrap;flex:none}
.am-approval-summary{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary,#111827)}
.am-approval-toggle{border:0;background:transparent;padding:2px 4px;color:var(--am-warn);font-size:var(--am-text-xs);font-weight:600;cursor:pointer;white-space:nowrap;flex:none}
.am-approval-toggle:hover{text-decoration:underline}
.am-approval-detail{margin:0;padding:8px 10px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-warn) 35%,transparent);background:var(--dsw-alias-bg-base,#fff);font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.45;max-height:160px;overflow:auto;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary,#111827)}
.am-approval-actions{justify-content:flex-end}
.am-question-card{border:0.5px solid color-mix(in srgb,var(--am-accent) 45%,transparent);border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);background:var(--am-accent-tint);display:flex;flex-direction:column;gap:var(--am-space-3);font-size:var(--am-text-sm);min-width:0}
.am-question-item{display:flex;flex-direction:column;gap:6px;min-width:0}
.am-question-head{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.am-question-eyebrow{font-size:var(--am-text-xs);font-weight:600;color:var(--am-accent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-question-skip{border:0;background:transparent;padding:0 2px;color:var(--dsw-alias-label-tertiary,#6b7280);font-family:inherit;font-size:var(--am-text-xs);font-weight:600;cursor:pointer;white-space:nowrap;flex:none}
.am-question-skip:hover:not(:disabled){text-decoration:underline}
.am-question-skip:disabled{opacity:.45;cursor:not-allowed}
.am-question-skipped{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-question-title{font-weight:600;line-height:1.45;color:var(--dsw-alias-label-primary,#111827);white-space:pre-wrap;word-break:break-word}
.am-question-detail{padding:8px 10px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-accent) 30%,transparent);background:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-sm);line-height:1.45;max-height:160px;overflow:auto;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary,#111827)}
.am-question-options{display:flex;flex-direction:column;gap:6px;min-width:0}
.am-question-option{display:flex;align-items:flex-start;gap:8px;width:100%;min-width:0;padding:6px 10px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-size:var(--am-text-sm);line-height:1.45;text-align:left;cursor:pointer;transition:border-color .12s,background .12s}
.am-question-option:hover:not(:disabled){border-color:var(--am-accent)}
.am-question-option:disabled{opacity:.55;cursor:not-allowed}
.am-question-option[data-selected="true"]{border-color:var(--am-accent);background:var(--am-accent-tint)}
.am-question-mark{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;flex:none;margin-top:2px;border-radius:50%;border:0.5px solid color-mix(in srgb,var(--am-accent) 55%,transparent);font-size:10px;font-weight:700;color:var(--am-accent)}
.am-question-option[role="checkbox"] .am-question-mark{border-radius:var(--am-radius-xs)}
.am-question-option-copy{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.am-question-option-label{font-weight:500;word-break:break-word}
.am-question-option-desc{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);word-break:break-word}
.am-question-custom{width:100%;min-width:0;box-sizing:border-box;padding:6px 10px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-size:var(--am-text-sm);line-height:1.45}
.am-question-custom:focus{outline:none;border-color:var(--am-accent)}
.am-question-actions{justify-content:flex-end;align-items:center}
.am-question-error{flex:1 1 auto;min-width:0;font-size:var(--am-text-xs);color:var(--am-danger)}
.am-diff-box{margin:0;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--am-fill-subtle);font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.45;max-height:220px;overflow:auto;white-space:pre-wrap}

/* board / settings */
.am-page{width:100%;max-width:780px;min-width:0;padding:8px 0 36px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-board-scroll{width:100%;height:100%;max-height:100vh;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-gutter:stable;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26)) transparent}
.am-board-scroll::-webkit-scrollbar{width:8px;height:8px}
.am-board-scroll::-webkit-scrollbar-thumb{border:2px solid transparent;background-clip:content-box;border-radius:var(--am-radius-pill);background-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26))}
.am-board-scroll::-webkit-scrollbar-thumb:hover{background-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.42))}
.am-board{width:100%;max-width:1080px;min-width:0;margin:0 auto;padding:24px 28px 48px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-page > *,.am-board > *{width:100%;min-width:0}
.am-head-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-4);width:100%;min-width:0}
.am-head-row > div:first-child{min-width:0;flex:1 1 220px}
.am-h1{margin:0;font-size:var(--am-text-xl);font-weight:600;line-height:1.4}
.am-sub{margin:4px 0 0;font-size:var(--am-text-md);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-tabs{display:flex;flex-wrap:wrap;gap:22px;width:100%;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));margin-top:2px}
.am-tab{position:relative;border:0;background:transparent;padding:7px 1px 9px;font-weight:500;font-size:var(--am-text-md);line-height:1.45;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer;white-space:nowrap}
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
.am-discovery{display:flex;flex-direction:column;gap:10px;width:100%;padding:14px 16px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-1,transparent);font-size:var(--am-text-sm)}
.am-discovery p{margin:0}
.am-discovery-list{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}
.am-discovery-item{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2);min-width:0}
.am-discovery-name{font-weight:600}
.am-discovery-note{flex:1 1 220px;min-width:0;color:var(--dsw-alias-label-tertiary,#6b7280);overflow-wrap:anywhere}
.am-mono-inline{font-family:var(--am-font-code);font-size:var(--am-text-code);padding:0 4px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);overflow-wrap:anywhere}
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
.am-row-logo{display:inline-flex;align-items:center;justify-content:center;margin-right:8px;flex:none;vertical-align:middle}

/* agent avatar: which agent is answering, and its state as a ring plus a corner badge */
.am-mascot{display:block;flex:none;object-fit:contain;vertical-align:middle}
.am-face{position:relative;display:inline-flex;flex:none;vertical-align:middle;border-radius:50%;background:#fff}
.am-face>.am-mascot{width:100%;height:100%;object-fit:cover;border-radius:50%}
.am-face>.am-ring{position:absolute;inset:0;box-sizing:border-box;border-radius:50%;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-face[data-scene=thinking]>.am-ring{border:max(2px,.08em) dashed #8a94a6}
.am-face[data-scene=working]>.am-ring{border:0;background:conic-gradient(from -90deg,#16a34a 0 72%,var(--am-face-track,rgba(128,128,128,.22)) 72% 100%);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - max(2px,.09em)),#000 calc(100% - max(2px,.09em) + .5px));mask:radial-gradient(farthest-side,transparent calc(100% - max(2px,.09em)),#000 calc(100% - max(2px,.09em) + .5px))}
.am-face[data-scene=waiting]>.am-ring{border:max(3px,.12em) solid #f59e0b;box-shadow:0 0 0 .07em rgba(245,158,11,.3);animation:am-face-waiting 1.6s ease-in-out infinite}
.am-face[data-scene=done]>.am-ring{border:max(2px,.09em) solid #0891b2}
.am-face[data-scene=error]>.am-ring{border:max(2px,.09em) solid #dc2626}
.am-face>.am-badge{position:absolute;right:0;bottom:0;display:grid;place-items:center;width:max(8px,.44em);height:max(8px,.44em);box-sizing:border-box;border-radius:50%;color:#fff;box-shadow:0 0 0 1.5px var(--dsw-alias-bg-base,#fff)}
.am-face>.am-badge>svg{display:block;width:62%;height:62%}
.am-face[data-scene=thinking]>.am-badge{background:#8a94a6}
.am-face[data-scene=working]>.am-badge{background:#16a34a}
.am-face[data-scene=waiting]>.am-badge{background:#f59e0b}
.am-face[data-scene=done]>.am-badge{background:#0891b2}
.am-face[data-scene=error]>.am-badge{background:#dc2626}
@keyframes am-face-waiting{50%{box-shadow:0 0 0 .16em rgba(245,158,11,.12)}}
@media (prefers-reduced-motion:reduce){.am-face[data-scene=waiting]>.am-ring{animation:none}}
.am-composer-top{position:absolute;left:12px;top:-12px;display:inline-flex;align-items:center;gap:var(--am-space-2);height:24px;padding:0 9px 0 3px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-xs);font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);max-width:72%}
.am-composer-top .am-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.am-msg.assistant .am-msg-body{flex:1;min-width:0;padding-top:1px}
.am-msg.assistant .am-md{overflow-wrap:anywhere}
:is(.am-msg.user,.am-native-user) .am-attach-row{justify-content:flex-end;margin-top:6px}

/* attachments, mention/command menus, queue */
.am-attach-row{display:flex;flex-wrap:wrap;gap:var(--am-space-2)}
.am-chip{display:inline-flex;align-items:center;gap:var(--am-space-2);max-width:230px;height:24px;padding:0 5px 0 8px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-chip img{width:16px;height:16px;border-radius:var(--am-radius-xs);object-fit:cover;flex:none}
.am-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-chip-x{border:0;background:transparent;color:inherit;cursor:pointer;font-size:var(--am-text-sm);line-height:1;padding:0 2px}
.am-drop{outline:1.5px dashed var(--dsw-alias-label-tertiary,#9ca3af);outline-offset:3px}
.am-pop{position:absolute;left:8px;right:8px;bottom:calc(100% + 6px);z-index:46;max-height:230px;overflow-y:auto;overflow-x:hidden;padding:4px;border-radius:var(--dsw-radius-lg,var(--am-radius-lg));border:0;--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-base,#fff));backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:var(--dsw-elevation-prominent,0 0 0 .5px rgba(0,0,0,.04),0 3px 8px rgba(0,0,0,.04),0 12px 32px rgba(0,0,0,.12));display:flex;flex-direction:column;gap:0;font-family:var(--dsw-font-family,var(--dsw-font-family-sans,inherit))}
.am-pop-item{display:flex;align-items:center;gap:6px;width:100%;min-width:0;overflow:hidden;padding:6px 8px;min-height:34px;border:0;border-radius:var(--am-radius-md);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-weight:400;font-size:var(--am-text-md);line-height:20px;cursor:pointer;text-align:left}
.am-pop-item:hover{background:var(--am-fill-subtle)}
.am-pop-item[data-active="true"]{background:var(--am-fill-subtle)}
.am-editor{position:relative;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;cursor:text}
.am-editor[data-empty="true"]::before{content:attr(data-placeholder);color:var(--dsw-alias-label-tertiary,#9ca3af);pointer-events:none;position:absolute;left:14px;right:14px;top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-mention-pill{display:inline-flex;align-items:center;gap:4px;min-height:22px;height:auto;padding:0 7px 0 6px;margin:0 2px;border-radius:var(--am-radius-pill);border:1px solid color-mix(in srgb,var(--am-accent) 30%,transparent);background:var(--am-accent-tint);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-md);font-weight:500;line-height:1.4;vertical-align:middle;user-select:none;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,box-shadow .12s}
.am-mention-pill:hover{background:color-mix(in srgb,var(--am-accent) 16%,transparent);border-color:color-mix(in srgb,var(--am-accent) 46%,transparent)}
.am-mention-pill[data-open="true"]{border-color:var(--am-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--am-accent) 18%,transparent)}
.am-mention-pill[data-adapter="qoder"]{border-color:rgba(42,219,92,.36);background:rgba(42,219,92,.10)}
.am-mention-pill[data-adapter="qoder"]:hover{background:rgba(42,219,92,.17);border-color:rgba(42,219,92,.52)}
.am-mention-pill[data-adapter="qoder"][data-open="true"]{border-color:#22c55e;box-shadow:0 0 0 2px rgba(42,219,92,.20)}
.am-mention-pill[data-adapter="antigravity"]{border-color:rgba(49,134,255,.34);background:rgba(49,134,255,.10)}
.am-mention-pill[data-adapter="antigravity"]:hover{background:rgba(49,134,255,.16);border-color:rgba(49,134,255,.50)}
.am-mention-pill[data-adapter="antigravity"][data-open="true"]{border-color:#3186FF;box-shadow:0 0 0 2px rgba(49,134,255,.20)}
.am-mention-pill[data-adapter="minimax"]{border-color:rgba(235,44,107,.34);background:rgba(235,44,107,.10)}
.am-mention-pill[data-adapter="minimax"]:hover{background:rgba(235,44,107,.16);border-color:rgba(235,44,107,.50)}
.am-mention-pill[data-adapter="minimax"][data-open="true"]{border-color:#eb2c6b;box-shadow:0 0 0 2px rgba(235,44,107,.20)}
.am-mention-pill[data-kind="member"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--am-fill-subtle);cursor:default}
.am-mention-pill.in-msg{min-height:20px;height:auto;padding:0 6px 0 5px;font-size:var(--am-text-sm);line-height:1.35;vertical-align:middle;cursor:default}
.am-mention-meta{font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);max-width:110px;overflow:hidden;text-overflow:ellipsis}
.am-mention-caret{font-size:var(--am-text-2xs);opacity:.65;margin-left:1px}
.am-pop-empty{padding:6px 8px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-queue{display:flex;flex-direction:column;gap:var(--am-space-1)}
.am-queue-row{display:flex;align-items:center;gap:var(--am-space-3);padding:5px 8px;border-radius:var(--am-radius-md);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-queue-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* plan, notices, tool details, usage meter */
.am-plan{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:5px;max-height:min(25%,25dvh);overflow:auto;overflow-wrap:anywhere;overscroll-behavior:contain}
.am-plan > *{flex:none}
.am-plan :is(.am-plan-head,.am-plan-disclosure){position:sticky;top:calc(-1 * var(--am-space-3));background:var(--dsw-alias-bg-base,#fff);padding-block:4px}
.am-plan-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-3);width:100%;border:0;background:transparent;padding:0;font-weight:600;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;text-align:left}
.am-plan-item{display:flex;align-items:flex-start;gap:var(--am-space-2);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-plan-item[data-status="completed"]{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-notice-row{display:flex;align-items:flex-start;gap:var(--am-space-3);padding:6px 9px;border-radius:var(--am-radius-md);font-size:var(--am-text-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));color:var(--dsw-alias-label-secondary,#4b5563)}
.am-notice-row[data-severity="error"]{border-color:color-mix(in srgb,var(--am-danger) 45%,transparent);color:var(--am-danger)}
.am-notice-row[data-severity="warning"]{border-color:color-mix(in srgb,var(--am-warn) 50%,transparent);color:var(--am-warn)}
.am-notice-body{flex:1;min-width:0}
.am-tool-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0}
.am-tool-toggle{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:0 2px;text-decoration:underline}
.am-tool-detail{width:100%;margin:2px 0 0 14px;padding:var(--am-space-2) var(--am-space-3);border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);font-family:var(--am-font-code);font-size:var(--am-text-code-block);white-space:pre-wrap;max-height:190px;overflow:auto}
.am-tool[data-host="true"]{display:block;padding:0;font-family:inherit}
.am-tool-summary{margin-left:var(--am-space-2);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:var(--am-font-code)}
.am-tool-rich{display:flex;flex-direction:column;gap:var(--am-space-2);margin:var(--am-space-1) 0 var(--am-space-2);min-width:0}
.am-tool-code{max-height:260px;overflow:auto}
.am-exec-log[data-host="true"]{border:0;background:transparent;padding:0}
.am-hmenu-label{display:flex;align-items:center;gap:var(--am-space-3);min-width:0;white-space:nowrap}
.am-hmenu-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.am-hmenu-mark{flex:none;font-weight:600}
.am-hmenu-value{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-switch-host{display:inline-flex;flex:none}
/* execution log: the single collapsible area for raw tool calls and thinking */
.am-exec-log{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);padding:var(--am-space-2) var(--am-space-3);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log[data-failed="true"]{border-color:color-mix(in srgb,var(--am-danger) 40%,transparent)}
.am-exec-log-head{display:flex;align-items:center;gap:var(--am-space-2);width:100%;border:0;background:transparent;padding:0;color:inherit;font:inherit;font-size:var(--am-text-sm);cursor:pointer;text-align:left}
.am-exec-log-head:hover .am-exec-log-title{color:var(--dsw-alias-label-primary,#111827)}
.am-exec-log-caret{width:12px;flex:none;display:inline-flex;align-items:center;justify-content:center}
.am-row-path{display:flex;align-items:baseline;min-width:0}
.am-row-path>[data-path-label],.am-row-path>.am-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-tool-terminal{margin:4px 0}
.am-exec-log-title{font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-exec-log-meta{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log-alert{font-weight:600;color:var(--am-danger)}
.am-exec-log-running{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log-body{margin-top:var(--am-space-2);padding-top:var(--am-space-2);border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));display:flex;flex-direction:column;gap:var(--am-space-2);max-height:360px;overflow:auto}
.am-exec-log-body .am-tool{padding:1px 0}
/* transcript turns: spacing carries the hierarchy, one prompt plus its records is one turn */
.am-turn{display:flex;flex-direction:column;gap:var(--am-space-3);min-width:0;animation:am-rise .22s ease-out both}
.am-turn[data-state="done"]{content-visibility:auto;contain-intrinsic-size:auto 120px}
.am-brief-card{flex:none;display:flex;flex-direction:column;gap:6px;padding:9px 12px;border-radius:var(--am-radius-md);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));background:var(--dsw-alias-bg-layer,rgba(128,128,128,.05));font-size:12.5px;line-height:1.5;min-width:0}
.am-brief-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.am-brief-sender{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.85));min-width:0}
.am-brief-toggle{border:none;background:transparent;padding:1px 6px;border-radius:6px;font-size:11.5px;color:var(--dsw-alias-accent-primary,#3b82f6);cursor:pointer;flex:none}
.am-brief-toggle:hover{background:rgba(128,128,128,.12)}
.am-brief-body{color:var(--dsw-alias-label-primary,inherit);white-space:pre-wrap;word-break:break-word;min-width:0}
.am-brief-body[data-clamped="true"]{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
.am-wake-divider{display:flex;flex-direction:column;gap:6px;margin:2px 0;min-width:0}
.am-wake-line{display:flex;align-items:center;gap:10px;min-width:0}
.am-wake-line::before,.am-wake-line::after{content:"";flex:1;height:1px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.22))}
.am-wake-pill{display:inline-flex;align-items:center;gap:5px;max-width:100%;padding:2px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer,rgba(128,128,128,.06));color:var(--dsw-alias-label-secondary,rgba(128,128,128,.88));font-size:11.5px;line-height:1.4;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-wake-pill:hover{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.38));color:var(--dsw-alias-label-primary,inherit)}
.am-wake-pill.static{cursor:default}
.am-wake-bolt{font-size:11px;opacity:.85;flex:none}
.am-wake-label{overflow:hidden;text-overflow:ellipsis}
.am-wake-caret{font-size:10px;opacity:.7;flex:none}
.am-wake-body{display:flex;flex-direction:column;gap:8px;padding:8px 12px;border-radius:var(--am-radius-md);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));background:var(--dsw-alias-bg-layer,rgba(128,128,128,.04));font-size:12.5px;line-height:1.5;min-width:0}
.am-wake-post{display:flex;flex-direction:column;gap:3px;min-width:0}
.am-wake-post+.am-wake-post{padding-top:8px;border-top:1px dashed var(--dsw-alias-border-l1,rgba(128,128,128,.2))}
.am-wake-post-head{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.85))}
.am-wake-post-sender{font-weight:600}
.am-wake-post-seq{opacity:.7;font-variant-numeric:tabular-nums}
.am-wake-post-text{color:var(--dsw-alias-label-primary,inherit);white-space:pre-wrap;word-break:break-word}
.am-bg-procs{flex:none;display:flex;flex-direction:column;gap:6px;padding:7px 10px;border-radius:var(--am-radius-md);border:1px solid rgba(245,158,11,.35);background:rgba(245,158,11,.07);font-size:12px;min-width:0}
.am-bg-procs-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.am-bg-procs-toggle{display:inline-flex;align-items:center;gap:6px;border:none;background:transparent;padding:0;color:var(--dsw-alias-label-primary,inherit);font-size:12px;font-weight:600;cursor:pointer;min-width:0}
.am-bg-procs-dot{width:7px;height:7px;border-radius:999px;background:#f59e0b;flex:none}
.am-bg-procs-badge{padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:500;background:rgba(245,158,11,.16);color:#b45309}
.am-bg-procs-list{display:flex;flex-direction:column;gap:4px;max-height:140px;overflow-y:auto;min-width:0}
.am-bg-proc-row{display:flex;align-items:center;gap:6px;font-size:11.5px;line-height:1.4;min-width:0}
.am-bg-proc-owner{display:inline-flex;align-items:center;gap:4px;font-weight:600;flex:none}
.am-bg-proc-name{font-family:var(--dsw-font-family-mono,monospace);font-weight:600;flex:none}
.am-bg-proc-pid,.am-bg-proc-age{color:var(--dsw-alias-label-secondary,rgba(128,128,128,.85));font-variant-numeric:tabular-nums;flex:none}
.am-bg-proc-cmd{color:var(--dsw-alias-label-secondary,rgba(128,128,128,.85));font-family:var(--dsw-font-family-mono,monospace);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.am-msg-face{flex:none;display:inline-flex}
.am-typing-label{color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500}
.am-typing-dots{display:inline-flex;align-items:center;gap:3px}
.am-typing-dots span{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.35;animation:am-bounce 1.25s ease-in-out infinite}
.am-typing-dots span:nth-child(2){animation-delay:.15s}
.am-typing-dots span:nth-child(3){animation-delay:.3s}
.am-turn-status{display:flex;align-items:center;gap:var(--am-space-2);min-height:20px;margin-left:calc(32px + var(--am-space-4));font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);animation:am-fade-in .18s ease-out}
.am-turn-status-phase{font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-turn-status-time{font-size:var(--am-text-xs);font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-turn-done{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-height:20px;margin-left:calc(32px + var(--am-space-4));font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);opacity:.82;transition:opacity .15s ease;animation:am-fade-in .22s ease-out}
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
.am-toasts{display:flex;flex-direction:column;align-items:stretch;gap:var(--am-space-1);min-width:0;flex:1 1 auto;max-width:100%}
.am-toast{display:flex;align-items:center;gap:var(--am-space-2);min-width:0;padding:3px 4px 3px 8px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-toast[data-level="warning"]{color:var(--am-warn);border-color:color-mix(in srgb,var(--am-warn) 40%,transparent)}
.am-toast[data-level="info"]{color:var(--dsw-alias-label-secondary,#4b5563);border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-toast-source{flex:none;font-weight:600;white-space:nowrap}
.am-toast-msg{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.am-toast-count,.am-toast-time{flex:none;font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);font-variant-numeric:tabular-nums}
.am-conn{display:inline-flex;align-self:center;max-width:100%}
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
.am-workgraph-card{padding:12px 10px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.03))}
.am-topo-viewport{width:100%;overflow:hidden;padding:2px 0 4px}
.am-topo-frame{position:relative;margin:0 auto}
.am-topo-canvas{position:relative;margin:0;min-height:124px;transform-origin:top left}
.am-topo{color:var(--dsw-alias-label-tertiary,#6b7280);display:block;overflow:visible}
.am-topo-layer{position:absolute;inset:0;pointer-events:none}
.am-topo-node{position:absolute;display:flex;flex-direction:column;gap:5px;padding:8px 9px 7px 12px;border-radius:var(--am-radius-md);border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));background:var(--dsw-alias-bg-base,#ffffff);box-shadow:0 2px 8px rgba(0,0,0,.05);transition:border-color .14s,box-shadow .14s,transform .14s,opacity .14s;overflow:hidden;text-align:left}
.am-topo-node[data-clickable="true"]{cursor:pointer}
.am-topo-node[data-clickable="true"]:hover{border-color:var(--dsw-alias-label-secondary,#4b5563);box-shadow:0 4px 14px rgba(0,0,0,.09);transform:translateY(-1px)}
.am-topo-node[data-selected="true"]{border-color:var(--dsw-alias-label-primary,#111827);box-shadow:0 0 0 1.5px var(--dsw-alias-label-primary,#111827),0 4px 14px rgba(0,0,0,.09)}
.am-topo-node[data-state=working]{border-color:color-mix(in srgb,var(--am-warn-dot) 55%,transparent)}
.am-topo-node[data-state=failed]{border-color:color-mix(in srgb,var(--am-danger-dot) 60%,transparent)}
.am-topo-node[data-state=killed]{opacity:.52}
.am-topo-node[data-state=proposed]{border:1.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.55));background:var(--am-fill-subtle);opacity:.92}
.am-topo-node[data-paused="true"]{border:1.5px dashed color-mix(in srgb,var(--am-warn) 55%,transparent);background:var(--am-warn-tint)}
.am-topo-node[data-gate="passed"]{border-color:color-mix(in srgb,var(--am-ok-dot) 55%,transparent)}
.am-topo-node[data-health="missing"],.am-topo-node[data-health="invalid"]{border:1.5px dashed var(--am-danger)}
.am-topo-node[data-compact="true"]{justify-content:center;padding:10px 12px 10px 16px}
.am-topo-node[data-compact="true"] .am-topo-card-head{gap:10px}
.am-topo-node[data-compact="true"] .am-topo-card-id{gap:4px}
.am-topo-node[data-compact="true"] .am-topo-name{font-size:28px;line-height:1.15}
.am-topo-node[data-compact="true"] .am-topo-status-pill{align-self:flex-start;gap:6px}
.am-topo-node[data-compact="true"] .am-topo-status-dot{width:10px;height:10px}
.am-topo-node[data-compact="true"] .am-topo-status{font-size:16px;line-height:1.2}
.am-topo-selection{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px;padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-topo-selection-head{display:flex;align-items:center;gap:6px;min-width:0;margin-right:auto}
.am-topo-selection-name{font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-primary,#111827);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.am-topo-selection-actions{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0}
.am-topo-spine{position:absolute;left:0;top:0;bottom:0;width:3.5px}
.am-topo-card-head{display:flex;align-items:center;gap:8px;min-width:0}
.am-topo-avatar-bg{display:inline-flex;flex:none}
.am-topo-node[data-state=proposed] .am-topo-avatar-bg{outline:1px dashed rgba(156,163,175,.8);border-radius:50%}
.am-topo-card-id{display:flex;flex-direction:column;min-width:0;flex:1}
.am-topo-name{color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);font-weight:600;line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-topo-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-2xs);line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-topo-ver-pill{display:inline-flex;align-items:center;height:18px;padding:0 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:600;cursor:pointer;flex:none;line-height:1}
.am-topo-ver-pill:hover{border-color:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-label-primary,#111827)}
.am-topo-status-pill{display:inline-flex;align-items:center;gap:4px;flex:none}
.am-topo-status-dot{width:6px;height:6px;border-radius:50%;flex:none}
.am-topo-status{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-topo-card-summary{display:flex;align-items:center;gap:5px;min-width:0;font-size:var(--am-text-xs);line-height:1.35;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-topo-card-summary[data-kind="blocked"]{color:var(--am-danger)}
.am-topo-card-summary[data-kind="paused"]{color:var(--am-warn)}
.am-topo-card-summary-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.am-topo-card-scope{font-size:var(--am-text-2xs);line-height:1.3;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-topo-actions{display:flex;align-items:center;flex-wrap:nowrap;gap:4px;margin-top:auto;padding-top:2px;min-width:0;overflow-x:auto;scrollbar-width:none}
.am-topo-actions::-webkit-scrollbar{display:none}
.am-topo-actions .am-btn.tiny{height:21px;padding:0 6px;font-size:var(--am-text-2xs);white-space:nowrap;flex:none}
.am-topo-actions .am-btn.tiny.danger{margin-left:auto}
.am-topo-edge{fill:none;stroke:rgba(128,128,128,.45);stroke-width:1.5;stroke-linecap:round}
.am-topo-edge.peer{stroke-dasharray:3 3;stroke:rgba(128,128,128,.35)}
.am-topo-edge.paused{stroke:var(--am-danger-dot);stroke-dasharray:4 3}
.am-topo-edge.latest{stroke:var(--am-accent,#2563eb);stroke-dasharray:none;opacity:1}
.am-topo-node.am-topo-fold{border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.48));background:var(--am-fill-subtle)}
.am-topo-fold-bar{display:flex;justify-content:center;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 0 2px}
.am-replay-banner{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-accent) 45%,transparent);background:var(--am-accent-tint);color:var(--am-accent);font-size:var(--am-text-xs);font-weight:500}
.am-topo-spawn{fill:none;stroke:rgba(128,128,128,.36);stroke-width:1.5;stroke-linecap:round;stroke-dasharray:4 3}
.am-topo-spawn.proposed{stroke:rgba(156,163,175,.65);stroke-dasharray:5 4}
.am-graph-drawer{display:flex;flex-direction:column;gap:8px;padding:10px 11px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-graph-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.am-diff-drawer{border-color:color-mix(in srgb,var(--am-ok-dot) 45%,transparent)}
.am-autonomy-toggle{display:inline-flex;align-items:center;gap:5px}
.am-autonomy-toggle[data-on="true"]{border-color:color-mix(in srgb,var(--am-warn) 48%,transparent);background:var(--am-warn-tint);color:var(--am-warn)}
.am-autonomy-dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--am-ok-dot)}
.am-autonomy-dot[data-mode="supervised"]{background:var(--am-warn-dot)}
.am-topo-overview{display:flex;flex-direction:column;gap:10px;padding:11px 12px;border-radius:var(--am-radius-lg);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-topo-section{display:flex;flex-direction:column;gap:4px;min-width:0}
.am-topo-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.am-topo-label{font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280);letter-spacing:.02em}
.am-topo-goal-text{font-size:var(--am-text-sm);color:var(--dsw-alias-label-primary,#111827);line-height:1.5;white-space:pre-wrap;word-break:break-word}
.am-topo-goal-text[data-clamped="true"]{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.am-goal{gap:6px;font-size:var(--am-text-xs);line-height:1.5;overflow-wrap:anywhere}
.am-goal-row{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-width:0}
.am-goal-row>.am-topo-label:first-child,.am-goal-meta{margin-right:auto}
.am-goal-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-goal-row .am-btn.tiny{height:22px;padding:0 6px;font-size:var(--am-text-xs)}
.am-goal-focus,.am-goal-result{border-left:2px solid var(--am-accent);padding-left:8px;color:var(--dsw-alias-label-secondary,#4b5563);white-space:pre-wrap}
.am-goal-result{border-color:var(--dsw-alias-label-tertiary,#6b7280);max-height:9em;overflow:auto}
.am-goal-focus strong,.am-goal-result strong{margin-right:6px;color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-goal-versions{max-height:240px;overflow:auto;overscroll-behavior:contain}
.am-goal-version,.am-goal-editor{display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle)}
.am-goal-version+.am-goal-version{margin-top:6px}
.am-goal-copy{white-space:pre-wrap}
.am-goal-warning{color:var(--am-warn)}
.am-goal-editor textarea.am-input{height:auto;resize:vertical;min-height:64px;padding:6px 9px;line-height:1.5;font:inherit}
.am-topo-charter-text{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);line-height:1.45;white-space:pre-wrap;word-break:break-word;padding:6px 8px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chips{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.am-topo-chip{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 7px;border-radius:var(--am-radius-pill);font-size:var(--am-text-xs);font-weight:500;background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chip[data-tone="warn"]{background:var(--am-warn-tint);color:var(--am-warn);border-color:color-mix(in srgb,var(--am-warn) 32%,transparent)}
.am-topo-chip[data-tone="danger"]{background:var(--am-danger-tint);color:var(--am-danger);border-color:color-mix(in srgb,var(--am-danger) 30%,transparent)}
.am-topo-chip[data-tone="ok"]{background:var(--am-ok-tint);color:var(--am-ok);border-color:color-mix(in srgb,var(--am-ok-dot) 28%,transparent)}
.am-topo-roster{display:flex;flex-direction:column;gap:5px;padding-top:8px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item{display:flex;align-items:flex-start;gap:8px;width:100%;padding:6px 8px;border-radius:var(--am-radius-sm);border:0.5px solid transparent;background:transparent;text-align:left;cursor:pointer;transition:background .12s,border-color .12s}
.am-topo-roster-item:hover{background:var(--am-fill-subtle);border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item[data-selected="true"]{background:var(--am-fill-strong);border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-topo-roster-item[data-proposed="true"]{border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.5));opacity:.85}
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
.am-topo-roster-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-topo-roster-scope{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-swarm-board{display:flex;flex-direction:column;gap:8px}
.am-post{padding:10px 12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 1px 3px rgba(0,0,0,.03);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:7px}
.am-post[data-kind="result"]{border-left:2.5px solid var(--am-ok-dot)}
.am-post[data-kind="question"]{border-left:2.5px solid var(--am-warn-dot)}
.am-post[data-kind="blocker"]{border-left:2.5px solid var(--am-danger-dot)}
.am-post[data-kind="brief"],.am-post[data-kind="directive"]{border-left:2.5px solid var(--am-accent)}
.am-post[data-urgent=true]{border-color:color-mix(in srgb,var(--am-danger) 50%,transparent);background:var(--am-danger-tint)}
.am-post[data-undelivered=true]{border-color:color-mix(in srgb,var(--am-danger) 42%,transparent)}
.am-post-delivery{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.am-delivery-pill{display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:var(--am-radius-pill);font-size:var(--am-text-2xs);font-weight:500}
.am-delivery-pill[data-tone="err"]{background:var(--am-danger-tint);color:var(--am-danger);border:0.5px solid color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-delivery-pill[data-tone="warn"]{background:var(--am-warn-tint);color:var(--am-warn);border:0.5px solid color-mix(in srgb,var(--am-warn) 35%,transparent)}
.am-timeline-bar{display:flex;align-items:center;gap:8px;padding:4px 8px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));flex:none}
.am-timeline-label{font-size:var(--am-text-xs);font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);white-space:nowrap}
.am-timeline-range{flex:1;min-width:80px;accent-color:var(--am-accent,#2563eb);cursor:pointer}
.am-post-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-post-head .am-arrow{opacity:.8;font-weight:600}
.am-post-seq{font-family:var(--am-font-code);font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#9ca3af)}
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
.am-post-kind{display:inline-flex;align-items:center;height:19px;padding:0 6px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-post-kind[data-kind="result"]{background:var(--am-ok-tint);color:var(--am-ok)}
.am-post-kind[data-kind="question"]{background:var(--am-warn-tint);color:var(--am-warn)}
.am-post-kind[data-kind="blocker"]{background:var(--am-danger-tint);color:var(--am-danger)}
.am-post-kind[data-kind="brief"],.am-post-kind[data-kind="directive"]{background:var(--am-accent-tint);color:var(--am-accent)}
.am-arrow{opacity:.55;font-size:var(--am-text-xs)}
.am-post-body{white-space:pre-wrap;word-break:break-word;line-height:1.55;color:var(--dsw-alias-label-primary,#111827)}
.am-post-summary{display:flex;flex-direction:column;gap:3px;line-height:1.5;color:var(--dsw-alias-label-primary,#111827)}
.am-post-summary-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-post-summary-text{color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.am-post-toggle{align-self:flex-start;border:0;background:transparent;padding:0;color:var(--am-accent);font-family:inherit;font-size:var(--am-text-xs);font-weight:500;cursor:pointer}
.am-post-toggle:hover{text-decoration:underline}
.am-post-reply{display:inline-flex;align-items:center;height:19px;padding:0 5px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));border-radius:var(--am-radius-pill);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:var(--am-font-code);font-size:var(--am-text-2xs);cursor:pointer;white-space:nowrap}
.am-post-reply:hover{color:var(--dsw-alias-label-primary,#111827);border-color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-post-review{display:inline-flex;align-items:center;height:19px;padding:0 6px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-post-review[data-action="pass"]{background:var(--am-ok-tint);color:var(--am-ok)}
.am-post-review[data-action="changes"]{background:var(--am-warn-tint);color:var(--am-warn)}
.am-post-review[data-action="submit"]{background:var(--am-accent-tint);color:var(--am-accent)}
.am-post-time{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#9ca3af);font-variant-numeric:tabular-nums;white-space:nowrap}
.am-post-hit{outline:2px solid var(--am-accent);outline-offset:1px}
.am-toolbar-count{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;font-variant-numeric:tabular-nums;line-height:1}

/* swarm composer bar, @Agent slot capsules & popover */
.am-swarm-strip{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-3);padding:7px 11px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));font-size:var(--am-text-sm);flex:none}
.am-swarm-strip-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0;flex-wrap:wrap}
.am-swarm-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:6px 14px 5px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-swarm-bar-right{margin-left:auto}
.am-slot-row{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2)}
.am-slot-chip{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 6px 0 7px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;max-width:100%}
.am-slot-chip[data-open="true"]{border-color:var(--dsw-alias-label-primary,#111827)}
.am-slot-btn{display:inline-flex;align-items:center;gap:5px;border:0;background:transparent;padding:0;color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.am-slot-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-slot-pop{position:absolute;left:12px;right:12px;bottom:calc(100% + 6px);z-index:45;padding:12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 14px 36px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:10px}
.am-slot-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--am-text-sm);font-weight:600}
.am-slot-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%}
.am-effort-pills{display:flex;flex-wrap:wrap;gap:4px}
.am-field-hint{font-size:var(--am-text-xs,11px);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-model-checks{display:flex;flex-direction:column;gap:4px;max-height:240px;overflow:auto;padding:2px 0}
.am-model-check{display:block;font-size:var(--am-text-sm)}
.am-menu-warn{color:var(--dsw-alias-state-warning,#b45309)}
.am-tool-btn[data-conflict] .am-menu-warn{margin-left:2px;font-weight:600}
.am-pop-section{padding:6px 8px;font-size:var(--am-text-xs);line-height:15px;font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}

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
.am-eff-toggle{margin-left:auto;align-self:center;border:0;border-radius:var(--am-radius-xs);padding:4px 6px;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);cursor:pointer;white-space:nowrap}
.am-eff-toggle::after{content:'';display:inline-block;vertical-align:3px;width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:0 2px 0 7px}
.am-eff-toggle:hover{background:var(--am-fill-subtle)}
.am-eff-toggle[aria-expanded=true]{background:var(--am-accent-tint);color:var(--am-accent)}
.am-eff-toggle[aria-expanded=true]::after{transform:rotate(225deg);vertical-align:0}
.am-eff{flex:0 1 auto;min-height:0;max-height:min(46vh,480px);overflow:auto;overscroll-behavior:contain;padding:0 10px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);font-size:var(--am-text-sm);line-height:1.55;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.am-eff-line,.am-eff-title{display:flex;align-items:center;justify-content:space-between;gap:6px}
.am-eff-line{padding:8px 0 4px}
.am-eff-title{margin-top:12px;padding:8px 0 4px;border-top:1px solid var(--am-fill-subtle);font-size:var(--am-text-md);font-weight:600}
.am-eff-note,.am-eff dt,.am-eff-line span,.am-eff-title span,.am-eff thead th,.am-eff small{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);font-weight:400}
.am-eff-warning{color:var(--am-warn)}
.am-eff-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:8px;margin:6px 0;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle)}
.am-eff dd{margin:0;font-size:var(--am-text-xl);font-weight:600}
.am-eff table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:inherit;color:inherit}
.am-eff th,.am-eff td{font-weight:400;text-align:right;padding:5px 2px;vertical-align:top}
.am-eff th:first-child{text-align:left;width:30%}
.am-eff th:nth-child(2){width:13%}
.am-eff tbody tr{border-top:1px solid var(--am-fill-subtle)}
.am-eff small{display:block}
.am-eff-track{height:4px;margin:4px 0 7px;border-radius:4px;background:var(--am-fill-subtle);overflow:hidden}
.am-eff-track>div{height:100%;background:var(--am-accent);border-radius:inherit}
.am-eff td .am-eff-track{height:3px;margin-bottom:0}
.am-eff td .am-eff-track>div{margin-left:auto}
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
.am-tag{display:inline-flex;align-items:center;padding:1px 6px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-code-wrap{position:relative;margin:0 0 8px}
.am-code-wrap pre{margin:0}
.am-code-copy{position:absolute;top:6px;right:6px;height:22px;padding:0 7px;border-radius:var(--am-radius-xs);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);cursor:pointer;opacity:.75;transition:opacity .12s}
.am-code-copy:hover{opacity:1;color:var(--dsw-alias-label-primary,#111827)}
/* #5 direct-manipulation work graph: green gate badge, in-place node cards, full-canvas reuse */
.am-gate-badge{display:inline-flex;align-items:center;height:18px;padding:0 7px;border-radius:var(--am-radius-pill);border:0.5px solid color-mix(in srgb,var(--am-ok-dot) 55%,transparent);background:var(--am-ok-tint);color:var(--am-ok);font-size:var(--am-text-2xs);font-weight:600;white-space:nowrap}
.am-tree-row[data-paused="true"]{border-style:dashed;border-color:color-mix(in srgb,var(--am-warn) 45%,transparent);background:var(--am-warn-tint)}
.am-line[data-kind="paused"]{color:var(--am-warn)}
.am-node-cards{display:flex;flex-direction:column;gap:6px}
/* #6 unified attention inbox: top-of-workbench triage bar + collapsible drawer */
.am-inbox{display:flex;flex-direction:column;gap:6px;flex:none;border:0.5px solid color-mix(in srgb,var(--am-warn) 42%,transparent);border-radius:var(--am-radius-md);background:var(--am-warn-tint);padding:6px 8px}
.am-inbox[data-empty="true"]{background:transparent;border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.2));padding:3px 8px;opacity:.75}
.am-inbox[data-empty="true"]:hover{opacity:1}
.am-inbox[data-empty="true"][data-open="false"] .am-inbox-chip[data-empty="true"]{display:none}
.am-inbox-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.am-inbox-toggle{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;border:0;background:transparent;padding:2px 0;color:var(--dsw-alias-label-primary,#111827);cursor:pointer;font:inherit;text-align:left}
.am-inbox-badge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:var(--am-radius-pill);background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-xs);font-weight:700}
.am-inbox-badge[data-empty="true"]{background:var(--am-fill-subtle);color:var(--dsw-alias-label-tertiary,#6b7280);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32))}
.am-inbox-title{font-size:var(--am-text-sm);font-weight:600}
.am-inbox-chip{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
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
.am-inbox-kind{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:var(--am-radius-xs);font-size:var(--am-text-2xs);font-weight:600;background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);white-space:nowrap}
.am-inbox-kind[data-tone="err"]{color:#b91c1c;background:rgba(185,28,28,.1)}
.am-inbox-kind[data-tone="warn"]{color:#b45309;background:rgba(180,83,9,.12)}
.am-inbox-kind[data-tone="ok"]{color:#15803d;background:rgba(21,128,61,.1)}
.am-inbox-requester,.am-inbox-time{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap}
.am-inbox-time{margin-left:auto}
.am-inbox-item-title{font-size:var(--am-text-sm);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-inbox-item-summary{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.am-inbox-actions{display:flex;flex-wrap:wrap;gap:4px}
.am-inbox-host-dot{width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-border-l2,rgba(128,128,128,.4));flex:none}
.am-workbench-full{height:auto;min-height:560px;max-height:calc(100vh - 180px)}
.am-workbench-full .am-dock-body{max-height:calc(100vh - 280px)}
.am-workbench-full-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(320px,1fr);gap:14px;flex:1;min-height:0;align-items:stretch}
.am-workbench-graph-col{display:flex;flex-direction:column;gap:10px;min-width:0;min-height:0}
.am-workbench-split{grid-template-columns:minmax(0,var(--am-split,57%)) 12px minmax(320px,1fr);column-gap:0}
.am-workbench-split .am-workbench-side-col{border-left:0;padding-left:2px}
.am-workbench-split .am-workbench-side-col>.am-dock-body>:last-child{margin-top:auto;position:sticky;bottom:0;z-index:1;padding-top:6px;background:var(--dsw-alias-bg-base,#fff)}
.am-workbench-splitter{position:relative;cursor:col-resize;touch-action:none;outline:none}
.am-workbench-splitter::after{content:'';position:absolute;top:0;bottom:0;left:50%;width:1px;transform:translateX(-50%);background:var(--dsw-alias-border-l2,rgba(128,128,128,.24));transition:background .12s,width .12s}
.am-workbench-splitter:hover::after,.am-workbench-splitter:focus-visible::after,.am-workbench-split[data-dragging="true"] .am-workbench-splitter::after{width:3px;background:var(--am-accent)}
.am-workbench-split[data-dragging="true"]{user-select:none;cursor:col-resize}
.am-workbench-side-col{display:flex;flex-direction:column;gap:10px;min-width:0;min-height:0;padding-left:14px;border-left:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24))}
@media (max-width:920px){.am-workbench-full-grid,.am-workbench-split{grid-template-columns:minmax(0,1fr)}.am-workbench-splitter{display:none}.am-workbench-side-col{padding-left:0;padding-top:10px;border-left:0;border-top:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24))}}
.am-scroll-wrap{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
.am-scroll-bottom{position:absolute;left:50%;bottom:10px;z-index:10;transform:translateX(-50%);display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.08);transition:transform .15s ease,background .15s ease}
.am-scroll-bottom:hover{transform:translateX(-50%) translateY(-1px);background:var(--am-fill-subtle)}
.am-typing{display:inline-flex;align-items:center;gap:7px;min-height:20px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);padding:0}
.am-typing-pulse{display:inline-block;width:9px;height:9px;flex:none;border-radius:var(--am-radius-pill);border:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.38));border-top-color:var(--dsw-alias-label-secondary,#4b5563);animation:am-spin .9s linear infinite}
.am-turn-status[data-waiting-approval="true"]{color:var(--am-warn);font-weight:600}
.am-turn-status-wait-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--am-warn);flex:none}
@media (prefers-reduced-motion:reduce){.am-turn,.am-turn-done,.am-turn-status{animation:none}.am-typing-pulse{animation-duration:2.6s}.am-send-spinner{animation-duration:2400ms}.am-stream-caret{animation:none;opacity:.65}.am-scroll-bottom{transition:none}}
@media (max-width:720px){.am-mesh{gap:var(--am-space-2)}.am-mesh-body{gap:18px;padding:4px 2px 8px}.am-msg.user{max-width:88%}.am-msg.assistant{column-gap:var(--am-space-3)}.am-turn{gap:var(--am-space-2)}}
@media (max-width:640px){.am-skill-row{flex-wrap:wrap;gap:4px 8px}.am-skill-name{flex:1 1 100%}.am-skill-desc{flex:1 1 100%}.am-skill-search-wrap{flex:1 1 100%}}
@container am-chat (max-width:480px){.am-msg.user{max-width:92%;padding:8px 12px;border-radius:14px 14px 5px 14px}.am-msg.assistant{grid-template-columns:minmax(0,1fr)}.am-msg.assistant .am-msg-face{display:none}.am-turn-status,.am-turn-done{margin-left:0}.am-turn-done{font-size:var(--am-text-2xs);gap:4px}.am-plan{max-height:min(20%,20dvh)}.am-mesh-body{scrollbar-gutter:auto}}
.am-mesh-body :is(.am-msg,.am-turn-status,.am-turn-done){overflow-wrap:anywhere;min-width:0}
.am-mesh-body :is(.am-md,.am-md-host) :is(pre,table){max-width:100%;overflow-x:auto}
.am-mesh-body :is(.am-md,.am-md-host) table{display:block}
@container am-composer (max-width:760px){.am-bar :is(.am-switch-label,.am-ws-label,.am-swarm-toggle-label,.am-switch .am-switch-caret,[data-role="ws-toggle"] .am-switch-caret){display:none}.am-bar :is(.am-switch,.am-swarm-toggle,[data-role="ws-toggle"]){width:28px;padding:0;justify-content:center}}
@container am-composer (max-width:560px){.am-bar{gap:6px;padding:0 var(--am-space-4) var(--am-space-3)}.am-bar .am-switch,.am-bar .am-tool-btn{padding:0 6px;gap:4px}.am-swarm-bar{padding:5px 12px 4px;gap:4px}}
@container am-composer (max-width:560px){
  .am-textarea{font-size:max(16px,var(--am-text-lg));max-height:min(22dvh,var(--dsh-composer-text-max-height,336px))}
  .am-bar > .am-ctrl-group:first-child{flex-wrap:wrap;row-gap:4px}
  .am-bar .am-switch-wrap{position:static}
  .am-bar [data-role="model-switch"]{flex:1 1 72px;min-width:min(72px,100%)}
  .am-bar :is(.am-menu,.am-cfg-card){box-sizing:border-box;left:0;right:0;margin-inline:auto;min-width:0;width:100%;max-height:45dvh;overflow:auto}
  .am-bar :is(.am-switch,.am-tool-btn,.am-swarm-toggle){min-height:32px}
}
@container am-composer (max-width:460px){.am-cfg-trigger-effort{display:none}}
@container am-composer (max-width:360px){.am-perm-label,.am-swarm-bar-count,.am-tool-btn[data-permission] .am-switch-caret{display:none}}
/* subscription quota cards and details */
.am-quota-card{display:flex;flex-direction:column;gap:6px;padding:7px 9px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));font-size:var(--am-text-xs)}
.am-quota-card[data-state="limited"]{border-color:color-mix(in srgb,var(--am-danger) 42%,transparent);background:var(--am-danger-tint)}
.am-quota-card[data-state="unauthenticated"]{border-color:color-mix(in srgb,var(--am-warn) 42%,transparent);background:var(--am-warn-tint)}
.am-quota-head{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.am-quota-head-left{display:flex;align-items:center;gap:5px;min-width:0;flex:1 1 auto;flex-wrap:wrap}
.am-quota-plan{display:inline-flex;align-items:center;padding:1px 7px;border-radius:var(--am-radius-pill);border:0.5px solid color-mix(in srgb,var(--am-accent) 32%,transparent);background:var(--am-accent-tint);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-2xs);font-weight:600;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.am-quota-time{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-quota-bars{display:flex;flex-direction:column;gap:5px}
.am-quota-row{display:grid;grid-template-columns:minmax(0,1fr) 54px auto;align-items:center;gap:6px}
.am-quota-row-label{color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-quota-bar{height:5px;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle);overflow:hidden}
.am-quota-bar.wide{width:100%;height:6px}
.am-quota-bar-fill{display:block;height:100%;border-radius:var(--am-radius-pill);background:var(--am-ok-dot);transition:width .18s ease}
.am-quota-bar-fill[data-tone="warn"]{background:var(--am-warn-dot)}
.am-quota-bar-fill[data-tone="err"]{background:var(--am-danger-dot)}
.am-quota-pct{font-variant-numeric:tabular-nums;font-weight:600;color:var(--am-ok);white-space:nowrap}
.am-quota-pct[data-tone="warn"]{color:var(--am-warn)}
.am-quota-pct[data-tone="err"]{color:var(--am-danger)}
.am-quota-note{font-size:var(--am-text-xs);line-height:1.45;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-quota-note[data-tone="warn"]{color:var(--am-warn)}
.am-quota-note[data-tone="err"]{color:var(--am-danger)}
.am-quota-credits{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-quota-detail{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-quota-detail-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.am-quota-detail-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.am-quota-detail-meta{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-quota-groups{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}
.am-quota-group{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-base,#fff)}
.am-quota-group-head{display:flex;flex-direction:column;gap:2px;font-size:var(--am-text-sm)}
.am-quota-group-desc{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280);line-height:1.4}
.am-quota-group-rows{display:flex;flex-direction:column;gap:8px}
.am-quota-detail-row{display:flex;flex-direction:column;gap:4px}
.am-quota-detail-row-top{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-quota-reset{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-handoff-card{display:flex;flex-direction:column;gap:4px;margin:0 var(--am-space-4);margin-top:8px;padding:7px 10px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));font-size:var(--am-text-xs)}
.am-handoff-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.am-handoff-meta{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;flex-wrap:wrap}
.am-handoff-badge{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:var(--am-radius-pill);background:var(--am-accent-tint);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-2xs);font-weight:600;white-space:nowrap}
.am-handoff-title{font-weight:600;color:var(--dsw-alias-label-primary,#111827);white-space:nowrap}
.am-handoff-mode{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:260px}
.am-handoff-actions{display:inline-flex;align-items:center;gap:4px;flex:none}
.am-handoff-preview{color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-handoff-card[data-host="true"]{flex-direction:row;align-items:center;align-self:flex-start;gap:var(--am-space-3);max-width:calc(100% - 28px);margin:2px 14px 0;padding:3px 12px 3px 3px;border-radius:var(--am-radius-pill);min-width:0}
.am-handoff-card[data-host="true"] > :last-child{flex:0 1 auto;min-width:0;overflow:hidden}
.am-handoff-face{display:inline-flex;align-items:center;justify-content:center;flex:none;width:26px;height:26px;border-radius:50%;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 0 0 0.5px var(--dsw-alias-border-l2,rgba(128,128,128,.22))}
.am-handoff-body{margin:4px 0 0;padding:8px;max-height:180px;overflow:auto;border-radius:var(--am-radius-xs);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-2xs);line-height:1.45;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-native-handoff{display:inline-flex;align-items:center;gap:4px;max-width:220px;height:24px;padding:0 2px 0 3px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);min-width:0}
.am-native-handoff .am-mascot{border-radius:50%;flex:none}
.am-native-handoff-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.am-native-handoff-short{display:none;white-space:nowrap}
.am-inline-tools[data-compact="true"] .am-native-handoff-label{display:none}
.am-inline-tools[data-compact="true"] .am-native-handoff-short{display:inline}
.am-agent-switch{display:flex;align-items:center;gap:8px;margin:6px 0;font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-agent-switch::before,.am-agent-switch::after{content:"";flex:1 1 24px;height:0;border-top:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32))}
.am-agent-switch > span{flex:0 1 auto;min-width:0;text-align:center;line-height:1.4}
.am-swarm-reuse-hint{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap}
`;
  return CSS + hostLayoutCss();
}
