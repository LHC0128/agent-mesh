window.__ModuleLoader__.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: (require) => {
    const module = { exports: {} };
    const React = require('react');

    const NS = 'settings.agentMesh';
    const zh = {
      nav: 'Agent Mesh',
      title: 'Agent Mesh（ACP 多 Agent 互联）',
    };
    const en = {
      nav: 'Agent Mesh',
      title: 'Agent Mesh (ACP Multi-Agent)',
    };

    function AgentMeshSettingsSection() {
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

      return React.createElement(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            height: 'calc(100vh - 110px)',
            minHeight: '640px',
          },
        },
        React.createElement('iframe', {
          ref: frameRef,
          title: 'Agent Mesh 设置与控制台',
          src: '/agent-mesh/?embedded=settings',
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

    module.exports.inject = ['slots', 'locale'];
    module.exports.apply = (ctx) => {
      const t = ctx.locale.bind(NS);
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'agent-mesh: settings dictionaries',
      );
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          {
            name: 'settings.section',
            id: 'agent-mesh',
            order: 18,
            label: () => t('nav'),
            locale: NS,
          },
          AgentMeshSettingsSection,
        ),
      );
    };

    return module.exports;
  },
});
