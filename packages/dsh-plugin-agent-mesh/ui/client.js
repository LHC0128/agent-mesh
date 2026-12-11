window.__ModuleLoader__.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: (require) => {
    const module = { exports: {} };
    const React = require('react');
    const h = React.createElement;

    const NS = 'agentMesh';
    const RIGHT_TAB_ID = 'agent-mesh-chat';

    const zh = {
      nav: 'Agent Mesh',
      panel: 'Agent 协同',
      newSession: '新建会话',
    };
    const en = {
      nav: 'Agent Mesh',
      panel: 'Agent Mesh',
      newSession: 'New Session',
    };

    const CSS = `
.am-root{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--dsw-alias-label-primary,#111827)}
.am-page{max-width:780px;padding:8px 0 36px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-board{max-width:880px;margin:0 auto;padding:28px 32px 48px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-head-row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.am-h1{margin:0;font-size:18px;font-weight:600;line-height:26px}
.am-sub{margin:4px 0 0;font-size:13px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-tabs{display:flex;gap:22px;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));margin-top:2px}
.am-tab{position:relative;border:0;background:transparent;padding:7px 1px 9px;font:500 13px/20px inherit;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer}
.am-tab:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-tab[data-active=true]{color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-tab[data-active=true]::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:2px 2px 0 0;background:var(--dsw-alias-label-primary,#111827)}
.am-group-title{margin:0 0 8px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-list{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:12px;overflow:hidden;background:var(--dsw-alias-bg-layer-1,transparent)}
.am-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-row:first-child{border-top:0}
.am-row-main{display:flex;align-items:center;gap:10px;min-width:0;flex:1}
.am-row-text{min-width:0;flex:1}
.am-row-title{display:flex;align-items:center;gap:6px;font-size:13.5px;font-weight:500;color:var(--dsw-alias-label-primary,#111827)}
.am-row-hint{font-size:12px;color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-row-actions{display:flex;align-items:center;gap:8px;flex:none}
.am-dot{width:7px;height:7px;border-radius:999px;display:inline-block;flex:none;background:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-dot.ok{background:#22c55e}
.am-dot.warn{background:#f59e0b}
.am-drawer{padding:10px 14px 12px 38px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.04));display:flex;flex-direction:column;gap:8px}
.am-drawer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px}
.am-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-input,.am-select{height:30px;padding:0 9px;border-radius:8px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,#111827);font:12.5px inherit;outline:none}
.am-input:focus,.am-select:focus{border-color:var(--dsw-alias-label-primary,#111827)}
.am-btn{height:28px;padding:0 11px;border-radius:8px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-primary,#111827);font:500 12px inherit;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
.am-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-btn:disabled{opacity:.45;cursor:not-allowed}
.am-btn.primary{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-btn.primary:hover:not(:disabled){opacity:.88;background:var(--dsw-alias-label-primary,#111827)}
.am-btn.tiny{height:24px;padding:0 8px;font-size:11.5px;border-radius:6px}
.am-btn.danger{color:#dc2626;border-color:rgba(220,38,38,.35)}
.am-switch{position:relative;width:32px;height:18px;border-radius:999px;border:0;background:var(--dsw-alias-border-l2,rgba(128,128,128,.35));cursor:pointer;padding:2px;transition:background .15s}
.am-switch[data-on=true]{background:var(--dsw-alias-label-primary,#111827)}
.am-switch-knob{display:block;width:14px;height:14px;border-radius:999px;background:var(--dsw-alias-bg-base,#fff);transition:transform .15s}
.am-switch[data-on=true] .am-switch-knob{transform:translateX(14px)}
.am-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280);word-break:break-all}
.am-footer-bar{display:flex;align-items:center;justify-content:flex-end;gap:10px}
.am-notice{font-size:12px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-row-logo{display:inline-flex;align-items:center;justify-content:center;margin-right:5px;flex:none;vertical-align:middle}

/* Whisper-quiet inline switcher when DSH default is active */
.am-dock{display:flex;flex-direction:column;gap:8px;width:100%;margin-bottom:4px}
.am-quiet-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 4px;min-height:24px}
.am-quiet-group{display:inline-flex;align-items:center;flex-wrap:wrap;gap:2px}
.am-quiet-btn{height:23px;padding:0 8px;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-tertiary,#6b7280);font:500 12px inherit;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:background .12s,color .12s}
.am-quiet-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-quiet-btn[data-active=true]{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-hero-inline{display:inline-flex;align-items:center;gap:2px;padding:2px 4px;border-radius:999px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:transparent}

/* Unified 20px-radius DSH-clone composer & transcript */
.am-transcript{max-height:300px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:4px 2px 6px}
.am-msg{font-size:13px;line-height:1.55;white-space:pre-wrap;word-break:break-word}
.am-msg.user{align-self:flex-end;max-width:84%;padding:8px 13px;border-radius:14px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,#111827)}
.am-msg.assistant{align-self:flex-start;max-width:96%;padding:2px 4px;color:var(--dsw-alias-label-primary,#111827)}
.am-msg.error{align-self:flex-start;font-size:12px;color:#dc2626;padding:4px 6px}
.am-thought-box{font-size:12px;color:var(--dsw-alias-label-tertiary,#6b7280);padding:2px 4px}
.am-thought-toggle{border:0;background:transparent;padding:0;color:var(--dsw-alias-label-tertiary,#6b7280);font:500 11.5px inherit;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.am-thought-body{margin-top:4px;padding:6px 10px;border-left:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));white-space:pre-wrap;font-size:11.5px}
.am-tool-line{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280);padding:1px 4px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}

.am-composer{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:20px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));padding:10px 12px 8px;display:flex;flex-direction:column;gap:8px;box-shadow:0 2px 12px rgba(0,0,0,.04)}
.am-composer-top{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-composer-id{display:inline-flex;align-items:center;gap:6px;font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);min-width:0}
.am-textarea{width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary,#111827);font:13.5px/1.5 inherit;resize:none;outline:none;min-height:42px;max-height:140px;padding:2px 4px}
.am-composer-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:2px}
.am-ctrl-group{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.am-ghost-select{height:26px;max-width:165px;padding:0 7px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font:500 11.5px inherit;cursor:pointer;outline:none}
.am-ghost-select:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-send-circle{width:30px;height:30px;border-radius:999px;border:0;background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none}
.am-send-circle:disabled{opacity:.3;cursor:not-allowed}

.am-approval-row{border:0.5px solid rgba(245,158,11,.55);border-radius:10px;padding:8px 10px;background:rgba(245,158,11,.06);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px}
.am-diff-box{margin:0;padding:10px 12px;border-radius:10px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04));font:11.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;max-height:180px;overflow:auto;white-space:pre-wrap}

/* Crossnode-style New Session Agent Modal */
.am-modal-backdrop{position:fixed;inset:0;z-index:220;background:rgba(15,23,42,.36);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px}
.am-modal{width:100%;max-width:440px;border-radius:16px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#ffffff);color:var(--dsw-alias-label-primary,#111827);box-shadow:0 24px 60px rgba(0,0,0,.22);padding:18px;display:flex;flex-direction:column;gap:14px}
.am-modal-head{display:flex;align-items:center;justify-content:space-between}
.am-modal-title{margin:0;font-size:15px;font-weight:600}
.am-modal-list{display:flex;flex-direction:column;gap:8px}
.am-modal-card{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 13px;border-radius:12px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));background:transparent;cursor:pointer;text-align:left;width:100%;color:inherit}
.am-modal-card:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.05))}
.am-modal-card[data-selected=true]{border:1px solid var(--dsw-alias-label-primary,#111827);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05))}
.am-radio{width:18px;height:18px;border-radius:999px;border:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.45));display:inline-flex;align-items:center;justify-content:center;flex:none}
.am-radio[data-selected=true]{border-color:var(--dsw-alias-label-primary,#111827);background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff)}
.am-modal-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:2px}
.am-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;user-select:none}

/* Right-pane independent conversation */
.am-rp{display:flex;flex-direction:column;height:100%;padding:12px 14px;gap:10px;box-sizing:border-box}
.am-rp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18))}
.am-rp-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:8px}
`;

    function AgentLogo(props) {
      const id = props.adapterId || 'dsh';
      const size = props.size || 15;
      if (id === 'qoder') {
        return h(
          'svg',
          { width: size, height: size, viewBox: '0 0 18 18', fill: 'none', 'aria-hidden': true },
          h('rect', { x: 1.5, y: 1.5, width: 15, height: 15, rx: 4.5, fill: '#10b981', fillOpacity: 0.14, stroke: '#10b981', strokeWidth: 1.2 }),
          h('circle', { cx: 8.5, cy: 8.5, r: 3.3, stroke: '#10b981', strokeWidth: 1.5 }),
          h('path', { d: 'M10.8 10.8L13.2 13.2', stroke: '#10b981', strokeWidth: 1.6, strokeLinecap: 'round' }),
        );
      }
      if (id === 'antigravity') {
        return h(
          'svg',
          { width: size, height: size, viewBox: '0 0 18 18', fill: 'none', 'aria-hidden': true },
          h('rect', { x: 1.5, y: 1.5, width: 15, height: 15, rx: 4.5, fill: '#0ea5e9', fillOpacity: 0.14, stroke: '#0ea5e9', strokeWidth: 1.2 }),
          h('path', { d: 'M9 4.2L13 13.2M9 4.2L5 13.2M6.3 10.6H11.7', stroke: '#0ea5e9', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        );
      }
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 18 18', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 1.5, y: 1.5, width: 15, height: 15, rx: 4.5, fill: '#6366f1', fillOpacity: 0.14, stroke: '#6366f1', strokeWidth: 1.2 }),
        h('circle', { cx: 9, cy: 5.3, r: 1.4, fill: '#6366f1' }),
        h('circle', { cx: 5.5, cy: 12, r: 1.4, fill: '#6366f1' }),
        h('circle', { cx: 12.5, cy: 12, r: 1.4, fill: '#6366f1' }),
        h('path', { d: 'M8.2 6.5L6.2 10.7M9.8 6.5L11.8 10.7M7 12H11', stroke: '#6366f1', strokeWidth: 1.2 }),
      );
    }

    function AgentMeshNavIcon(props) {
      const size = (props && props.size) || 16;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('circle', { cx: 8, cy: 3.2, r: 1.6 }),
        h('circle', { cx: 3.5, cy: 12.2, r: 1.6 }),
        h('circle', { cx: 12.5, cy: 12.2, r: 1.6 }),
        h('path', { d: 'M7 4.7L4.4 10.6M9 4.7l2.6 5.9M5.2 12.2h5.6' }),
      );
    }

    function displayAdapterName(id, title) {
      if (id === 'qoder') return 'Qoder CLI';
      if (id === 'antigravity') return 'Antigravity';
      if (id === 'dsh') return 'DeepSeek Harness';
      return title || id;
    }

    function extractCaps(adapter, liveSession) {
      const caps = liveSession
        ? {
            models: liveSession.models,
            modes: liveSession.modes,
            configOptions: liveSession.configOptions,
          }
        : adapter?.capabilities;

      if (!caps) return { models: null, efforts: null, modes: null };

      let models = null;
      const modelCfg = (caps.configOptions || []).find(
        (o) => o.category === 'model' || o.id === 'model',
      );
      if (modelCfg && Array.isArray(modelCfg.options) && modelCfg.options.length > 0) {
        models = {
          source: 'config',
          configId: modelCfg.id,
          currentId: String(modelCfg.currentValue || ''),
          options: modelCfg.options.map((o) => ({
            id: String(o.value),
            label: o.name || String(o.value),
          })),
        };
      } else if (caps.models?.availableModels?.length) {
        models = {
          source: 'models',
          currentId: caps.models.currentModelId || '',
          options: caps.models.availableModels.map((m) => ({
            id: m.modelId,
            label: m.name || m.modelId,
          })),
        };
      }

      let efforts = null;
      const effortCfg = (caps.configOptions || []).find(
        (o) => o.category === 'thought_level' || /reason|thought|effort/i.test(o.id),
      );
      if (effortCfg && Array.isArray(effortCfg.options) && effortCfg.options.length > 0) {
        efforts = {
          configId: effortCfg.id,
          label: effortCfg.name || '思考强度',
          currentId: String(effortCfg.currentValue || ''),
          options: effortCfg.options.map((o) => ({
            id: String(o.value),
            label: o.name || String(o.value),
          })),
        };
      }

      let modes = null;
      if (caps.modes?.availableModes?.length) {
        modes = {
          currentId: caps.modes.currentModeId || '',
          options: caps.modes.availableModes.map((m) => ({
            id: m.id,
            label: m.name || m.id,
          })),
        };
      }

      return { models, efforts, modes };
    }

    const store = {
      adapters: [],
      settings: null,
      sessions: [],
      pendingApprovals: [],
      bindings: {},
      skillsReport: null,
      activeTargetByKey: new Map(),
      workspaceModeByKey: new Map(),
      boundSessionByPair: new Map(),
      messagesByPair: new Map(),
      selectedModelByPair: new Map(),
      selectedEffortByPair: new Map(),
      selectedModeByPair: new Map(),
      busyPairs: new Set(),
      diffByPair: new Map(),
      probingIds: new Set(),
      autoProbedOnce: new Set(),
      modalOpen: false,
      modalContext: null,
      listeners: new Set(),
      refCount: 0,
      es: null,

      notify() {
        for (const fn of this.listeners) {
          try {
            fn();
          } catch {}
        }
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
          void this.refreshState();
          this.connectSse();
        }
      },

      release() {
        this.refCount = Math.max(0, this.refCount - 1);
        if (this.refCount === 0 && this.es) {
          this.es.close();
          this.es = null;
        }
      },

      applySnapshot(data) {
        this.adapters = data.adapters || [];
        this.settings = data.settings || this.settings;
        this.sessions = data.sessions || [];
        this.pendingApprovals = data.pendingApprovals || [];
        if (data.bindings) {
          this.bindings = data.bindings;
          for (const [dshId, b] of Object.entries(this.bindings)) {
            if (!this.activeTargetByKey.has(dshId) && b.adapterId) {
              this.activeTargetByKey.set(dshId, b.adapterId);
            }
            const pair = `${dshId}:${b.adapterId}`;
            if (b.acpSessionId && !this.boundSessionByPair.has(pair)) {
              const live = this.sessions.find((v) => v.session?.id === b.acpSessionId && v.session.status !== 'closed');
              if (live) this.boundSessionByPair.set(pair, b.acpSessionId);
            }
            if (Array.isArray(b.messages) && b.messages.length > 0 && !this.messagesByPair.has(pair)) {
              this.messagesByPair.set(pair, b.messages);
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
          }
        }
        this.notify();
      },

      async refreshState() {
        try {
          const res = await fetch('/agent-mesh/api/state');
          if (!res.ok) return;
          this.applySnapshot(await res.json());
        } catch {}
      },

      async refreshSkills(scope = 'global', projectDir = '') {
        try {
          const params = new URLSearchParams({ scope });
          if (projectDir) params.set('projectDir', projectDir);
          const res = await fetch(`/agent-mesh/api/skills/status?${params.toString()}`);
          if (!res.ok) return;
          this.skillsReport = await res.json();
          this.notify();
        } catch {}
      },

      async probeAdapter(adapterId, cwd = '') {
        if (this.probingIds.has(adapterId)) return null;
        this.probingIds.add(adapterId);
        this.notify();
        try {
          const res = await fetch(`/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(cwd ? { cwd } : {}),
          });
          const report = await res.json().catch(() => null);
          await this.refreshState();
          return report;
        } finally {
          this.probingIds.delete(adapterId);
          this.notify();
        }
      },

      ensureProbed(adapterId) {
        if (!adapterId || adapterId === 'dsh') return;
        const adapter = this.adapters.find((a) => a.id === adapterId);
        if (!adapter || !adapter.found || !adapter.enabled) return;
        if (adapter.capabilities || this.autoProbedOnce.has(adapterId)) return;
        this.autoProbedOnce.add(adapterId);
        void this.probeAdapter(adapterId);
      },

      connectSse() {
        if (typeof EventSource === 'undefined' || this.es) return;
        const es = new EventSource('/agent-mesh/api/events');
        this.es = es;
        es.onmessage = (msg) => {
          try {
            const ev = JSON.parse(msg.data);
            if (ev.type === 'snapshot') {
              this.applySnapshot(ev);
              return;
            }
            if (ev.type === 'bindings_updated') {
              this.bindings = ev.bindings || {};
              this.notify();
              return;
            }
            if (ev.type === 'approval_requested') {
              if (!this.pendingApprovals.some((a) => a.id === ev.approval.id)) {
                this.pendingApprovals = [...this.pendingApprovals, ev.approval];
                this.notify();
              }
              return;
            }
            if (ev.type === 'approval_resolved') {
              this.pendingApprovals = this.pendingApprovals.filter(
                (a) => a.id !== ev.approvalId,
              );
              this.notify();
              return;
            }
            if (ev.type === 'turn_event') {
              this.appendTurnEvent(ev.sessionId, ev.event);
              return;
            }
            if (
              ev.type === 'session_spawned' ||
              ev.type === 'session_status' ||
              ev.type === 'session_closed' ||
              ev.type === 'session_merged' ||
              ev.type === 'config_updated'
            ) {
              void this.refreshState();
            }
          } catch {}
        };
      },

      findPairByBoundSession(acpSessionId) {
        for (const [pair, sid] of this.boundSessionByPair.entries()) {
          if (sid === acpSessionId) return pair;
        }
        return null;
      },

      appendMessage(pair, item) {
        const list = this.messagesByPair.get(pair) || [];
        const last = list[list.length - 1];
        if (
          last &&
          (item.role === 'assistant' || item.role === 'thought') &&
          last.role === item.role &&
          last.streaming
        ) {
          const updated = [...list.slice(0, -1), { ...last, text: last.text + item.text }];
          this.messagesByPair.set(pair, updated);
        } else {
          const next = [...list, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...item }];
          if (next.length > 150) next.splice(0, next.length - 150);
          this.messagesByPair.set(pair, next);
        }
        this.notify();
      },

      appendTurnEvent(acpSessionId, te) {
        const pair = this.findPairByBoundSession(acpSessionId);
        if (!pair || !te) return;
        if (te.type === 'thought_delta') {
          this.appendMessage(pair, { role: 'thought', text: te.text, streaming: true });
        } else if (te.type === 'text_delta') {
          this.appendMessage(pair, { role: 'assistant', text: te.text, streaming: true });
        } else if (te.type === 'tool_call') {
          this.appendMessage(pair, {
            role: 'tool',
            text: `▸ ${te.title}`,
          });
        } else if (te.type === 'permission_requested') {
          this.appendMessage(pair, { role: 'tool', text: `⚠ 请求授权: ${te.title}` });
        }
      },

      getTarget(key) {
        return this.activeTargetByKey.get(key) || 'dsh';
      },

      setTarget(key, adapterId) {
        this.activeTargetByKey.set(key, adapterId);
        if (key !== '__hero__') {
          this.activeTargetByKey.set('__hero__', adapterId);
        }
        this.ensureProbed(adapterId);
        this.notify();
      },

      getWorkspaceMode(key) {
        return this.workspaceModeByKey.get(key) || this.settings?.defaultWorkspaceMode || 'inherit';
      },

      setWorkspaceMode(key, mode) {
        this.workspaceModeByKey.set(key, mode);
        this.notify();
      },

      openModal(context = null) {
        this.modalOpen = true;
        this.modalContext = context;
        this.notify();
      },

      closeModal() {
        this.modalOpen = false;
        this.modalContext = null;
        this.notify();
      },
    };

    function useMeshStore() {
      const [, setTick] = React.useState(0);
      React.useEffect(() => store.subscribe(() => setTick((n) => n + 1)), []);
      return store;
    }

    function resolveSessionCwd(ctx, sessionId) {
      try {
        const sessionsSvc = ctx.get?.('sessions');
        const snap = sessionsSvc?.list?.getSnapshot?.();
        const targetId = sessionId || snap?.current;
        if (targetId && snap?.byId?.[targetId]?.cwd) {
          return snap.byId[targetId].cwd;
        }
        const wsSvc = ctx.get?.('workspaces');
        const wsSnap = wsSvc?.list?.getSnapshot?.();
        if (targetId && Array.isArray(wsSnap?.items)) {
          const hit = wsSnap.items.find(
            (w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(targetId),
          );
          if (hit?.path) return hit.path;
        }
        if (Array.isArray(wsSnap?.items) && wsSnap.items[0]?.path) {
          return wsSnap.items[0].path;
        }
      } catch {}
      return store.settings?.defaultCwd || '';
    }

    async function persistBinding(dshSessionId, adapterId, extra) {
      if (!dshSessionId || dshSessionId === '__hero__') return;
      const pair = `${dshSessionId}:${adapterId}`;
      const msgs = (store.messagesByPair.get(pair) || []).map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
      }));
      try {
        await fetch(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            adapterId,
            messages: msgs,
            ...extra,
          }),
        });
      } catch {}
    }

    async function sendToExternalAgent(ctx, opts) {
      const { sessionKey, adapterId, prompt, cwd } = opts;
      const pair = `${sessionKey}:${adapterId}`;
      const boundSessionId = store.boundSessionByPair.get(pair);
      const wsMode = store.getWorkspaceMode(sessionKey);
      const adapter = store.adapters.find((a) => a.id === adapterId);
      const modelId = store.selectedModelByPair.get(pair) || adapter?.defaultModelId;
      const reasoningEffort =
        store.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort;
      const modeId = store.selectedModeByPair.get(pair) || adapter?.defaultModeId;

      if (store.busyPairs.has(pair)) return;
      store.busyPairs.add(pair);
      store.appendMessage(pair, { role: 'user', text: prompt });

      const firstTitle = prompt.replace(/\s+/g, ' ').trim().slice(0, 28) || displayAdapterName(adapterId);

      try {
        const res = await fetch('/agent-mesh/api/ask', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            adapterId,
            prompt,
            cwd: cwd || undefined,
            sessionId: boundSessionId || undefined,
            workspaceMode: boundSessionId ? undefined : wsMode,
            modelId: modelId || undefined,
            reasoningEffort: reasoningEffort || undefined,
            modeId: modeId || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        if (data.sessionId) {
          store.boundSessionByPair.set(pair, data.sessionId);
        }

        const list = store.messagesByPair.get(pair) || [];
        const hasStreamedReply = list.some((m) => m.role === 'assistant' && m.streaming);
        store.messagesByPair.set(
          pair,
          list.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
        );
        if (!hasStreamedReply && data.turn?.text) {
          store.appendMessage(pair, { role: 'assistant', text: data.turn.text });
        }

        if (sessionKey && sessionKey !== '__hero__') {
          const existingTitle = store.bindings[sessionKey]?.title;
          const title = existingTitle || firstTitle;
          await persistBinding(sessionKey, adapterId, {
            acpSessionId: data.sessionId,
            title,
            cwd: data.cwd || cwd || '',
            workspaceMode: data.workspaceMode || wsMode,
            modelId,
            reasoningEffort,
            modeId,
          });
          if (!existingTitle) {
            try {
              const sessSvc = ctx.get?.('sessions');
              const snap = sessSvc?.list?.getSnapshot?.();
              const cur = snap?.byId?.[sessionKey];
              if (cur && (cur.blank || !cur.title)) {
                void sessSvc.rename?.(sessionKey, title)?.catch?.(() => {});
              }
            } catch {}
          }
          try {
            const sr = ctx.get?.('sidebarRight');
            if (sr?.openTabIn && !boundSessionId) {
              sr.openTabIn(sessionKey, RIGHT_TAB_ID, { params: { dshSessionId: sessionKey } });
            }
          } catch {}
        }

        await store.refreshState();
      } catch (err) {
        store.appendMessage(pair, {
          role: 'error',
          text: err instanceof Error ? err.message : String(err),
        });
      } finally {
        store.busyPairs.delete(pair);
        store.notify();
      }
    }

    function ThoughtBlock(props) {
      const [open, setOpen] = React.useState(false);
      return h(
        'div',
        { className: 'am-thought-box' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-thought-toggle',
            onClick: () => setOpen((v) => !v),
          },
          open ? '▾ 收起思考过程' : '▸ 已思考',
        ),
        open ? h('div', { className: 'am-thought-body' }, props.text) : null,
      );
    }

    function TranscriptView(props) {
      const bottomRef = React.useRef(null);
      React.useEffect(() => {
        bottomRef.current?.scrollIntoView?.({ block: 'end' });
      }, [props.messages.length]);

      return h(
        'div',
        { className: props.className || 'am-transcript' },
        ...props.messages.map((m) => {
          if (m.role === 'thought') return h(ThoughtBlock, { key: m.id, text: m.text });
          if (m.role === 'tool') return h('div', { key: m.id, className: 'am-tool-line' }, m.text);
          return h('div', { key: m.id, className: `am-msg ${m.role}` }, m.text);
        }),
        h('div', { ref: bottomRef }),
      );
    }

    function UnifiedAcpComposer(props) {
      const { ctx, sessionKey, active, cwd, onSwitchAgent } = props;
      const s = useMeshStore();
      const [draft, setDraft] = React.useState('');
      const [diffOpen, setDiffOpen] = React.useState(false);

      const pair = `${sessionKey}:${active}`;
      const adapter = s.adapters.find((a) => a.id === active);
      const boundSessionId = s.boundSessionByPair.get(pair);
      const liveView = boundSessionId
        ? s.sessions.find((v) => v.session?.id === boundSessionId)
        : null;
      const caps = extractCaps(adapter, liveView?.session);
      const isProbing = s.probingIds.has(active);
      const wsMode = s.getWorkspaceMode(sessionKey);
      const busy = s.busyPairs.has(pair);
      const diffText = s.diffByPair.get(pair);

      const externalAgents = s.adapters.filter((a) => a.found && a.enabled);
      const currentModelId =
        s.selectedModelByPair.get(pair) ||
        adapter?.defaultModelId ||
        caps.models?.currentId ||
        '';
      const currentEffortId =
        s.selectedEffortByPair.get(pair) ||
        adapter?.defaultReasoningEffort ||
        caps.efforts?.currentId ||
        '';
      const currentModeId =
        s.selectedModeByPair.get(pair) ||
        adapter?.defaultModeId ||
        caps.modes?.currentId ||
        '';

      const handleModelChange = async (nextModel) => {
        s.selectedModelByPair.set(pair, nextModel);
        s.notify();
        if (boundSessionId) {
          await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/model`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ modelId: nextModel }),
          }).catch(() => {});
          await s.refreshState();
        }
      };

      const handleEffortChange = async (nextEffort) => {
        s.selectedEffortByPair.set(pair, nextEffort);
        s.notify();
        if (boundSessionId && caps.efforts?.configId) {
          await fetch(
            `/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/config-option`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ configId: caps.efforts.configId, value: nextEffort }),
            },
          ).catch(() => {});
          await s.refreshState();
        }
      };

      const handleModeChange = async (nextMode) => {
        s.selectedModeByPair.set(pair, nextMode);
        s.notify();
        if (boundSessionId) {
          await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/mode`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ modeId: nextMode }),
          }).catch(() => {});
          await s.refreshState();
        }
      };

      const submit = () => {
        const text = draft.trim();
        if (!text || busy) return;
        setDraft('');
        void sendToExternalAgent(ctx, { sessionKey, adapterId: active, prompt: text, cwd });
      };

      const cancelTurn = async () => {
        if (!boundSessionId) return;
        await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/cancel`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        }).catch(() => {});
      };

      const loadDiff = async () => {
        if (!boundSessionId) return;
        const res = await fetch(
          `/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/diff`,
        );
        const data = await res.json().catch(() => ({}));
        s.diffByPair.set(
          pair,
          res.ok
            ? `branch: ${data.branch || '(detached)'}\n${data.diffText || '(暂无代码变更)'}`
            : `Diff 失败: ${data.error || res.status}`,
        );
        setDiffOpen(true);
        s.notify();
      };

      const mergeWorktree = async (dryRun) => {
        if (!boundSessionId) return;
        const res = await fetch(
          `/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/merge`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ dryRun }),
          },
        );
        const data = await res.json().catch(() => ({}));
        s.appendMessage(pair, {
          role: 'tool',
          text: res.ok
            ? `${dryRun ? 'Dry-Run 预检' : '已合并'}: ${data.merged ? '成功' : data.message || JSON.stringify(data)}`
            : `合并失败: ${data.error || res.status}`,
        });
      };

      const openRightTab = () => {
        if (!sessionKey || sessionKey === '__hero__') return;
        try {
          ctx.get?.('sidebarRight')?.openTabIn?.(sessionKey, RIGHT_TAB_ID, {
            params: { dshSessionId: sessionKey },
          });
        } catch {}
      };

      return h(
        'div',
        { className: 'am-composer' },
        !props.hideTopLine
          ? h(
              'div',
              { className: 'am-composer-top' },
              h(
                'span',
                { className: 'am-composer-id' },
                h(AgentLogo, { adapterId: active, size: 14 }),
                h('span', null, displayAdapterName(active, adapter?.title)),
                liveView?.worktree
                  ? h('span', { className: 'am-notice' }, `· ${liveView.worktree.branch}`)
                  : cwd
                    ? h('span', { className: 'am-notice', title: cwd }, `· ${cwd}`)
                    : null,
              ),
              h(
                'div',
                { className: 'am-ctrl-group' },
                liveView?.worktree
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn tiny', onClick: () => void loadDiff() },
                      diffOpen ? '刷新 Diff' : 'Diff',
                    )
                  : null,
                liveView?.worktree
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn tiny', onClick: () => void mergeWorktree(true) },
                      '预检',
                    )
                  : null,
                liveView?.worktree
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn tiny primary', onClick: () => void mergeWorktree(false) },
                      '合并',
                    )
                  : null,
                sessionKey !== '__hero__' && !props.isRightPane
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn tiny', onClick: openRightTab },
                      '右侧独立对话',
                    )
                  : null,
                !props.isRightPane
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny',
                        onClick: () => onSwitchAgent('dsh'),
                      },
                      '切回 DSH',
                    )
                  : null,
              ),
            )
          : null,
        diffOpen && diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
        h('textarea', {
          className: 'am-textarea',
          rows: 2,
          value: draft,
          placeholder: `向 ${displayAdapterName(active, adapter?.title)} 发送消息（Enter 发送，Shift+Enter 换行）...`,
          onChange: (e) => setDraft(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          },
        }),
        h(
          'div',
          { className: 'am-composer-bar' },
          h(
            'div',
            { className: 'am-ctrl-group' },
            h(
              'select',
              {
                className: 'am-ghost-select',
                value: active,
                title: '切换 Agent',
                onChange: (e) => onSwitchAgent(e.target.value),
              },
              h('option', { value: 'dsh-native' }, 'DSH (默认)'),
              ...externalAgents.map((a) =>
                h('option', { key: a.id, value: a.id }, displayAdapterName(a.id, a.title)),
              ),
            ),
            caps.models && caps.models.options.length > 0
              ? h(
                  'select',
                  {
                    className: 'am-ghost-select',
                    value: currentModelId,
                    title: '模型选择',
                    onChange: (e) => void handleModelChange(e.target.value),
                  },
                  ...caps.models.options.map((m) =>
                    h('option', { key: m.id, value: m.id }, m.label),
                  ),
                )
              : isProbing
                ? h('span', { className: 'am-notice' }, '读取模型中…')
                : null,
            caps.efforts && caps.efforts.options.length > 0
              ? h(
                  'select',
                  {
                    className: 'am-ghost-select',
                    value: currentEffortId,
                    title: caps.efforts.label,
                    onChange: (e) => void handleEffortChange(e.target.value),
                  },
                  ...caps.efforts.options.map((o) =>
                    h('option', { key: o.id, value: o.id }, `思考: ${o.label}`),
                  ),
                )
              : null,
            caps.modes && caps.modes.options.length > 0
              ? h(
                  'select',
                  {
                    className: 'am-ghost-select',
                    value: currentModeId,
                    title: '运行模式',
                    onChange: (e) => void handleModeChange(e.target.value),
                  },
                  ...caps.modes.options.map((m) =>
                    h('option', { key: m.id, value: m.id }, `模式: ${m.label}`),
                  ),
                )
              : null,
            !boundSessionId
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-quiet-btn',
                    onClick: () =>
                      s.setWorkspaceMode(sessionKey, wsMode === 'worktree' ? 'inherit' : 'worktree'),
                  },
                  wsMode === 'worktree' ? '独立工作树' : '当前目录',
                )
              : null,
          ),
          busy
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'am-send-circle',
                  title: '停止',
                  onClick: () => void cancelTurn(),
                },
                '■',
              )
            : h(
                'button',
                {
                  type: 'button',
                  className: 'am-send-circle',
                  title: '发送',
                  disabled: !draft.trim(),
                  onClick: submit,
                },
                '↑',
              ),
        ),
      );
    }

    function ApprovalQueueRows(props) {
      const approvals = props.approvals || [];
      if (approvals.length === 0) return null;
      const decide = async (approvalId, payload) => {
        await fetch(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => {});
        await store.refreshState();
      };

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
        ...approvals.map((ap) =>
          h(
            'div',
            { key: ap.id, className: 'am-approval-row' },
            h(
              'span',
              null,
              h('strong', null, `${displayAdapterName(ap.adapterId)}`),
              ` 请求执行：${ap.title}`,
            ),
            h(
              'div',
              { className: 'am-ctrl-group' },
              ...(ap.options || []).map((opt) =>
                h(
                  'button',
                  {
                    key: opt.optionId,
                    type: 'button',
                    className: `am-btn tiny ${String(opt.kind).startsWith('allow') ? 'primary' : ''}`,
                    onClick: () => void decide(ap.id, { outcome: 'selected', optionId: opt.optionId }),
                  },
                  opt.name || opt.optionId,
                ),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny danger',
                  onClick: () => void decide(ap.id, { outcome: 'cancelled' }),
                },
                '取消',
              ),
            ),
          ),
        ),
      );
    }

    function NewAgentSessionModal(props) {
      const s = useMeshStore();
      if (!s.modalOpen) return null;

      const available = s.adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
      const [chosen, setChosen] = React.useState('qoder');
      const [worktree, setWorktree] = React.useState(
        s.settings?.defaultWorkspaceMode === 'worktree',
      );

      React.useEffect(() => {
        if (s.modalOpen) {
          if (available.some((a) => a.id === 'qoder')) setChosen('qoder');
          else if (available[0]) setChosen(available[0].id);
          else setChosen('dsh-native');
        }
      }, [s.modalOpen]);

      const options = [
        {
          id: 'dsh-native',
          title: 'DeepSeek Harness',
          subtitle: 'DSH 原生主控 · 当前环境',
        },
        ...available.map((a) => {
          const modelCount =
            a.capabilities?.models?.availableModels?.length ||
            (a.capabilities?.configOptions || []).find((o) => o.category === 'model' || o.id === 'model')?.options?.length;
          return {
            id: a.id,
            title: displayAdapterName(a.id, a.title),
            subtitle: modelCount ? `ACP v1 · 本机 · ${modelCount} 模型` : 'ACP v1 · 本机',
          };
        }),
      ];

      const handleCreate = async () => {
        const ctx = props.ctx;
        let targetSessionKey = s.modalContext?.sessionKey || '__hero__';
        const cwd = resolveSessionCwd(ctx, targetSessionKey === '__hero__' ? undefined : targetSessionKey);

        try {
          const sessionsSvc = ctx.get?.('sessions');
          const snap = sessionsSvc?.list?.getSnapshot?.();
          const cur = snap?.byId?.[targetSessionKey];
          if (sessionsSvc?.create && (!cur || !cur.blank)) {
            const newId = await sessionsSvc.create(cwd ? { cwd } : {});
            if (newId) {
              targetSessionKey = newId;
              sessionsSvc.open?.(newId);
            }
          }
        } catch {}

        const targetId = chosen === 'dsh-native' ? 'dsh' : chosen;
        s.setTarget(targetSessionKey, targetId);
        s.setWorkspaceMode(targetSessionKey, worktree ? 'worktree' : 'inherit');
        s.closeModal();
      };

      return h(
        'div',
        {
          className: 'am-modal-backdrop',
          onClick: (e) => {
            if (e.target === e.currentTarget) s.closeModal();
          },
        },
        h(
          'div',
          { className: 'am-modal am-root' },
          h(
            'div',
            { className: 'am-modal-head' },
            h('h3', { className: 'am-modal-title' }, '新建会话'),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                onClick: () => s.closeModal(),
              },
              '×',
            ),
          ),
          h(
            'div',
            { className: 'am-modal-list' },
            ...options.map((opt) => {
              const selected = chosen === opt.id;
              return h(
                'button',
                {
                  key: opt.id,
                  type: 'button',
                  className: 'am-modal-card',
                  'data-selected': String(selected),
                  onClick: () => setChosen(opt.id),
                },
                h(
                  'div',
                  { className: 'am-row-main' },
                  h(AgentLogo, { adapterId: opt.id === 'dsh-native' ? 'dsh' : opt.id, size: 24 }),
                  h(
                    'div',
                    { className: 'am-row-text' },
                    h('div', { className: 'am-row-title' }, opt.title),
                    h('div', { className: 'am-row-hint' }, opt.subtitle),
                  ),
                ),
                h('span', { className: 'am-radio', 'data-selected': String(selected) }, selected ? '✓' : ''),
              );
            }),
          ),
          h(
            'div',
            { className: 'am-modal-foot' },
            h(
              'label',
              { className: 'am-check' },
              h('input', {
                type: 'checkbox',
                checked: worktree,
                onChange: (e) => setWorktree(e.target.checked),
              }),
              '独立工作树',
            ),
            h(
              'div',
              { className: 'am-ctrl-group' },
              h(
                'button',
                { type: 'button', className: 'am-btn', onClick: () => s.closeModal() },
                '取消',
              ),
              h(
                'button',
                { type: 'button', className: 'am-btn primary', onClick: () => void handleCreate() },
                '+ 创建会话',
              ),
            ),
          ),
        ),
      );
    }

    function HeroAgentPicker(props) {
      const s = useMeshStore();
      const [curKey, setCurKey] = React.useState('__hero__');
      React.useEffect(() => {
        try {
          const svc = props.ctx.get?.('sessions');
          setCurKey(svc?.list?.getSnapshot?.()?.current || '__hero__');
          return svc?.list?.subscribe?.(() => {
            setCurKey(svc?.list?.getSnapshot?.()?.current || '__hero__');
          });
        } catch {}
      }, [props.ctx]);

      const active = s.getTarget(curKey);
      const external = s.adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
      if (external.length === 0) return null;

      return h(
        'div',
        { className: 'am-hero-inline am-root' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-quiet-btn',
            'data-active': String(active === 'dsh'),
            onClick: () => s.setTarget(curKey, 'dsh'),
          },
          'DSH',
        ),
        ...external.map((a) =>
          h(
            'button',
            {
              key: a.id,
              type: 'button',
              className: 'am-quiet-btn',
              'data-active': String(active === a.id),
              onClick: () => s.setTarget(curKey, a.id),
            },
            h(AgentLogo, { adapterId: a.id, size: 12 }),
            displayAdapterName(a.id, a.title),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-quiet-btn',
            onClick: () => s.openModal({ sessionKey: curKey }),
          },
          '新建…',
        ),
      );
    }

    function ComposerAgentDock(props) {
      const s = useMeshStore();
      const dockRef = React.useRef(null);
      const sessionKey = props.sessionId || '__hero__';
      const active = s.getTarget(sessionKey);
      const [showApprovals, setShowApprovals] = React.useState(false);

      // Hide DSH's own inputBar when an external ACP agent owns this composer (zero double input box!)
      React.useEffect(() => {
        const el = dockRef.current;
        if (!el) return;
        const sibling = el.nextElementSibling;
        if (!(sibling instanceof HTMLElement)) return;
        if (active !== 'dsh') {
          sibling.style.display = 'none';
          return () => {
            sibling.style.display = '';
          };
        }
        sibling.style.display = '';
      }, [active, props.sessionId]);

      React.useEffect(() => {
        if (active !== 'dsh') s.ensureProbed(active);
      }, [active]);

      const external = s.adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
      if (external.length === 0 && s.pendingApprovals.length === 0) {
        return h('div', { ref: dockRef, style: { display: 'none' } });
      }

      const cwd = props.resolveCwd ? props.resolveCwd() : '';
      const pair = `${sessionKey}:${active}`;
      const messages = s.messagesByPair.get(pair) || [];
      const boundSessionId = s.boundSessionByPair.get(pair);
      const relatedApprovals =
        active === 'dsh'
          ? s.pendingApprovals
          : s.pendingApprovals.filter(
              (a) => a.sessionId === boundSessionId || a.adapterId === active,
            );

      const handleSwitch = (val) => {
        if (val === 'dsh-native' || val === 'dsh') {
          s.setTarget(sessionKey, 'dsh');
        } else {
          s.setTarget(sessionKey, val);
        }
      };

      return h(
        'div',
        { ref: dockRef, className: 'am-dock am-root' },
        h(NewAgentSessionModal, { ctx: props.ctx }),
        active === 'dsh'
          ? h(
              'div',
              { className: 'am-quiet-bar' },
              h(
                'div',
                { className: 'am-quiet-group' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-quiet-btn',
                    'data-active': 'true',
                    onClick: () => handleSwitch('dsh'),
                  },
                  h(AgentLogo, { adapterId: 'dsh', size: 12 }),
                  'DSH',
                ),
                ...external.map((a) =>
                  h(
                    'button',
                    {
                      key: a.id,
                      type: 'button',
                      className: 'am-quiet-btn',
                      'data-active': 'false',
                      onClick: () => handleSwitch(a.id),
                    },
                    h(AgentLogo, { adapterId: a.id, size: 12 }),
                    displayAdapterName(a.id, a.title),
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-quiet-btn',
                    onClick: () => s.openModal({ sessionKey }),
                  },
                  '+ 新建',
                ),
              ),
              s.pendingApprovals.length > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-quiet-btn',
                      onClick: () => setShowApprovals((v) => !v),
                    },
                    h('span', { className: 'am-dot warn' }),
                    `${s.pendingApprovals.length} 项待审批`,
                  )
                : null,
            )
          : null,
        (active !== 'dsh' || showApprovals) && relatedApprovals.length > 0
          ? h(ApprovalQueueRows, { approvals: relatedApprovals })
          : null,
        active !== 'dsh' && messages.length > 0
          ? h(TranscriptView, { messages })
          : null,
        active !== 'dsh'
          ? h(UnifiedAcpComposer, {
              ctx: props.ctx,
              sessionKey,
              active,
              cwd,
              onSwitchAgent: handleSwitch,
            })
          : null,
      );
    }

    function WorkspaceRowLeading(props) {
      const s = useMeshStore();
      const binding = props.sessionId ? s.bindings[props.sessionId] : null;
      if (!binding?.adapterId) return null;
      return h(
        'span',
        {
          className: 'am-row-logo',
          title: `${displayAdapterName(binding.adapterId)} (ACP v1)`,
        },
        h(AgentLogo, { adapterId: binding.adapterId, size: 14 }),
      );
    }

    function RightPaneTabTitle(props) {
      const s = useMeshStore();
      const sid = props.sessionId || Object.keys(s.bindings)[0];
      const binding = sid ? s.bindings[sid] : null;
      return h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h(AgentLogo, { adapterId: binding?.adapterId || 'qoder', size: 13 }),
        h('span', null, binding?.title || 'Agent 对话'),
      );
    }

    function RightPaneConversation(props) {
      const s = useMeshStore();
      const sessionKey = props.sessionId || Object.keys(s.bindings)[0] || '__hero__';
      const binding = s.bindings[sessionKey];
      const active =
        binding?.adapterId ||
        (s.getTarget(sessionKey) !== 'dsh' ? s.getTarget(sessionKey) : 'qoder');
      const pair = `${sessionKey}:${active}`;
      const messages = s.messagesByPair.get(pair) || binding?.messages || [];
      const cwd = resolveSessionCwd(props.ctx, sessionKey === '__hero__' ? undefined : sessionKey);
      const relatedApprovals = s.pendingApprovals.filter(
        (a) => a.adapterId === active || a.sessionId === s.boundSessionByPair.get(pair),
      );

      return h(
        'div',
        { className: 'am-rp am-root' },
        h(
          'div',
          { className: 'am-rp-head' },
          h(
            'div',
            { className: 'am-row-title' },
            h(AgentLogo, { adapterId: active, size: 16 }),
            h('span', null, binding?.title || displayAdapterName(active)),
          ),
          h(
            'span',
            { className: 'am-notice' },
            'ACP v1 独立会话',
          ),
        ),
        relatedApprovals.length > 0
          ? h(ApprovalQueueRows, { approvals: relatedApprovals })
          : null,
        h(
          'div',
          { className: 'am-rp-body' },
          messages.length > 0
            ? h(TranscriptView, { messages, className: 'am-transcript' })
            : h(
                'div',
                { className: 'am-notice', style: { padding: '24px 8px', textAlign: 'center' } },
                `在下方直接与 ${displayAdapterName(active)} 对话，上下文独立保存。`,
              ),
        ),
        h(UnifiedAcpComposer, {
          ctx: props.ctx,
          sessionKey,
          active,
          cwd,
          isRightPane: true,
          onSwitchAgent: (val) => s.setTarget(sessionKey, val === 'dsh-native' ? 'dsh' : val),
        }),
      );
    }

    function AdaptersAndDefaultsSection() {
      const s = useMeshStore();
      const [expandedId, setExpandedId] = React.useState(null);
      const [draftSettings, setDraftSettings] = React.useState(null);
      const [saveMsg, setSaveMsg] = React.useState('');
      const [adapterDrafts, setAdapterDrafts] = React.useState({});

      React.useEffect(() => {
        if (s.settings && !draftSettings) {
          setDraftSettings(structuredClone(s.settings));
        }
      }, [s.settings]);

      const settings = draftSettings || s.settings || {
        defaultPermissionPolicy: 'ask_user',
        defaultWorkspaceMode: 'worktree',
        defaultCwd: '',
        defaultEnableCollabBoard: false,
        adapters: {},
      };

      const saveGlobal = async () => {
        setSaveMsg('保存中…');
        try {
          const res = await fetch('/agent-mesh/api/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(settings),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          setDraftSettings(structuredClone(data.settings));
          setSaveMsg('已保存');
          await s.refreshState();
          setTimeout(() => setSaveMsg(''), 2000);
        } catch (err) {
          setSaveMsg(`失败: ${err instanceof Error ? err.message : String(err)}`);
        }
      };

      const toggleAdapter = async (adapter, enabled) => {
        const nextAdapters = {
          ...(settings.adapters || {}),
          [adapter.id]: {
            ...(settings.adapters?.[adapter.id] || {}),
            enabled,
          },
        };
        const res = await fetch('/agent-mesh/api/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ adapters: nextAdapters }),
        });
        if (res.ok) {
          const data = await res.json();
          setDraftSettings(structuredClone(data.settings));
          await s.refreshState();
        }
      };

      const saveAdapterDetails = async (adapterId) => {
        const draft = adapterDrafts[adapterId] || {};
        const prev = settings.adapters?.[adapterId] || {};
        const nextAdapters = {
          ...(settings.adapters || {}),
          [adapterId]: {
            ...prev,
            ...draft,
          },
        };
        const res = await fetch('/agent-mesh/api/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ adapters: nextAdapters }),
        });
        if (res.ok) {
          const data = await res.json();
          setDraftSettings(structuredClone(data.settings));
          setSaveMsg(`已更新 ${displayAdapterName(adapterId)}`);
          await s.refreshState();
          setTimeout(() => setSaveMsg(''), 2000);
        }
      };

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '18px' } },
        h(
          'div',
          null,
          h('p', { className: 'am-group-title' }, '本机 Agent (ACP v1)'),
          h(
            'div',
            { className: 'am-list' },
            ...s.adapters.map((a) => {
              const isExpanded = expandedId === a.id;
              const isProbing = s.probingIds.has(a.id);
              const caps = extractCaps(a, null);
              const parts = ['ACP v1'];
              if (caps.models) parts.push(`${caps.models.options.length} 模型`);
              if (caps.modes) parts.push(`${caps.modes.options.length} 模式`);
              if (caps.efforts) parts.push('支持思考强度');
              if (!a.found) parts.push('未检测到');

              const curDraft = adapterDrafts[a.id] || {
                command: a.overriddenCommand || '',
                defaultModelId: a.defaultModelId || '',
                defaultReasoningEffort: a.defaultReasoningEffort || '',
              };

              return h(
                React.Fragment,
                { key: a.id },
                h(
                  'div',
                  { className: 'am-row' },
                  h(
                    'div',
                    { className: 'am-row-main' },
                    h('span', { className: `am-dot ${a.found && a.enabled ? 'ok' : ''}` }),
                    h(AgentLogo, { adapterId: a.id, size: 18 }),
                    h(
                      'div',
                      { className: 'am-row-text' },
                      h('div', { className: 'am-row-title' }, displayAdapterName(a.id, a.title)),
                      h('div', { className: 'am-row-hint' }, parts.join(' · ')),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'am-row-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny',
                        disabled: !a.found || !a.enabled || isProbing,
                        onClick: () => void s.probeAdapter(a.id),
                      },
                      isProbing ? '探测中…' : '探测',
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-switch',
                        'data-on': String(a.enabled !== false),
                        title: a.enabled !== false ? '已启用' : '已禁用',
                        onClick: () => void toggleAdapter(a, a.enabled === false),
                      },
                      h('span', { className: 'am-switch-knob' }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny',
                        onClick: () => setExpandedId(isExpanded ? null : a.id),
                      },
                      isExpanded ? '▴' : '▾',
                    ),
                  ),
                ),
                isExpanded
                  ? h(
                      'div',
                      { className: 'am-drawer' },
                      h('div', { className: 'am-mono' }, `${a.command} ${(a.args || []).join(' ')}`.trim()),
                      h(
                        'div',
                        { className: 'am-drawer-grid' },
                        h(
                          'label',
                          { className: 'am-field' },
                          '可执行文件覆盖（可选）',
                          h('input', {
                            className: 'am-input',
                            type: 'text',
                            placeholder: '留空自动发现',
                            value: curDraft.command,
                            onChange: (e) =>
                              setAdapterDrafts((prev) => ({
                                ...prev,
                                [a.id]: { ...curDraft, command: e.target.value },
                              })),
                          }),
                        ),
                        caps.models
                          ? h(
                              'label',
                              { className: 'am-field' },
                              '默认模型',
                              h(
                                'select',
                                {
                                  className: 'am-select',
                                  value: curDraft.defaultModelId,
                                  onChange: (e) =>
                                    setAdapterDrafts((prev) => ({
                                      ...prev,
                                      [a.id]: { ...curDraft, defaultModelId: e.target.value },
                                    })),
                                },
                                h('option', { value: '' }, '跟随 CLI 默认'),
                                ...caps.models.options.map((m) =>
                                  h('option', { key: m.id, value: m.id }, m.label),
                                ),
                              ),
                            )
                          : null,
                        caps.efforts
                          ? h(
                              'label',
                              { className: 'am-field' },
                              '默认思考强度',
                              h(
                                'select',
                                {
                                  className: 'am-select',
                                  value: curDraft.defaultReasoningEffort,
                                  onChange: (e) =>
                                    setAdapterDrafts((prev) => ({
                                      ...prev,
                                      [a.id]: { ...curDraft, defaultReasoningEffort: e.target.value },
                                    })),
                                },
                                h('option', { value: '' }, '跟随 CLI 默认'),
                                ...caps.efforts.options.map((o) =>
                                  h('option', { key: o.id, value: o.id }, o.label),
                                ),
                              ),
                            )
                          : null,
                      ),
                      h(
                        'div',
                        { className: 'am-footer-bar' },
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-btn tiny primary',
                            onClick: () => void saveAdapterDetails(a.id),
                          },
                          '应用',
                        ),
                      ),
                    )
                  : null,
              );
            }),
          ),
        ),
        h(
          'div',
          null,
          h('p', { className: 'am-group-title' }, '默认偏好'),
          h(
            'div',
            { className: 'am-list' },
            h(
              'div',
              { className: 'am-row' },
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-row-title' }, '工具执行审批策略'),
                h('div', { className: 'am-row-hint' }, '外部 Agent 请求修改文件或执行命令时的默认处理方式'),
              ),
              h(
                'select',
                {
                  className: 'am-select',
                  value: settings.defaultPermissionPolicy,
                  onChange: (e) =>
                    setDraftSettings({ ...settings, defaultPermissionPolicy: e.target.value }),
                },
                h('option', { value: 'ask_user' }, '人工审批 (推荐)'),
                h('option', { value: 'auto_allow' }, '自动允许'),
                h('option', { value: 'read_only' }, '仅允许只读'),
                h('option', { value: 'deny_all' }, '全部拒绝'),
              ),
            ),
            h(
              'div',
              { className: 'am-row' },
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-row-title' }, '默认工作区模式'),
                h('div', { className: 'am-row-hint' }, '并行任务推荐使用独立 Git Worktree 隔离改动'),
              ),
              h(
                'select',
                {
                  className: 'am-select',
                  value: settings.defaultWorkspaceMode,
                  onChange: (e) =>
                    setDraftSettings({ ...settings, defaultWorkspaceMode: e.target.value }),
                },
                h('option', { value: 'worktree' }, '独立工作树'),
                h('option', { value: 'inherit' }, '当前目录'),
              ),
            ),
            h(
              'div',
              { className: 'am-row' },
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-row-title' }, '默认工作目录'),
                h('div', { className: 'am-row-hint' }, '留空时自动跟随当前 DSH 对话所在项目目录'),
              ),
              h('input', {
                className: 'am-input',
                style: { width: '240px' },
                type: 'text',
                placeholder: '自动跟随当前项目',
                value: settings.defaultCwd,
                onChange: (e) => setDraftSettings({ ...settings, defaultCwd: e.target.value }),
              }),
            ),
            h(
              'div',
              { className: 'am-row' },
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-row-title' }, '默认挂载协作看板 MCP'),
                h('div', { className: 'am-row-hint' }, '多 Agent 并行时共享状态与接口契约'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-switch',
                  'data-on': String(Boolean(settings.defaultEnableCollabBoard)),
                  onClick: () =>
                    setDraftSettings({
                      ...settings,
                      defaultEnableCollabBoard: !settings.defaultEnableCollabBoard,
                    }),
                },
                h('span', { className: 'am-switch-knob' }),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'am-footer-bar' },
          saveMsg ? h('span', { className: 'am-notice' }, saveMsg) : null,
          h(
            'button',
            { type: 'button', className: 'am-btn primary', onClick: () => void saveGlobal() },
            '保存更改',
          ),
        ),
      );
    }

    function SkillSyncSection() {
      const s = useMeshStore();
      const [statusMsg, setStatusMsg] = React.useState('');

      React.useEffect(() => {
        if (!s.skillsReport) void s.refreshSkills('global');
      }, []);

      const runSync = async (dryRun) => {
        setStatusMsg(dryRun ? '预演中…' : '同步中…');
        try {
          const res = await fetch('/agent-mesh/api/skills/sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ scope: 'global', dryRun }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
          s.skillsReport = data.inspectionAfter;
          const count = (data.actions || []).filter(
            (a) => a.action === 'linked' || a.action === 'would_link',
          ).length;
          setStatusMsg(dryRun ? `预演完成：待同步 ${count} 项` : `同步完成：新建 ${count} 项链接`);
          s.notify();
        } catch (err) {
          setStatusMsg(`失败: ${err instanceof Error ? err.message : String(err)}`);
        }
      };

      const report = s.skillsReport;
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
        h(
          'div',
          { className: 'am-head-row' },
          h(
            'div',
            null,
            h('div', { className: 'am-row-title' }, '原生目录软链同步'),
            h(
              'div',
              { className: 'am-row-hint' },
              report
                ? `源目录：${report.sourceDir} · 发现 ${report.skills.length} 个 Skill`
                : '将 ~/.agents/skills 映射到各 CLI 原生目录',
            ),
          ),
          h(
            'div',
            { className: 'am-row-actions' },
            h(
              'button',
              { type: 'button', className: 'am-btn', onClick: () => void runSync(true) },
              '预演',
            ),
            h(
              'button',
              { type: 'button', className: 'am-btn primary', onClick: () => void runSync(false) },
              '同步软链',
            ),
          ),
        ),
        statusMsg ? h('div', { className: 'am-notice' }, statusMsg) : null,
        report
          ? h(
              'div',
              { className: 'am-list' },
              ...(report.targets || []).map((t) =>
                h(
                  'div',
                  { key: t.target.id, className: 'am-row' },
                  h(
                    'div',
                    { className: 'am-row-text' },
                    h('div', { className: 'am-row-title' }, t.target.label),
                    h('div', { className: 'am-row-hint' }, t.target.targetDir),
                  ),
                  h(
                    'span',
                    { className: 'am-notice' },
                    `已链 ${t.counts.linked} · 缺失 ${t.counts.missing} · 冲突 ${t.counts.conflict}`,
                  ),
                ),
              ),
            )
          : null,
      );
    }

    function AgentMeshSettingsPage() {
      useMeshStore();
      const [tab, setTab] = React.useState('config');

      return h(
        'div',
        { className: 'am-page am-root' },
        h(
          'div',
          null,
          h('h2', { className: 'am-h1' }, 'Agent Mesh'),
          h('p', { className: 'am-sub' }, '通过标准 ACP v1 连接本机官方 CLI，配置默认策略与原生 Skills 同步。'),
        ),
        h(
          'div',
          { className: 'am-tabs' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-tab',
              'data-active': String(tab === 'config'),
              onClick: () => setTab('config'),
            },
            '连接与偏好',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-tab',
              'data-active': String(tab === 'skills'),
              onClick: () => setTab('skills'),
            },
            'Skill 软链同步',
          ),
        ),
        tab === 'config' ? h(AdaptersAndDefaultsSection) : h(SkillSyncSection),
      );
    }

    function AgentMeshBoardPage(props) {
      const s = useMeshStore();
      const [tab, setTab] = React.useState('overview');
      const [selectedId, setSelectedId] = React.useState(null);
      const [diffText, setDiffText] = React.useState('');

      const activeSessions = s.sessions.filter((v) => v.session?.status !== 'closed');
      const selectedView =
        s.sessions.find((v) => v.session?.id === selectedId) || activeSessions[0] || null;

      const closeSession = async (view) => {
        await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(view.session.id)}/close`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            removeWorktree: Boolean(view.worktree),
            deleteBranch: Boolean(view.worktree),
            force: true,
          }),
        }).catch(() => {});
        await s.refreshState();
      };

      const loadDiff = async (sid) => {
        const res = await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(sid)}/diff`);
        const data = await res.json().catch(() => ({}));
        setDiffText(
          res.ok
            ? `branch: ${data.branch || '(detached)'}\n${data.diffText || '(暂无差异)'}`
            : `加载失败: ${data.error || res.status}`,
        );
      };

      const mergeSession = async (sid, dryRun) => {
        const res = await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(sid)}/merge`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ dryRun }),
        });
        const data = await res.json().catch(() => ({}));
        setDiffText(JSON.stringify(data, null, 2));
        await s.refreshState();
      };

      return h(
        'div',
        { className: 'am-board am-root' },
        h(NewAgentSessionModal, { ctx: props.ctx }),
        h(
          'div',
          { className: 'am-head-row' },
          h(
            'div',
            null,
            h('h2', { className: 'am-h1' }, 'Agent 协同'),
            h('p', { className: 'am-sub' }, '统一管理本机 ACP Agent 连接、活跃外部会话与 Worktree 合并。'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn primary',
              onClick: () => s.openModal(null),
            },
            '+ 新建会话',
          ),
        ),
        s.pendingApprovals.length > 0
          ? h(ApprovalQueueRows, { approvals: s.pendingApprovals })
          : null,
        h(
          'div',
          { className: 'am-tabs' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-tab',
              'data-active': String(tab === 'overview'),
              onClick: () => setTab('overview'),
            },
            '总览与配置',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-tab',
              'data-active': String(tab === 'sessions'),
              onClick: () => setTab('sessions'),
            },
            `活跃会话 (${activeSessions.length})`,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-tab',
              'data-active': String(tab === 'skills'),
              onClick: () => setTab('skills'),
            },
            'Skill 软链同步',
          ),
        ),
        tab === 'overview'
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '18px' } },
              activeSessions.length > 0
                ? h(
                    'div',
                    null,
                    h('p', { className: 'am-group-title' }, '运行中的外部会话'),
                    h(
                      'div',
                      { className: 'am-list' },
                      ...activeSessions.map((v) =>
                        h(
                          'div',
                          { key: v.session.id, className: 'am-row' },
                          h(
                            'div',
                            { className: 'am-row-main' },
                            h(AgentLogo, { adapterId: v.session.adapterId, size: 16 }),
                            h(
                              'div',
                              { className: 'am-row-text' },
                              h('div', { className: 'am-row-title' }, `${displayAdapterName(v.session.adapterId)} · ${v.session.status}`),
                              h('div', { className: 'am-row-hint' }, v.worktree ? v.worktree.branch : v.session.cwd),
                            ),
                          ),
                          h(
                            'div',
                            { className: 'am-row-actions' },
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'am-btn tiny',
                                onClick: () => {
                                  setSelectedId(v.session.id);
                                  setTab('sessions');
                                },
                              },
                              '详情',
                            ),
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'am-btn tiny',
                                onClick: () => void closeSession(v),
                              },
                              '关闭',
                            ),
                          ),
                        ),
                      ),
                    ),
                  )
                : null,
              h(AdaptersAndDefaultsSection),
            )
          : null,
        tab === 'sessions'
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
              activeSessions.length === 0
                ? h('div', { className: 'am-notice' }, '当前暂无运行中的外部 Agent 会话。点击右上角「+ 新建会话」或在输入框选择 Qoder / Antigravity 开始。')
                : h(
                    'div',
                    { className: 'am-list' },
                    ...activeSessions.map((v) =>
                      h(
                        'div',
                        { key: v.session.id, className: 'am-row' },
                        h(
                          'div',
                          { className: 'am-row-main' },
                          h(AgentLogo, { adapterId: v.session.adapterId, size: 16 }),
                          h(
                            'div',
                            { className: 'am-row-text' },
                            h('div', { className: 'am-row-title' }, `${displayAdapterName(v.session.adapterId)} · ${v.session.id.slice(0, 8)}`),
                            h('div', { className: 'am-row-hint' }, v.worktree ? `Worktree: ${v.worktree.branch}` : v.session.cwd),
                          ),
                        ),
                        h(
                          'div',
                          { className: 'am-row-actions' },
                          v.worktree
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'am-btn tiny',
                                  onClick: () => void loadDiff(v.session.id),
                                },
                                'Diff',
                              )
                            : null,
                          v.worktree
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'am-btn tiny',
                                  onClick: () => void mergeSession(v.session.id, true),
                                },
                                '预检',
                              )
                            : null,
                          v.worktree
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'am-btn tiny primary',
                                  onClick: () => void mergeSession(v.session.id, false),
                                },
                                '合并',
                              )
                            : null,
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'am-btn tiny',
                              onClick: () => void closeSession(v),
                            },
                            '关闭',
                          ),
                        ),
                      ),
                    ),
                  ),
              diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
            )
          : null,
        tab === 'skills' ? h(SkillSyncSection) : null,
      );
    }

    module.exports.inject = ['slots', 'locale'];
    module.exports.apply = (ctx) => {
      const t = ctx.locale.bind(NS);
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'agent-mesh: locale dictionaries',
      );

      ctx.effect(() => {
        if (typeof document === 'undefined') return;
        const style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, 'agent-mesh: native styles');

      // 1. Left sidebar menu + full-canvas Board
      try {
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'agent-mesh',
              order: 18,
              label: () => t('panel'),
              locale: NS,
            },
            AgentMeshNavIcon,
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'agent-mesh',
              locale: NS,
              inject: () => ({ ctx }),
            },
            AgentMeshBoardPage,
          ),
        );
      } catch {}

      // 2. Settings section (native React, zero iframe)
      try {
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'agent-mesh',
              order: 18,
              label: () => t('nav'),
              locale: NS,
            },
            AgentMeshSettingsPage,
          ),
        );
      } catch {}

      // 3. Workspace session row leading logo
      try {
        ctx.slots.inject('sidebar.session.row.leading', () =>
          ctx.slots.register(
            {
              name: 'sidebar.session.row.leading',
              id: 'agent-mesh-logo',
              order: 1,
              inject: (sessionId) => ({ sessionId }),
            },
            WorkspaceRowLeading,
          ),
        );
      } catch {}

      // 4. Independent Right Sidebar Conversation Tab
      try {
        const rightTabs = ctx.get?.('sidebarRightTabs');
        if (rightTabs?.register) {
          ctx.effect(
            () =>
              rightTabs.register({
                id: RIGHT_TAB_ID,
                kind: RIGHT_TAB_ID,
                patterns: [`agent-mesh://**`],
                priority: 'plugin',
                canOpen: () => true,
                title: () => 'Agent 对话',
              }),
            'agent-mesh: right sidebar tab type',
          );
        }
        ctx.slots.inject('sidebar.right.pane.tab.title', () =>
          ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab.title',
              key: RIGHT_TAB_ID,
              locale: NS,
              inject: (sessionId) => ({ sessionId }),
            },
            RightPaneTabTitle,
          ),
        );
        ctx.slots.inject('sidebar.right.pane.tab', () =>
          ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: RIGHT_TAB_ID,
              locale: NS,
              inject: (sessionId) => ({ ctx, sessionId }),
            },
            RightPaneConversation,
          ),
        );
      } catch {}

      // 5. New-session hero quick Agent picker
      try {
        ctx.slots.inject('conversation.hero.options', () =>
          ctx.slots.register(
            {
              name: 'conversation.hero.options',
              id: 'agent-mesh-picker',
              order: 20,
              locale: NS,
              inject: () => ({ ctx }),
            },
            HeroAgentPicker,
          ),
        );
      } catch {}

      // 6. Single unified composer dock
      try {
        ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.dock',
              id: 'agent-mesh-dock',
              order: 15,
              locale: NS,
              inject: (sessionId) => ({
                ctx,
                sessionId,
                resolveCwd: () => resolveSessionCwd(ctx, sessionId),
              }),
            },
            ComposerAgentDock,
          ),
        );
      } catch {}

      // 7. Optional Better Sidebar tab
      try {
        ctx.inject?.(['betterSidebar'], (scope) => {
          const sidebar = scope.get?.('betterSidebar');
          if (!sidebar?.registerTab) return;
          scope.effect?.(
            () =>
              sidebar.registerTab({
                id: 'agent-mesh',
                title: () => t('panel'),
                order: 35,
                single: true,
                component: () => h(AgentMeshBoardPage, { ctx }),
              }),
            'agent-mesh: betterSidebar tab',
          );
        });
      } catch {}
    };

    return module.exports;
  },
});
