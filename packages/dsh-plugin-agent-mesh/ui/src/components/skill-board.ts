/**
 * Member-view skill board for the swarm dock: one card per agent, listing what that CLI can
 * actually use right now (confirmed / expected / scan-only) plus a per-skill 'align' action.
 *
 * Read-only against the catalog: the only mutation it triggers is the explicit refresh button,
 * which calls the same POST the composer's status row calls.
 */
import { h, React } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { getSessionsService, getWorkspacesService } from '../host.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { shorten } from './common.js';
import {
  ensureSkillCatalog,
  readSkillCatalog,
  refreshSkillCatalog,
  skillCatalogStatusNode,
  skillInvokeText,
  skillTagStyle,
  SKILL_CONFIDENCE_LABELS,
  SKILL_SCOPE_LABELS,
  SKILL_SCOPE_STYLE,
} from '../skill-catalog-state.js';
import type { AmSkillCatalogSkill } from '../skill-catalog-state.js';
import type { SwarmMemberRecord } from '../contracts.js';
import type { AmNode } from '../ui-types.js';
import { tr } from '../i18n/index.js';
import { tagLabel } from '../host-ui.js';


const CONFIDENCE_RANK: Record<string, number> = { confirmed: 0, expected: 1, 'scan-only': 2 };


const CARD_STYLE: Record<string, string> = {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  padding: '10px',
  minWidth: '0',
  overflow: 'hidden',
  border: '0.5px solid var(--dsw-alias-border-neutral,rgba(128,128,128,.28))',
  borderRadius: '10px',
  background: 'var(--dsw-alias-bg-elevated,rgba(127,127,127,.04))',
};

const ROW_STYLE: Record<string, string> = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: '3px 0',
  minWidth: '0',
};

const NAME_STYLE: Record<string, string> = {
  fontFamily: 'var(--am-font-code)',
  fontSize: 'var(--am-text-sm)',
  flex: '0 1 auto',
  maxWidth: '46%',
  minWidth: '0',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const DESC_STYLE: Record<string, string> = {
  fontSize: 'var(--am-text-xs)',
  color: 'var(--dsw-alias-label-tertiary,#6b7280)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: '1 1 auto',
  minWidth: '0',
};


export type AmSkillCategory = 'project' | 'global' | 'native';

export interface AmSkillGroup {
  id: AmSkillCategory;
  label: string;
  hint: string;
  skills: AmSkillCatalogSkill[];
}

const CATEGORY_DEFS: ReadonlyArray<{ id: AmSkillCategory; label: string; hint: string; empty: string }> = [
  { id: 'project', get label() { return tr('skills.groupProject'); }, hint: '.agents/skills', get empty() { return tr('skills.groupProjectEmpty'); } },
  { id: 'global', get label() { return tr('skills.groupGlobal'); }, hint: '~/.agents/skills', get empty() { return tr('skills.groupGlobalEmpty'); } },
  { id: 'native', get label() { return tr('skills.groupNative'); }, get hint() { return tr('skills.groupNativeHint'); }, get empty() { return tr('skills.groupNativeEmpty'); } },
];


export function classifySkillCategory(skill: AmSkillCatalogSkill): AmSkillCategory {
  if (skill.originScope === 'project') return 'project';
  if (skill.originScope === 'global') return 'global';
  return 'native';
}


export function groupCatalogSkills(
  skills: readonly AmSkillCatalogSkill[],
  query = '',
): AmSkillGroup[] {
  const needle = String(query || '').trim().toLowerCase();
  const buckets: Record<AmSkillCategory, AmSkillCatalogSkill[]> = {
    project: [],
    global: [],
    native: [],
  };
  for (const skill of skills) {
    if (needle) {
      const hay = `${skill.displayName} ${skill.rawName} ${skill.description || ''}`.toLowerCase();
      if (!hay.includes(needle)) continue;
    }
    buckets[classifySkillCategory(skill)].push(skill);
  }
  return CATEGORY_DEFS.map((def) => ({
    id: def.id,
    label: def.label,
    hint: def.hint,
    skills: sortSkills(buckets[def.id]),
  }));
}


function renderSkillName(skill: AmSkillCatalogSkill): AmNode {
  const text = skill.displayName || skill.rawName;
  const colonIdx = text.indexOf(':');
  if (colonIdx <= 0 || colonIdx >= text.length - 1) return text;
  const ns = text.slice(0, colonIdx);
  const rest = text.slice(colonIdx + 1);
  return h(
    React.Fragment,
    null,
    h('span', { className: 'am-skill-ns' }, `${ns}:`),
    rest,
  );
}


interface SkillBoardProps {
  members: SwarmMemberRecord[];
  cwdFor: (member: SwarmMemberRecord) => string;
  onAlign: (member: SwarmMemberRecord, skill: AmSkillCatalogSkill) => void;
}


function sortSkills(skills: AmSkillCatalogSkill[]): AmSkillCatalogSkill[] {
  return skills.slice().sort((a, b) => {
    const rank = (CONFIDENCE_RANK[a.confidence] ?? 9) - (CONFIDENCE_RANK[b.confidence] ?? 9);
    if (rank !== 0) return rank;
    // A project skill is nearer than a global one with the same name.
    const scope = (a.originScope === 'project' ? 0 : 1) - (b.originScope === 'project' ? 0 : 1);
    if (scope !== 0) return scope;
    return a.displayName.localeCompare(b.displayName);
  });
}


function memberCard(
  member: SwarmMemberRecord,
  cwd: string,
  onAlign: (member: SwarmMemberRecord, skill: AmSkillCatalogSkill) => void,
): AmNode {
  const entry = readSkillCatalog(member.adapterId, cwd);
  const skills = sortSkills(Array.isArray(entry?.skills) ? entry.skills : []);
  const counts = { confirmed: 0, expected: 0, 'scan-only': 0 } as Record<string, number>;
  for (const skill of skills) counts[skill.confidence] = (counts[skill.confidence] || 0) + 1;
  const summary =
    skills.length === 0
      ? tr('skills.noEntries')
      : tr('skills.confidenceCounts', { confirmed: counts.confirmed, expected: counts.expected, scanOnly: counts['scan-only'] });
  return h(
    'div',
    { key: member.memberId, style: CARD_STYLE },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
      h(AgentFace, { adapterId: member.adapterId, size: 16 }),
      h('strong', { style: { fontSize: 'var(--am-text-sm)' } }, `@${member.name}`),
      h('span', { className: 'am-notice', style: { fontSize: 'var(--am-text-xs)' } }, displayAdapterName(member.adapterId)),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          style: { marginLeft: 'auto' },
          title: tr('skills.rescanTitle'),
          onClick: () => void refreshSkillCatalog(member.adapterId, cwd),
        },
        tr('common.refresh'),
      ),
    ),
    h('div', { className: 'am-notice', style: { fontSize: 'var(--am-text-xs)' } }, `${summary} · ${shorten(cwd || tr('skills.noWorkDir'), 64)}`),
    skillCatalogStatusNode(member.adapterId, cwd),
    skills.map((skill) =>
      h(
        'div',
        { key: `${member.memberId}:${skill.rawName}`, style: ROW_STYLE },
        h('span', { style: NAME_STYLE }, skill.displayName),
        h('span', { style: skillTagStyle(skill.confidence) }, SKILL_CONFIDENCE_LABELS[skill.confidence] || skill.confidence),
        skill.originScope
          ? h('span', { style: SKILL_SCOPE_STYLE }, SKILL_SCOPE_LABELS[skill.originScope] || skill.originScope)
          : null,
        h('span', { style: DESC_STYLE, title: skill.description || skill.rawName }, skill.description || '—'),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            title: tr('skills.alignTitle', { command: skillInvokeText(skill.rawName) }),
            onClick: () => onAlign(member, skill),
          },
          tr('skills.align'),
        ),
      ),
    ),
  );
}


export function SkillBoardTab(props: SkillBoardProps): AmNode {
  const s = useMeshStore();
  const { members, cwdFor, onAlign } = props;
  const pairs = members.map((member) => `${member.adapterId}\u0000${cwdFor(member)}`);
  const pairKey = pairs.join('\u0001');
  React.useEffect(() => {
    for (const member of members) {
      const cwd = cwdFor(member);
      if (member.adapterId && cwd) void ensureSkillCatalog(member.adapterId, cwd);
    }
    // Re-hydrate only when the set of adapter/cwd pairs changes.
  }, [pairKey]);
  return h(
    'div',
    { className: 'am-dock-body', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
    h(
      'div',
      { className: 'am-head-row' },
      h('span', { className: 'am-notice' }, tr('skills.boardIntro')),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          onClick: () => {
            for (const member of members) {
              const cwd = cwdFor(member);
              if (member.adapterId && cwd) void refreshSkillCatalog(member.adapterId, cwd);
            }
          },
        },
        tr('skills.refreshAll'),
      ),
    ),
    members.length === 0
      ? h('span', { className: 'am-notice' }, tr('skills.noMembers'))
      : members.map((member) => memberCard(member, cwdFor(member), onAlign)),
  );
}


interface ProjectOption {
  path: string;
  label: string;
}

export function collectKnownProjects(
  sessions: Array<{ session?: { cwd?: string | null } }>,
  swarms: Array<{ swarm?: { projectId?: string | null } }>,
  defaultCwd: string,
): ProjectOption[] {
  const options: ProjectOption[] = [];
  const seen = new Set<string>();
  const add = (rawPath: unknown, label?: unknown): void => {
    const clean = typeof rawPath === 'string' ? rawPath.trim() : '';
    if (!clean) return;
    const key = clean.replace(/[\\/]+$/, '').toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const base = clean.split(/[\\/]/).filter(Boolean).pop() || clean;
    const text = typeof label === 'string' && label.trim() ? label.trim() : base;
    options.push({ path: clean, label: `${text} · ${shorten(clean, 52)}` });
  };

  const wsSnap = getWorkspacesService()?.list?.getSnapshot?.();
  if (Array.isArray(wsSnap?.items)) {
    for (const item of wsSnap.items) {
      if (item && typeof item === 'object') {
        const rec = item as { path?: unknown; cwd?: unknown; name?: unknown; title?: unknown };
        add(rec.path ?? rec.cwd, rec.name ?? rec.title);
      }
    }
  }
  const sessSnap = getSessionsService()?.list?.getSnapshot?.();
  const byId = sessSnap?.byId;
  if (byId && typeof byId === 'object') {
    for (const entry of Object.values(byId)) {
      if (entry && typeof entry === 'object') {
        const rec = entry as { cwd?: unknown; displayTitle?: unknown; title?: unknown };
        add(rec.cwd, rec.displayTitle ?? rec.title);
      }
    }
  }
  for (const view of sessions) add(view.session?.cwd);
  for (const entry of swarms) add(entry.swarm?.projectId);
  add(defaultCwd, tr('skills.defaultWorkDir'));
  return options;
}


function renderSkillRow(
  adapterId: string,
  skill: AmSkillCatalogSkill,
  showConfidence: boolean,
): AmNode {
  return h(
    'div',
    { key: `${adapterId}:${skill.rawName}`, className: 'am-skill-row' },
    h(
      'span',
      { className: 'am-skill-name', title: skillInvokeText(skill.rawName) || skill.displayName },
      renderSkillName(skill),
    ),
    h(
      'span',
      { className: 'am-skill-desc', title: skill.description || skill.rawName },
      skill.description || '—',
    ),
    skill.inputHint || showConfidence
      ? h(
          'span',
          { className: 'am-skill-meta' },
          skill.inputHint ? tagLabel(skill.inputHint) : null,
          showConfidence
            ? h(
                'span',
                { style: skillTagStyle(skill.confidence) },
                SKILL_CONFIDENCE_LABELS[skill.confidence] || skill.confidence,
              )
            : null,
        )
      : null,
  );
}


/**
 * Project-scoped CLI skill inspector housed in Settings / Agent Board: lets the operator pick
 * any known workspace (or enter a project path), switch to one enabled CLI at a time, and
 * browse its skills grouped by origin (project / global / CLI native & plugins).
 */
export function ProjectSkillCatalogSection(): AmNode {
  const s = useMeshStore();
  const readyAdapters = s.adapters.filter((adapter) => adapter.found && adapter.enabled);
  const projects = collectKnownProjects(s.sessions, s.swarms, s.settings?.defaultCwd || '');
  const [selectedProject, setSelectedProject] = React.useState('');
  const [customPath, setCustomPath] = React.useState('');
  const [selectedAdapterId, setSelectedAdapterId] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState<'all' | AmSkillCategory>('all');
  const [searchQuery, setSearchQuery] = React.useState('');

  const activeCwd =
    selectedProject ||
    (projects[0]?.path ?? '') ||
    s.settings?.defaultCwd ||
    '';
  const activeAdapter =
    readyAdapters.find((adapter) => adapter.id === selectedAdapterId) ||
    readyAdapters[0] ||
    null;
  const adapterKey = readyAdapters.map((adapter) => adapter.id).join(',');

  React.useEffect(() => {
    if (!activeCwd) return;
    for (const adapter of readyAdapters) {
      void ensureSkillCatalog(adapter.id, activeCwd);
    }
  }, [activeCwd, adapterKey]);

  const applyCustomPath = (): void => {
    const next = customPath.trim();
    if (!next) return;
    setSelectedProject(next);
  };

  const refreshActive = (): void => {
    if (!activeCwd || !activeAdapter) return;
    void refreshSkillCatalog(activeAdapter.id, activeCwd);
  };

  const refreshAll = (): void => {
    if (!activeCwd) return;
    for (const adapter of readyAdapters) {
      void refreshSkillCatalog(adapter.id, activeCwd);
    }
  };

  const entry = activeAdapter && activeCwd ? readSkillCatalog(activeAdapter.id, activeCwd) : null;
  const allSkills = sortSkills(Array.isArray(entry?.skills) ? entry.skills : []);
  const baseGroups = groupCatalogSkills(allSkills, '');
  const filteredGroups = groupCatalogSkills(allSkills, searchQuery);
  const countsByCategory: Record<AmSkillCategory, number> = {
    project: baseGroups[0]?.skills.length ?? 0,
    global: baseGroups[1]?.skills.length ?? 0,
    native: baseGroups[2]?.skills.length ?? 0,
  };
  const confidenceCounts = { confirmed: 0, expected: 0, 'scan-only': 0 } as Record<
    AmSkillCatalogSkill['confidence'],
    number
  >;
  for (const skill of allSkills) {
    confidenceCounts[skill.confidence] = (confidenceCounts[skill.confidence] || 0) + 1;
  }
  const presentConfidences = (['confirmed', 'expected', 'scan-only'] as const).filter(
    (key) => confidenceCounts[key] > 0,
  );
  const uniformConfidence = presentConfidences.length === 1 ? presentConfidences[0] : null;
  const hasMixedConfidence = presentConfidences.length > 1;
  const trimmedQuery = searchQuery.trim();
  const visibleGroups =
    selectedCategory === 'all'
      ? filteredGroups.filter((group) => group.skills.length > 0)
      : filteredGroups.filter((group) => group.id === selectedCategory);
  const totalFiltered = visibleGroups.reduce((sum, group) => sum + group.skills.length, 0);
  const confidenceSummary =
    allSkills.length === 0
      ? tr('skills.noEntries')
      : uniformConfidence
        ? tr('skills.totalCount', { count: allSkills.length })
        : tr('skills.totalWithConfidence', { count: allSkills.length, confirmed: confidenceCounts.confirmed, expected: confidenceCounts.expected, scanOnly: confidenceCounts['scan-only'] });

  const categoryTabs: Array<{ id: 'all' | AmSkillCategory; label: string; count: number }> = [
    { id: 'all', label: tr('swarm.filterAll'), count: allSkills.length },
    { id: 'project', label: tr('skills.scopeProject'), count: countsByCategory.project },
    { id: 'global', label: tr('skills.filterGlobal'), count: countsByCategory.global },
    { id: 'native', label: tr('skills.groupNative'), count: countsByCategory.native },
  ];

  return h(
    'div',
    { className: 'am-card', 'data-role': 'project-skill-catalog' },
    h(
      'div',
      { className: 'am-head-row' },
      h(
        'div',
        null,
        h('h3', { className: 'am-h2' }, tr('skills.catalogTitle')),
        h('p', { className: 'am-sub' }, tr('skills.catalogIntro')),
      ),
      h(
        'div',
        { className: 'am-row-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            'data-action': 'refresh-active-skill-catalog',
            disabled: !activeCwd || !activeAdapter,
            onClick: refreshActive,
          },
          tr('skills.refreshCurrent'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            disabled: !activeCwd || readyAdapters.length === 0,
            onClick: refreshAll,
          },
          tr('skills.refreshAll'),
        ),
      ),
    ),
    h(
      'div',
      { className: 'am-skill-project-bar' },
      projects.length > 0
        ? h(
            'select',
            {
              className: 'am-select',
              'data-role': 'skill-project-select',
              value: projects.some((p) => p.path === activeCwd) ? activeCwd : '',
              onChange: (event) => {
                if (event.target.value) {
                  setSelectedProject(event.target.value);
                  setCustomPath('');
                }
              },
            },
            !projects.some((p) => p.path === activeCwd) && activeCwd
              ? h('option', { value: '' }, tr('skills.customCwd', { path: shorten(activeCwd, 56) }))
              : null,
            ...projects.map((project) =>
              h('option', { key: project.path, value: project.path }, project.label),
            ),
          )
        : null,
      h('input', {
        className: 'am-input',
        'data-role': 'skill-project-input',
        value: customPath,
        placeholder: activeCwd ? tr('skills.otherPathPlaceholder') : tr('skills.pathPlaceholder'),
        onChange: (event) => setCustomPath(event.target.value),
        onKeyDown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            applyCustomPath();
          }
        },
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          'data-action': 'apply-skill-project',
          disabled: !customPath.trim(),
          onClick: applyCustomPath,
        },
        tr('skills.switchProject'),
      ),
    ),
    !activeCwd
      ? h('div', { className: 'am-empty-card' }, tr('skills.pickProjectFirst'))
      : !activeAdapter
        ? h('div', { className: 'am-empty-card' }, tr('skills.noEnabledAgents'))
        : h(
            React.Fragment,
            null,
            h(
              'div',
              { className: 'am-skill-agent-tabs', 'data-role': 'skill-agent-tabs' },
              ...readyAdapters.map((adapter) => {
                const tabEntry = readSkillCatalog(adapter.id, activeCwd);
                const countLabel =
                  !tabEntry || tabEntry.updatedAt === null
                    ? tr('skills.notCollectedShort')
                    : String(Array.isArray(tabEntry.skills) ? tabEntry.skills.length : 0);
                return h(
                  'button',
                  {
                    key: adapter.id,
                    type: 'button',
                    className: 'am-skill-agent-tab',
                    'data-role': 'skill-agent-tab',
                    'data-adapter': adapter.id,
                    'data-active': String(activeAdapter.id === adapter.id),
                    onClick: () => setSelectedAdapterId(adapter.id),
                  },
                  h(AgentFace, { adapterId: adapter.id, size: 16 }),
                  h('span', null, displayAdapterName(adapter.id, adapter.title)),
                  h('span', { className: 'am-skill-count' }, countLabel),
                );
              }),
            ),
            h(
              'div',
              {
                className: 'am-skill-panel',
                'data-role': 'skill-agent-panel',
                'data-adapter': activeAdapter.id,
              },
              h(
                'div',
                { className: 'am-skill-panel-head' },
                h(
                  'div',
                  { className: 'am-skill-panel-id' },
                  h(AgentFace, { adapterId: activeAdapter.id, size: 18 }),
                  h('strong', { style: { fontSize: 'var(--am-text-md)' } }, displayAdapterName(activeAdapter.id, activeAdapter.title)),
                  uniformConfidence
                    ? h(
                        'span',
                        { style: skillTagStyle(uniformConfidence) },
                        SKILL_CONFIDENCE_LABELS[uniformConfidence] || uniformConfidence,
                      )
                    : null,
                  h(
                    'span',
                    { className: 'am-notice', style: { fontSize: 'var(--am-text-sm)' } },
                    `${confidenceSummary} · ${shorten(activeCwd, 56)}`,
                  ),
                ),
                h(
                  'div',
                  { className: 'am-skill-search-wrap' },
                  h('input', {
                    className: 'am-input am-skill-search',
                    'data-role': 'skill-search-input',
                    value: searchQuery,
                    placeholder: tr('skills.searchPlaceholder'),
                    onChange: (event) => setSearchQuery(event.target.value),
                  }),
                  trimmedQuery
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn tiny',
                          'data-action': 'clear-skill-search',
                          onClick: () => setSearchQuery(''),
                        },
                        tr('skills.clear'),
                      )
                    : null,
                ),
              ),
              h(
                'div',
                { className: 'am-skill-cat-bar', 'data-role': 'skill-category-tabs' },
                ...categoryTabs.map((cat) =>
                  h(
                    'button',
                    {
                      key: cat.id,
                      type: 'button',
                      className: 'am-skill-cat-pill',
                      'data-role': 'skill-category-tab',
                      'data-category': cat.id,
                      'data-active': String(selectedCategory === cat.id),
                      onClick: () => setSelectedCategory(cat.id),
                    },
                    `${cat.label} (${cat.count})`,
                  ),
                ),
              ),
              skillCatalogStatusNode(activeAdapter.id, activeCwd),
              selectedCategory === 'all' && !trimmedQuery && countsByCategory.project === 0 && allSkills.length > 0
                ? h('div', { className: 'am-notice', style: { fontSize: 'var(--am-text-sm)' } }, tr('skills.noProjectSkills'))
                : null,
              totalFiltered === 0
                ? allSkills.length > 0
                  ? h(
                      'div',
                      { className: 'am-empty-card' },
                      trimmedQuery
                        ? tr('skills.noMatch', { query: trimmedQuery })
                        : CATEGORY_DEFS.find((def) => def.id === selectedCategory)?.empty || tr('skills.noEntriesDot'),
                    )
                  : null
                : selectedCategory === 'all'
                  ? h(
                      'div',
                      { className: 'am-skill-groups' },
                      ...visibleGroups.map((group) =>
                        h(
                          'div',
                          { key: group.id, className: 'am-skill-group', 'data-category': group.id },
                          h(
                            'div',
                            { className: 'am-skill-group-head' },
                            h('span', { className: 'am-skill-group-title' }, tr('skills.groupCount', { label: group.label, count: group.skills.length })),
                            h('span', { className: 'am-skill-group-hint' }, group.hint),
                          ),
                          h(
                            'div',
                            { className: 'am-skill-list' },
                            ...group.skills.map((skill) =>
                              renderSkillRow(activeAdapter.id, skill, hasMixedConfidence),
                            ),
                          ),
                        ),
                      ),
                    )
                  : h(
                      'div',
                      { className: 'am-skill-list', 'data-category': selectedCategory },
                      ...(visibleGroups[0]?.skills || []).map((skill) =>
                        renderSkillRow(activeAdapter.id, skill, hasMixedConfidence),
                      ),
                    ),
            ),
          ),
  );
}
