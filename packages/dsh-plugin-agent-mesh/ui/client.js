window.__ModuleLoader__.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: (require) => {
    const module = { exports: {} };
    const React = require('react');
    const h = React.createElement;

    const NS = 'agentMesh';
    const zh = {
      nav: 'Agent Mesh',
      panel: 'Agent 协同',
      dshDefault: 'DSH (默认)',
    };
    const en = {
      nav: 'Agent Mesh',
      panel: 'Agent Mesh',
      dshDefault: 'DSH (Default)',
    };

    const CSS = `
.am-dock{display:flex;flex-direction:column;gap:8px;width:100%;margin-bottom:6px;font-family:Inter,system-ui,-apple-system,sans-serif}
.am-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:5px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));border-radius:10px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06))}
.am-pills{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.am-label{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary,#888);margin-right:2px}
.am-pill{height:24px;padding:0 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-secondary,#666);font:600 11.5px inherit;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all .12s ease}
.am-pill:hover{color:var(--dsw-alias-label-primary,#111);border-color:var(--dsw-alias-border-l3,#999)}
.am-pill[data-active=true]{background:var(--dsw-alias-state-business-primary,#2563eb);border-color:transparent;color:#fff}
.am-pill-warn{background:#f59e0b;border-color:transparent;color:#111}
.am-meta{font-size:11px;color:var(--dsw-alias-label-tertiary,#888);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-hero-wrap{display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06))}
.am-chat{border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));border-radius:12px;background:var(--dsw-alias-bg-layer-1,rgba(15,23,42,.04));padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.am-chat-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px}
.am-chat-title{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary,#111)}
.am-badge{font-size:10.5px;padding:1px 7px;border-radius:999px;background:rgba(37,99,235,.15);color:#2563eb;font-weight:600}
.am-actions{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.am-btn{height:24px;padding:0 9px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:transparent;color:var(--dsw-alias-label-primary,#111);font:600 11px inherit;cursor:pointer}
.am-btn:disabled{opacity:.45;cursor:not-allowed}
.am-btn.primary{background:#2563eb;border-color:transparent;color:#fff}
.am-btn.danger{background:#dc2626;border-color:transparent;color:#fff}
.am-approvals{display:flex;flex-direction:column;gap:6px}
.am-approval{border:1px solid #f59e0b;border-radius:8px;padding:7px 9px;background:rgba(245,158,11,.1);display:flex;flex-direction:column;gap:5px;font-size:12px}
.am-stream{max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding:6px 8px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04))}
.am-msg{font-size:12px;line-height:1.45;white-space:pre-wrap;word-break:break-word;padding:5px 8px;border-radius:7px}
.am-msg.user{align-self:flex-end;max-width:86%;background:rgba(37,99,235,.14);color:var(--dsw-alias-label-primary,#111)}
.am-msg.assistant{align-self:flex-start;max-width:94%;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111)}
.am-msg.thought{font-size:11px;color:var(--dsw-alias-label-tertiary,#888);padding:2px 6px}
.am-msg.tool{font-size:11px;color:#d97706;padding:2px 6px;font-family:ui-monospace,Consolas,monospace}
.am-msg.error{font-size:11.5px;color:#ef4444;padding:4px 6px}
.am-compose{display:flex;gap:6px;align-items:flex-end}
.am-input{flex:1;min-height:36px;max-height:110px;padding:7px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,#111);font:12.5px/1.4 inherit;resize:vertical}
.am-diff{max-height:140px;overflow:auto;padding:7px 9px;border-radius:8px;background:#0f172a;color:#e2e8f0;font:11px/1.4 ui-monospace,Consolas,monospace;white-space:pre-wrap}
`;

    function AgentMeshIcon(props) {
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
        h('circle', { cx: 8, cy: 3.2, r: 1.7 }),
        h('circle', { cx: 3.5, cy: 12.2, r: 1.7 }),
        h('circle', { cx: 12.5, cy: 12.2, r: 1.7 }),
        h('path', { d: 'M7 4.7L4.4 10.6M9 4.7l2.6 5.9M5.2 12.2h5.6' }),
      );
    }

    function shortAdapterName(id, title) {
      if (id === 'qoder') return 'Qoder';
      if (id === 'antigravity') return 'Antigravity';
      if (id === 'dsh') return 'DSH ACP';
      return title || id;
    }

    const store = {
      adapters: [],
      settings: null,
      sessions: [],
      pendingApprovals: [],
      activeTargetByKey: new Map(),
      workspaceModeByKey: new Map(),
      boundSessionByPair: new Map(),
      messagesByPair: new Map(),
      busyPairs: new Set(),
      diffByPair: new Map(),
      listeners: new Set(),
      refCount: 0,
      es: null,
      loaded: false,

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

      async refreshState() {
        try {
          const res = await fetch('/agent-mesh/api/state');
          if (!res.ok) return;
          const data = await res.json();
          this.adapters = data.adapters || [];
          this.settings = data.settings || this.settings;
          this.sessions = data.sessions || [];
          this.pendingApprovals = data.pendingApprovals || [];
          this.loaded = true;
          this.notify();
        } catch {}
      },

      connectSse() {
        if (typeof EventSource === 'undefined' || this.es) return;
        const es = new EventSource('/agent-mesh/api/events');
        this.es = es;
        es.onmessage = (msg) => {
          try {
            const ev = JSON.parse(msg.data);
            if (ev.type === 'snapshot') {
              this.adapters = ev.adapters || [];
              this.settings = ev.settings || this.settings;
              this.sessions = ev.sessions || [];
              this.pendingApprovals = ev.pendingApprovals || [];
              this.loaded = true;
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
          const next = [...list, { id: `${Date.now()}-${Math.random()}`, ...item }];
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
            text: `▸ ${te.title} (${te.status || 'running'})`,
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
        this.notify();
      },

      getWorkspaceMode(key) {
        return this.workspaceModeByKey.get(key) || 'inherit';
      },

      setWorkspaceMode(key, mode) {
        this.workspaceModeByKey.set(key, mode);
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

    function EmbeddedFrame(props) {
      const frameRef = React.useRef(null);
      const syncTheme = React.useCallback(() => {
        const win = frameRef.current && frameRef.current.contentWindow;
        if (!win) return;
        const dark = document.body?.hasAttribute?.('data-ds-dark-theme') === true;
        win.postMessage({ source: 'dsh-agent-mesh', type: 'theme', dark }, location.origin);
      }, []);

      React.useEffect(() => {
        syncTheme();
        if (typeof MutationObserver === 'undefined' || !document.body) return;
        const observer = new MutationObserver(() => syncTheme());
        observer.observe(document.body, {
          attributes: true,
          attributeFilter: ['data-ds-dark-theme'],
        });
        return () => observer.disconnect();
      }, [syncTheme]);

      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            height: props.height || 'calc(100vh - 110px)',
            minHeight: '620px',
          },
        },
        h('iframe', {
          ref: frameRef,
          title: props.title || 'Agent Mesh',
          src: props.src,
          onLoad: syncTheme,
          style: {
            flex: 1,
            width: '100%',
            height: '100%',
            border: '1px solid var(--dsw-alias-border-l2, #334155)',
            borderRadius: '10px',
            background: 'transparent',
          },
        }),
      );
    }

    function AgentMeshSettingsPage() {
      return h(EmbeddedFrame, {
        title: 'Agent Mesh 设置',
        src: '/agent-mesh/?mode=settings',
      });
    }

    function AgentMeshBoardPage() {
      return h(EmbeddedFrame, {
        title: 'Agent Mesh 协同看板',
        src: '/agent-mesh/?mode=board',
        height: 'calc(100vh - 36px)',
      });
    }

    function useCurrentSessionKey(ctx) {
      const [key, setKey] = React.useState(() => {
        try {
          return ctx.get?.('sessions')?.list?.getSnapshot?.()?.current || '__hero__';
        } catch {
          return '__hero__';
        }
      });
      React.useEffect(() => {
        try {
          const svc = ctx.get?.('sessions');
          if (!svc?.list?.subscribe) return;
          return svc.list.subscribe(() => {
            const cur = svc.list.getSnapshot?.()?.current || '__hero__';
            setKey(cur);
          });
        } catch {}
      }, [ctx]);
      return key;
    }

    function HeroAgentPicker(props) {
      const s = useMeshStore();
      const sessionKey = useCurrentSessionKey(props.ctx);
      const active = s.getTarget(sessionKey);
      const external = s.adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
      if (external.length === 0) return null;

      return h(
        'div',
        { className: 'am-hero-wrap' },
        h('span', { className: 'am-label' }, 'Agent'),
        h(
          'button',
          {
            type: 'button',
            className: 'am-pill',
            'data-active': String(active === 'dsh'),
            onClick: () => s.setTarget(sessionKey, 'dsh'),
          },
          'DSH',
        ),
        ...external.map((a) =>
          h(
            'button',
            {
              key: a.id,
              type: 'button',
              className: 'am-pill',
              'data-active': String(active === a.id),
              onClick: () => s.setTarget(sessionKey, a.id),
            },
            shortAdapterName(a.id, a.title),
          ),
        ),
      );
    }

    function ComposerAgentDock(props) {
      const s = useMeshStore();
      const sessionKey = props.sessionId || '__hero__';
      const active = s.getTarget(sessionKey);
      const [draft, setDraft] = React.useState('');
      const [showApprovals, setShowApprovals] = React.useState(false);

      const available = s.adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
      const externalDsh = s.adapters.find((a) => a.id === 'dsh' && a.found && a.enabled);
      const pills = externalDsh ? [...available, externalDsh] : available;

      if (pills.length === 0 && s.pendingApprovals.length === 0) {
        return null;
      }

      const cwd = props.resolveCwd ? props.resolveCwd() : '';
      const pair = `${sessionKey}:${active}`;
      const boundSessionId = s.boundSessionByPair.get(pair);
      const boundView = boundSessionId
        ? s.sessions.find((item) => item.session?.id === boundSessionId)
        : null;
      const wsMode = s.getWorkspaceMode(sessionKey);
      const messages = s.messagesByPair.get(pair) || [];
      const busy = s.busyPairs.has(pair);
      const diffText = s.diffByPair.get(pair);

      const relatedApprovals =
        active === 'dsh'
          ? s.pendingApprovals
          : s.pendingApprovals.filter(
              (a) => a.sessionId === boundSessionId || a.adapterId === active,
            );

      const handleAsk = async () => {
        const text = draft.trim();
        if (!text || busy) return;
        setDraft('');
        s.busyPairs.add(pair);
        s.appendMessage(pair, { role: 'user', text });

        try {
          const res = await fetch('/agent-mesh/api/ask', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              adapterId: active,
              prompt: text,
              cwd: cwd || undefined,
              sessionId: boundSessionId || undefined,
              workspaceMode: boundSessionId ? undefined : wsMode,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error || `HTTP ${res.status}`);
          }
          if (data.sessionId) {
            s.boundSessionByPair.set(pair, data.sessionId);
          }
          const list = s.messagesByPair.get(pair) || [];
          const hasStreamedReply = list.some((m) => m.role === 'assistant' && m.streaming);
          s.messagesByPair.set(
            pair,
            list.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
          );
          if (!hasStreamedReply && data.turn?.text) {
            s.appendMessage(pair, { role: 'assistant', text: data.turn.text });
          }
          await s.refreshState();
        } catch (err) {
          s.appendMessage(pair, {
            role: 'error',
            text: `发送失败: ${err instanceof Error ? err.message : String(err)}`,
          });
        } finally {
          s.busyPairs.delete(pair);
          s.notify();
        }
      };

      const decideApproval = async (approvalId, payload) => {
        try {
          await fetch(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          });
          await s.refreshState();
        } catch {}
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
            ? `branch=${data.branch || '(detached)'} clean=${data.clean}\n${data.diffText || '(无代码变更)'}`
            : `Diff 失败: ${data.error || res.status}`,
        );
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
            ? `${dryRun ? '[Dry-Run]' : '[已合并]'} ${JSON.stringify(data)}`
            : `合并失败: ${data.error || res.status}`,
        });
      };

      const resetSession = async () => {
        if (boundSessionId) {
          await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/close`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              removeWorktree: Boolean(boundView?.worktree),
              deleteBranch: Boolean(boundView?.worktree),
              force: true,
            }),
          }).catch(() => {});
        }
        s.boundSessionByPair.delete(pair);
        s.messagesByPair.delete(pair);
        s.diffByPair.delete(pair);
        s.notify();
      };

      return h(
        'div',
        { className: 'am-dock' },
        h(
          'div',
          { className: 'am-bar' },
          h(
            'div',
            { className: 'am-pills' },
            h('span', { className: 'am-label' }, 'Agent:'),
            h(
              'button',
              {
                type: 'button',
                className: 'am-pill',
                'data-active': String(active === 'dsh'),
                onClick: () => s.setTarget(sessionKey, 'dsh'),
              },
              'DSH (默认)',
            ),
            ...pills.map((a) =>
              h(
                'button',
                {
                  key: a.id,
                  type: 'button',
                  className: 'am-pill',
                  'data-active': String(active === a.id),
                  onClick: () => s.setTarget(sessionKey, a.id),
                },
                shortAdapterName(a.id, a.title),
              ),
            ),
            s.pendingApprovals.length > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-pill am-pill-warn',
                    onClick: () => setShowApprovals((v) => !v),
                  },
                  `⚠ ${s.pendingApprovals.length} 待审批`,
                )
              : null,
          ),
          active !== 'dsh'
            ? h('span', { className: 'am-meta', title: cwd }, cwd ? `目录: ${cwd}` : '使用默认目录')
            : null,
        ),
        (active !== 'dsh' || showApprovals) && relatedApprovals.length > 0
          ? h(
              'div',
              { className: 'am-approvals' },
              ...relatedApprovals.map((ap) =>
                h(
                  'div',
                  { key: ap.id, className: 'am-approval' },
                  h('strong', null, `${ap.adapterId}: ${ap.title}`),
                  h(
                    'div',
                    { className: 'am-actions' },
                    ...(ap.options || []).map((opt) =>
                      h(
                        'button',
                        {
                          key: opt.optionId,
                          type: 'button',
                          className: `am-btn ${String(opt.kind).startsWith('allow') ? 'primary' : ''}`,
                          onClick: () =>
                            decideApproval(ap.id, {
                              outcome: 'selected',
                              optionId: opt.optionId,
                            }),
                        },
                        opt.name || opt.optionId,
                      ),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn danger',
                        onClick: () => decideApproval(ap.id, { outcome: 'cancelled' }),
                      },
                      '取消',
                    ),
                  ),
                ),
              ),
            )
          : null,
        active !== 'dsh'
          ? h(
              'div',
              { className: 'am-chat' },
              h(
                'div',
                { className: 'am-chat-head' },
                h(
                  'div',
                  { className: 'am-chat-title' },
                  h('span', null, `直连 ${shortAdapterName(active, active)}`),
                  h('span', { className: 'am-badge' }, 'ACP v1'),
                  boundView?.worktree
                    ? h('span', { className: 'am-badge' }, boundView.worktree.branch)
                    : null,
                ),
                h(
                  'div',
                  { className: 'am-actions' },
                  !boundSessionId
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn',
                          onClick: () =>
                            s.setWorkspaceMode(
                              sessionKey,
                              wsMode === 'worktree' ? 'inherit' : 'worktree',
                            ),
                        },
                        wsMode === 'worktree' ? '模式: 独立 Worktree' : '模式: 当前目录',
                      )
                    : null,
                  boundView?.worktree
                    ? h(
                        'button',
                        { type: 'button', className: 'am-btn', onClick: () => void loadDiff() },
                        'Diff',
                      )
                    : null,
                  boundView?.worktree
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn',
                          onClick: () => void mergeWorktree(true),
                        },
                        'Dry-Run',
                      )
                    : null,
                  boundView?.worktree
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn primary',
                          onClick: () => void mergeWorktree(false),
                        },
                        '合并',
                      )
                    : null,
                  boundSessionId
                    ? h(
                        'button',
                        { type: 'button', className: 'am-btn', onClick: () => void resetSession() },
                        '重置会话',
                      )
                    : null,
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn',
                      onClick: () => s.setTarget(sessionKey, 'dsh'),
                    },
                    '切回 DSH',
                  ),
                ),
              ),
              messages.length > 0
                ? h(
                    'div',
                    { className: 'am-stream' },
                    ...messages.map((m) =>
                      h('div', { key: m.id, className: `am-msg ${m.role}` }, m.text),
                    ),
                  )
                : null,
              diffText ? h('pre', { className: 'am-diff' }, diffText) : null,
              h(
                'div',
                { className: 'am-compose' },
                h('textarea', {
                  className: 'am-input',
                  rows: 2,
                  value: draft,
                  placeholder: `直接向 ${shortAdapterName(active, active)} 发消息（Enter 发送，Shift+Enter 换行）...`,
                  onChange: (e) => setDraft(e.target.value),
                  onKeyDown: (e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleAsk();
                    }
                  },
                }),
                busy
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn danger', onClick: () => void cancelTurn() },
                      '中断',
                    )
                  : h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn primary',
                        disabled: !draft.trim(),
                        onClick: () => void handleAsk(),
                      },
                      '发送',
                    ),
              ),
            )
          : null,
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
      }, 'agent-mesh: inline dock styles');

      // 1. Left sidebar entry + main board page (same look & feel as Settings + live overview)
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
            AgentMeshIcon,
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'agent-mesh',
              locale: NS,
            },
            AgentMeshBoardPage,
          ),
        );
      } catch {}

      // 2. Settings section (configuration & skill sync only)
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

      // 3. New-session hero quick Agent picker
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

      // 4. In-conversation composer dock (switcher bar + inline ACP chat)
      try {
        ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.dock',
              id: 'agent-mesh-dock',
              order: 15,
              locale: NS,
              inject: (sessionId) => ({
                sessionId,
                resolveCwd: () => resolveSessionCwd(ctx, sessionId),
              }),
            },
            ComposerAgentDock,
          ),
        );
      } catch {}

      // 5. Optional Better Sidebar tab when dsh-better-sidebar is installed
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
                component: AgentMeshBoardPage,
              }),
            'agent-mesh: betterSidebar tab',
          );
        });
      } catch {}
    };

    return module.exports;
  },
});
