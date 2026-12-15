/**
 * Host wiring: apply() registers styles, watches host lists and registers every slot.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmHostContext, AmHostListStore } from './ui-types.js';
import { injectedBetterSidebarSvc, injectedLayoutSvc, injectedSessionsSvc, injectedSidebarRightSvc, injectedUiWorkspaceSvc, injectedWorkspacesSvc, setAppCtx, setInjectedBetterSidebarSvc, setInjectedLayoutSvc, setInjectedSessionsSvc, setInjectedSidebarRightSvc, setInjectedUiWorkspaceSvc, setInjectedWorkspacesSvc } from './host.js';
import { hostDictionaries, NS, tr } from './i18n/index.js';
import { cssTemplate, RIGHT_TAB_ID } from './theme.js';
import { keepRowsVisible, pruneDeadBindings, resetTakeover, syncTakeover } from './actions.js';
import { store } from './store.js';
import { AgentMeshNavIcon } from './marks.js';
import { AgentMeshBoardPage, AgentMeshSettingsPage } from './pages.js';
import { WorkspaceRowLeading } from './components/settings.js';
import { ComposerAgentSwitch, RightPaneConversation, RightPaneTabTitle } from './components/conversation.js';
import { h } from './runtime.js';
export function applyAgentMesh(ctx: AmHostContext): void {
  setAppCtx(ctx);
  const t = ctx.locale.bind(NS);
  ctx.effect(
    () => ctx.locale.register(NS, hostDictionaries()),
    'agent-mesh: locale dictionaries',
  );
  // tr() reads the host language on every call; a switch only needs the panel to render again.
  ctx.effect(
    () => (typeof ctx.locale.subscribe === 'function' ? ctx.locale.subscribe(() => store.scheduleNotify()) : undefined),
    'agent-mesh: re-render on language switch',
  );

  ctx.effect(() => {
    if (typeof document === 'undefined') return undefined;
    const style = document.createElement('style');
    style.textContent = cssTemplate();
    document.head.appendChild(style);
    return () => style.remove();
  }, 'agent-mesh: native styles');

  ctx.effect(() => {
    syncTakeover();
    return () => resetTakeover();
  }, 'agent-mesh: composer takeover');

  // Watch DSH session list & workspace archive state so archived/deleted chats immediately release ACP sessions.
  const watchedLists = new Set<AmHostListStore>();
  const bindHostList = (listStore: AmHostListStore | null | undefined) => {
    if (!listStore?.subscribe || watchedLists.has(listStore)) return undefined;
    watchedLists.add(listStore);
    const onHostChange = () => {
      keepRowsVisible();
      pruneDeadBindings();
      store.scheduleNotify();
    };
    const unsub = listStore.subscribe(onHostChange);
    onHostChange();
    return () => {
      watchedLists.delete(listStore);
      if (typeof unsub === 'function') unsub();
    };
  };
  ctx.effect(
    () => bindHostList(ctx.get?.('sessions')?.list),
    'agent-mesh: direct sessions list watcher',
  );
  ctx.effect(
    () => bindHostList(ctx.get?.('workspaces')?.list),
    'agent-mesh: direct workspaces list watcher',
  );
  try {
    ctx.inject?.(['sessions'], (scope) => {
      const sessionsSvc = scope.get?.('sessions') || scope.sessions;
      scope.effect?.(() => {
        setInjectedSessionsSvc(sessionsSvc || null);
        const unbind = bindHostList(sessionsSvc?.list);
        return () => {
          if (injectedSessionsSvc === sessionsSvc) setInjectedSessionsSvc(null);
          unbind?.();
        };
      }, 'agent-mesh: sessions list watcher');
    });
    ctx.inject?.(['workspaces'], (scope) => {
      const wsSvc = scope.get?.('workspaces') || scope.workspaces;
      scope.effect?.(() => {
        setInjectedWorkspacesSvc(wsSvc || null);
        const unbind = bindHostList(wsSvc?.list);
        return () => {
          if (injectedWorkspacesSvc === wsSvc) setInjectedWorkspacesSvc(null);
          unbind?.();
        };
      }, 'agent-mesh: workspaces list watcher');
    });
    ctx.inject?.(['uiWorkspace'], (scope) => {
      const uiWsSvc = scope.get?.('uiWorkspace') || scope.uiWorkspace;
      scope.effect?.(() => {
        setInjectedUiWorkspaceSvc(uiWsSvc || null);
        return () => {
          if (injectedUiWorkspaceSvc === uiWsSvc) setInjectedUiWorkspaceSvc(null);
        };
      }, 'agent-mesh: uiWorkspace binding');
    });
    ctx.inject?.(['layout'], (scope) => {
      const layoutSvc = scope.get?.('layout') || scope.layout;
      scope.effect?.(() => {
        setInjectedLayoutSvc(layoutSvc || null);
        return () => {
          if (injectedLayoutSvc === layoutSvc) setInjectedLayoutSvc(null);
        };
      }, 'agent-mesh: layout binding');
    });
  } catch (error) {
    console.warn('[agent-mesh] host session watcher failed:', error);
  }

  // 1. Left sidebar menu + full-canvas board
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
  } catch (error) {
    console.warn('[agent-mesh] slot registration failed:', error);
  }

  // 2. Settings section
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
  } catch (error) {
    console.warn('[agent-mesh] slot registration failed:', error);
  }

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
  } catch (error) {
    console.warn('[agent-mesh] slot registration failed:', error);
  }

  // 4. The single agent switcher inside the resident composer tool row
  try {
    ctx.slots.inject('conversation.input.left', () =>
      ctx.slots.register(
        {
          name: 'conversation.input.left',
          id: 'agent-mesh-switch',
          order: 5,
          inject: (sessionId) => ({ sessionId }),
        },
        ComposerAgentSwitch,
      ),
    );
  } catch (error) {
    console.warn('[agent-mesh] slot registration failed:', error);
  }

  // 5. Right sidebar tab: dedicated Swarm dock
  try {
    ctx.inject?.(['sidebarRight'], (scope) => {
      const rightSvc = scope.get?.('sidebarRight') || scope.sidebarRight;
      scope.effect?.(() => {
        setInjectedSidebarRightSvc(rightSvc || null);
        return () => {
          if (injectedSidebarRightSvc === rightSvc) setInjectedSidebarRightSvc(null);
        };
      }, 'agent-mesh: sidebarRight binding');
    });
    ctx.inject?.(['sidebarRightTabs'], (scope) => {
      const tabs = scope.get?.('sidebarRightTabs');
      const registerTab = tabs?.register;
      if (!registerTab) return;
      scope.effect?.(
        () =>
          registerTab({
            id: RIGHT_TAB_ID,
            kind: RIGHT_TAB_ID,
            keepMounted: true,
            priority: 'extension',
            title: () => tr('swarm.boardTitle'),
          }),
        'agent-mesh: right sidebar tab type',
      );
    });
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
  } catch (error) {
    console.warn('[agent-mesh] slot registration failed:', error);
  }

  // 6. Optional Better Sidebar tab: Swarm dock in DSH right sidebar launcher
  try {
    ctx.inject?.(['betterSidebar'], (scope) => {
      const sidebar = scope.get?.('betterSidebar') || scope.betterSidebar;
      scope.effect?.(() => {
        setInjectedBetterSidebarSvc(sidebar || null);
        return () => {
          if (injectedBetterSidebarSvc === sidebar) setInjectedBetterSidebarSvc(null);
        };
      }, 'agent-mesh: betterSidebar binding');
      const registerTab = sidebar?.registerTab;
      if (!registerTab) return;
      scope.effect?.(
        () =>
          registerTab({
            id: 'agent-mesh',
            title: () => tr('swarm.boardTitle'),
            description: () => tr('swarm.boardDescription'),
            icon: (size) => h(AgentMeshNavIcon, { size }),
            order: 35,
            single: true,
            component: (tabProps) =>
              h(RightPaneConversation, {
                ctx,
                sessionId: tabProps?.scope?.sessionId || tabProps?.sessionId,
              }),
          }),
        'agent-mesh: betterSidebar tab',
      );
    });
  } catch (error) {
    console.warn('[agent-mesh] slot registration failed:', error);
  }
}
