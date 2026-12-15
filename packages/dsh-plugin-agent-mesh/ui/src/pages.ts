/**
 * the settings page and the full-canvas board page.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { useMeshStore } from './store.js';
import { h, React } from './runtime.js';
import { ActiveSessionsSection, AgentRoster, GlobalDefaultsSection, SkillSyncSection } from './components/settings.js';
import { ProjectSkillCatalogSection } from './components/skill-board.js';
import { SwarmSection } from './components/swarm-workbench.js';
import { ToastStack } from './components/common.js';
import { ApprovalQueueRows } from './components/transcript.js';
import { StartupActivity } from './components/startup-activity.js';
import { tr } from './i18n/index.js';

export function AgentMeshSettingsPage() {
  useMeshStore();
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
    ),
    tab === 'config' ? h(AgentRoster, {}) : null,
    tab === 'defaults' ? h(GlobalDefaultsSection) : null,
    tab === 'skills' ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null,
  );
}


export function AgentMeshBoardPage() {
  const s = useMeshStore();
  const [tab, setTab] = React.useState('agents');
  const activeSessions = s.sessions.filter((v) => v.session?.status !== 'closed');

  return h(
    'div',
    { className: 'am-board-scroll am-root' },
    h(
      'div',
      { className: 'am-board' },
      h(
        'div',
        { className: 'am-head-row' },
        h(
          'div',
          null,
          h('h2', { className: 'am-h1' }, tr('host.panel')),
          h('p', { className: 'am-sub' }, tr('settings.boardSubtitle')),
        ),
      ),
      h(ToastStack),
      s.pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: s.pendingApprovals }) : null,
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
          tr('settings.tabActiveSessions', { count: activeSessions.length }),
          s.startup?.active ? tr('settings.tabStartingSuffix', { count: s.startup.active }) : null,
          s.startup?.waiting?.length ? tr('settings.tabQueuedSuffix', { count: s.startup.waiting.length + s.startup.omitted }) : null,
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'swarm'), onClick: () => setTab('swarm') },
          tr('settings.tabSwarm', { suffix: s.swarms.length > 0 ? ` (${s.swarms.length})` : '' }),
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
      ),
      tab === 'agents' ? h(AgentRoster, {}) : null,
      tab === 'sessions' ? h(StartupActivity) : null,
      tab === 'sessions' ? h(ActiveSessionsSection) : null,
      tab === 'swarm' ? h(SwarmSection) : null,
      tab === 'defaults' ? h(GlobalDefaultsSection) : null,
      tab === 'skills' ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null,
    ),
  );
}
