/**
 * the settings page and the full-canvas board page.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { useMeshStore, useStoreRetention } from './store.js';
import { h, React } from './runtime.js';
import { ActiveSessionsSection, AgentRoster, GlobalDefaultsSection, SkillSyncSection } from './components/settings.js';
import { HostSection } from './components/host-settings.js';
import { ProjectSettingsSection } from './components/project-settings.js';
import { ProjectSkillCatalogSection } from './components/skill-board.js';
import { SwarmSection } from './components/swarm-section.js';
import { ToastStack } from './components/common.js';
import { ApprovalQueueRows } from './components/transcript.js';
import { StartupActivity } from './components/startup-activity.js';
import { tr } from './i18n/index.js';
import type { AmNode } from './ui-types.js';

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
    tab === 'defaults' ? h(React.Fragment, null, h(GlobalDefaultsSection), h(ProjectSettingsSection)) : null,
    tab === 'skills' ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null,
    tab === 'host' ? h(HostSection) : null,
  );
}


/** A tab only one host adds to the board (the standalone page's conversation reader). */
export interface BoardExtraTab {
  id: string;
  label: string;
  /** Inserted right after the swarm tab. */
  render: () => AmNode;
}

export interface BoardPageProps {
  extraTabs?: BoardExtraTab[];
  /** Shown at the right end of the title row (the standalone page's language switch). */
  headerEnd?: AmNode;
  /** Controlled tab, for hosts that keep it in the URL; otherwise the page keeps its own. */
  tab?: string;
  onTabChange?: (id: string) => void;
}

/**
 * One row of tabs, ordered by how often they are used: the swarm workbench (start, live swarms,
 * history) first, then the sessions it runs on, then configuration. Global defaults and host info
 * share one "settings" tab; DSH's own settings section still lists them apart.
 */
export function AgentMeshBoardPage(props: BoardPageProps = {}) {
  const { activeSessionCount, pendingApprovals, swarmsCount, startupActive, startupQueued } = useMeshStore((s) => ({
    activeSessionCount: s.sessions.reduce((n, v) => n + (v.session?.status !== 'closed' ? 1 : 0), 0),
    pendingApprovals: s.pendingApprovals,
    swarmsCount: s.swarms.length,
    startupActive: s.startup?.active || 0,
    startupQueued: s.startup?.waiting?.length ? s.startup.waiting.length + s.startup.omitted : 0,
  }));
  const [ownTab, setOwnTab] = React.useState('swarm');
  const extraTabs = props.extraTabs ?? [];
  const tab = props.tab ?? ownTab;
  const setTab = (id: string) => {
    setOwnTab(id);
    props.onTabChange?.(id);
  };
  const tabButton = (id: string, ...label: AmNode[]) => h(
    'button',
    { key: id, type: 'button', className: 'am-tab', 'data-tab': id, 'data-active': String(tab === id), onClick: () => setTab(id) },
    ...label,
  );
  const extra = extraTabs.find((entry) => entry.id === tab);

  return h(
    'div',
    { className: 'am-board-scroll am-root' },
    h(
      'div',
      { className: 'am-board', 'data-tab': tab },
      h(
        'div',
        { className: 'am-head-row' },
        h('h2', { className: 'am-h1' }, tr('host.panel')),
        props.headerEnd ?? null,
      ),
      h(ToastStack),
      pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: pendingApprovals }) : null,
      h(
        'div',
        { className: 'am-tabs' },
        tabButton('swarm', tr('settings.tabSwarm', { suffix: swarmsCount > 0 ? ` (${swarmsCount})` : '' })),
        ...extraTabs.map((entry) => tabButton(entry.id, entry.label)),
        tabButton(
          'sessions',
          tr('settings.tabActiveSessions', { count: activeSessionCount }),
          startupActive ? tr('settings.tabStartingSuffix', { count: startupActive }) : null,
          startupQueued ? tr('settings.tabQueuedSuffix', { count: startupQueued }) : null,
        ),
        tabButton('agents', tr('settings.tabAgents')),
        tabButton('skills', tr('settings.tabSkills')),
        tabButton('settings', tr('settings.tabSettings')),
      ),
      tab === 'swarm' ? h(SwarmSection) : null,
      extra ? extra.render() : null,
      tab === 'sessions' ? h(StartupActivity) : null,
      tab === 'sessions' ? h(ActiveSessionsSection) : null,
      tab === 'agents' ? h(AgentRoster, {}) : null,
      tab === 'skills' ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null,
      tab === 'settings' ? h(React.Fragment, null, h(GlobalDefaultsSection), h(ProjectSettingsSection), h(HostSection)) : null,
    ),
  );
}
