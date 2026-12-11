window.__ModuleLoader__.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: () => {
    const module = { exports: {} };
    module.exports.inject = [];
    module.exports.apply = (ctx) => {
      const style = document.createElement('style');
      style.textContent = [
        '.agent-mesh-pill{position:fixed;z-index:85;top:12px;right:164px;display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 12px;border:1px solid #d1d5db;border-radius:999px;background:rgba(255,255,255,.94);color:#111827;font:600 12px Inter,system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(10px);box-shadow:0 2px 10px rgba(0,0,0,.08)}',
        'body[data-ds-dark-theme] .agent-mesh-pill{border-color:#334155;background:rgba(15,23,42,.92);color:#f1f5f9}',
        '.agent-mesh-pill:hover{transform:translateY(-1px)}',
        '.agent-mesh-pill .badge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#2563eb;color:#fff;font-size:11px;font-weight:700}',
        '.agent-mesh-pill .badge.warn{background:#d97706}',
        '.agent-mesh-overlay{position:fixed;z-index:110;inset:0;background:rgba(15,23,42,.45);backdrop-filter:blur(4px);padding:16px}',
        '.agent-mesh-overlay[hidden]{display:none}',
        '.agent-mesh-shell{width:100%;height:100%;border-radius:12px;overflow:hidden;border:1px solid #334155;background:#0b1120;box-shadow:0 24px 60px rgba(0,0,0,.35);display:flex;flex-direction:column}',
        '.agent-mesh-shell iframe{flex:1;width:100%;height:100%;border:0}',
      ].join('');
      document.head.append(style);

      const host = document.createElement('div');
      host.className = 'agent-mesh-host';
      host.innerHTML = [
        '<button type="button" class="agent-mesh-pill" aria-expanded="false">',
        '<span>Agent Mesh</span>',
        '<span class="badge" hidden>0</span>',
        '</button>',
        '<section class="agent-mesh-overlay" hidden>',
        '<div class="agent-mesh-shell">',
        '<iframe title="Agent Mesh 协同面板" src="/agent-mesh/"></iframe>',
        '</div>',
        '</section>',
      ].join('');
      document.body.append(host);

      const pill = host.querySelector('.agent-mesh-pill');
      const badge = host.querySelector('.badge');
      const overlay = host.querySelector('.agent-mesh-overlay');
      const frame = host.querySelector('iframe');

      const syncTheme = () => {
        const dark = document.body?.hasAttribute?.('data-ds-dark-theme') === true;
        frame.contentWindow?.postMessage(
          { source: 'dsh-agent-mesh', type: 'theme', dark },
          location.origin,
        );
      };

      const updateBadge = (sessionsCount, approvalsCount) => {
        if (approvalsCount > 0) {
          badge.textContent = String(approvalsCount);
          badge.classList.add('warn');
          badge.hidden = false;
        } else if (sessionsCount > 0) {
          badge.textContent = String(sessionsCount);
          badge.classList.remove('warn');
          badge.hidden = false;
        } else {
          badge.hidden = true;
        }
      };

      const refreshBadge = async () => {
        try {
          const res = await fetch('/agent-mesh/api/state');
          if (!res.ok) return;
          const data = await res.json();
          const active = Array.isArray(data.sessions)
            ? data.sessions.filter((s) => s.session?.status !== 'closed').length
            : 0;
          const pending = Array.isArray(data.pendingApprovals) ? data.pendingApprovals.length : 0;
          updateBadge(active, pending);
        } catch {
          // Ignore transient poll errors while server starts or reloads.
        }
      };

      const setOpen = (open) => {
        overlay.hidden = !open;
        pill.setAttribute('aria-expanded', String(open));
        if (open) syncTheme();
      };

      const onPillClick = () => setOpen(overlay.hidden);
      const onBackdropClick = (event) => {
        if (event.target === overlay) setOpen(false);
      };
      const onKeyDown = (event) => {
        if (event.key === 'Escape' && !overlay.hidden) setOpen(false);
      };
      const onMessage = (event) => {
        if (event.origin !== location.origin || event.data?.source !== 'dsh-agent-mesh') return;
        if (event.data.type === 'close') setOpen(false);
        if (event.data.type === 'counts') {
          updateBadge(Number(event.data.sessions || 0), Number(event.data.approvals || 0));
        }
      };
      const onFrameLoad = () => syncTheme();

      const themeObserver =
        typeof MutationObserver === 'undefined'
          ? null
          : new MutationObserver(() => syncTheme());
      if (themeObserver && document.body) {
        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ['data-ds-dark-theme'],
        });
      }

      pill.addEventListener('click', onPillClick);
      overlay.addEventListener('click', onBackdropClick);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('message', onMessage);
      frame.addEventListener('load', onFrameLoad);

      void refreshBadge();
      const pollTimer = window.setInterval(() => {
        void refreshBadge();
      }, 6000);

      const cleanup = () => {
        window.clearInterval(pollTimer);
        pill.removeEventListener('click', onPillClick);
        overlay.removeEventListener('click', onBackdropClick);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('message', onMessage);
        frame.removeEventListener('load', onFrameLoad);
        themeObserver?.disconnect();
        host.remove();
        style.remove();
      };

      if (typeof ctx?.effect === 'function') {
        ctx.effect(() => cleanup, 'agent-mesh: client panel');
      } else if (typeof ctx?.on === 'function') {
        ctx.on('dispose', cleanup);
      }
    };
    return module.exports;
  },
});
