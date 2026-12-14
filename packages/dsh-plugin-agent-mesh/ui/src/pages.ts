/**
 * the settings page and the full-canvas board page.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { useMeshStore } from './store.js';
import { h, React } from './runtime.js';
import { ActiveSessionsSection, AgentRoster, GlobalDefaultsSection, SkillSyncSection } from './components/settings.js';
import { ProjectSkillCatalogSection } from './components/skill-board.js';
import { SwarmSection } from './components/swarm-workbench.js';
import { ErrorRow } from './components/common.js';
import { ApprovalQueueRows } from './components/transcript.js';
import { StartupActivity } from './components/startup-activity.js';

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
      h('p', { className: 'am-sub' }, '管理本机已安装的官方 Agent CLI、默认配置与 Skill 同步。'),
    ),
    h(ErrorRow),
    h(
      'div',
      { className: 'am-tabs' },
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'config'), onClick: () => setTab('config') },
        '智能体',
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'defaults'), onClick: () => setTab('defaults') },
        '全局默认',
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'skills'), onClick: () => setTab('skills') },
        '技能与同步',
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
          h('h2', { className: 'am-h1' }, 'Agent 协同'),
          h('p', { className: 'am-sub' }, '连接档案、默认模型与运行中的会话。'),
        ),
      ),
      h(ErrorRow),
      s.pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: s.pendingApprovals }) : null,
      h(
        'div',
        { className: 'am-tabs' },
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'agents'), onClick: () => setTab('agents') },
          '智能体',
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'sessions'), onClick: () => setTab('sessions') },
          `活跃会话 (${activeSessions.length})`,
          s.startup?.active ? ` · 启动 ${s.startup.active}` : null,
          s.startup?.waiting?.length ? ` · 排队 ${s.startup.waiting.length + s.startup.omitted}` : null,
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'swarm'), onClick: () => setTab('swarm') },
          `协同${s.swarms.length > 0 ? ` (${s.swarms.length})` : ''}`,
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'defaults'), onClick: () => setTab('defaults') },
          '全局默认',
        ),
        h(
          'button',
          { type: 'button', className: 'am-tab', 'data-active': String(tab === 'skills'), onClick: () => setTab('skills') },
          '技能与同步',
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
