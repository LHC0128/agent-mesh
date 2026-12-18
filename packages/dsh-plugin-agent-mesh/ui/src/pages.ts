/**
 * the settings page and the full-canvas board page.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { useMeshStore, useStoreRetention } from './store.js';
import { h, React } from './runtime.js';
import { ActiveSessionsSection, AgentRoster, GlobalDefaultsSection, SkillSyncSection } from './components/settings.js';
import { HostSection } from './components/host-settings.js';
import { ProjectSkillCatalogSection } from './components/skill-board.js';
import { SwarmSection } from './components/swarm-workbench.js';
import { ToastStack } from './components/common.js';
import { ApprovalQueueRows } from './components/transcript.js';
import { StartupActivity } from './components/startup-activity.js';
import { tr } from './i18n/index.js';

export function AgentMeshSettingsPage() {
  useStoreRetention();
  const [tab, setTab] = React.useState('config');

  return h(
    'div',
    { className: 'am-page am-root' },
    h(
      'div',
      null,
      h('h2', { className: 'am-h1' }, 'Agent Mesh'),
      h('p', { className: 'am-sub' }, tr('settings.pageSubtitle')),
    ),
    h(ToastStack),
    h(
      'div',
      { className: 'am-tabs' },
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'config'), onClick: () => setTab('config') },
        tr('settings.tabAgents'),
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'defaults'), onClick: () => setTab('defaults') },
        tr('settings.tabDefaults'),
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'skills'), onClick: () => setTab('skills') },
        tr('settings.tabSkills'),
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'host'), onClick: () => setTab('host') },
        tr('settings.tabHost'),
      ),
    ),
    tab === 'config' ? h(AgentRoster, {}) : null,
    tab === 'defaults' ? h(GlobalDefaultsSection) : null,
    tab === 'skills' ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null,
    tab === 'host' ? h(HostSection) : null,
  );
}


export function AgentMeshBoardPage() {
  const { activeSessionCount, pendingApprovals, swarmsCount, startupActive, startupQueued } = useMeshStore((s) => ({
    activeSessionCount: s.sessions.reduce((n, v) => n + (v.session?.status !== 'closed' ? 1 : 0), 0),
    pendingApprovals: s.pendingApprovals,
    swarmsCount: s.swarms.length,
    startupActive: s.startup?.active || 0,
    startupQueued: s.startup?.waiting?.length ? s.startup.waiting.length + s.startup.omitted : 0,
  }));
  const [tab, setTab] = React.useState('agents');

  return h(
    'div',
    { className: 'am-board-scroll am-root' },
    h(
      'div',
      { className: 'am-board' },
      h(
        'div',
        { className: 'am-head-row' },
        h('h2', { className: 'am-h1' }, tr('host.panel')),
      ),
      h(ToastStack),
      pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: pendingApprovals }) : null,
      h(
        'div',
        { className: 'am-tabs' },
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'agents'), onClick: () => setTab('agents') },
          tr('settings.tabAgents'),
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'sessions'), onClick: () => setTab('sessions') },
          tr('settings.tabActiveSessions', { count: activeSessionCount }),
          startupActive ? tr('settings.tabStartingSuffix', { count: startupActive }) : null,
          startupQueued ? tr('settings.tabQueuedSuffix', { count: startupQueued }) : null,
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'swarm'), onClick: () => setTab('swarm') },
          tr('settings.tabSwarm', { suffix: swarmsCount > 0 ? ` (${swarmsCount})` : '' }),
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'defaults'), onClick: () => setTab('defaults') },
          tr('settings.tabDefaults'),
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'skills'), onClick: () => setTab('skills') },
          tr('settings.tabSkills'),
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'host'), onClick: () => setTab('host') },
          tr('settings.tabHost'),
        ),
      ),
      tab === 'agents' ? h(AgentRoster, {}) : null,
      tab === 'sessions' ? h(StartupActivity) : null,
      tab === 'sessions' ? h(ActiveSessionsSection) : null,
      tab === 'swarm' ? h(SwarmSection) : null,
      tab === 'defaults' ? h(GlobalDefaultsSection) : null,
      tab === 'skills' ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null,
      tab === 'host' ? h(HostSection) : null,
    ),
  );
}
