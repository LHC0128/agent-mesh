/**
 * Settings of one project: how the host prepares a worker's new worktree, and what it runs there
 * before a submission or result wakes anyone. Saved per project directory, so every swarm on that
 * project uses them.
 */
import { store, useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import { ApiError, describeError, saveSettings } from '../api.js';
import { tr } from '../i18n/index.js';
import { collectKnownProjects } from './skill-board.js';

type Field = 'files' | 'commands' | 'verify';
type Draft = Partial<Record<Field, string>>;

/** A member's own worktree is not a project: settings saved for its path would never apply. */
const isMemberWorktree = (path: string): boolean => /[\\/]\.agent-mesh-worktrees[\\/]/.test(path);

const lines = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);

export function ProjectSettingsSection() {
  const s = useMeshStore();
  const [picked, setPicked] = React.useState('');
  const [draft, setDraft] = React.useState<Draft>({});
  const [autoInstall, setAutoInstall] = React.useState<boolean | null>(null);
  const [msg, setMsg] = React.useState('');
  if (!s.settings) return null;
  const verifyCommands = s.settings.verifyCommands ?? {};
  const worktreeSetup = s.settings.worktreeSetup ?? {};
  const projects = collectKnownProjects(s.sessions, s.swarms, s.settings.defaultCwd || '')
    .filter((project) => !isMemberWorktree(project.path));
  for (const path of [...Object.keys(verifyCommands), ...Object.keys(worktreeSetup)]) {
    if (!projects.some((project) => project.path === path)) projects.push({ path, label: path });
  }
  const project = picked || projects[0]?.path || '';
  if (!project) return null;
  const saved: Record<Field, string> = {
    files: (worktreeSetup[project]?.files ?? []).join('\n'),
    commands: (worktreeSetup[project]?.commands ?? []).join('\n'),
    verify: (verifyCommands[project] ?? []).join('\n'),
  };
  const savedAuto = worktreeSetup[project]?.autoInstall !== false;
  const auto = autoInstall ?? savedAuto;
  const textOf = (field: Field): string => draft[field] ?? saved[field];
  const save = async (): Promise<void> => {
    setMsg(tr('swarm.saving'));
    try {
      const data = await saveSettings({
        verifyCommands: { ...verifyCommands, [project]: lines(textOf('verify')) },
        worktreeSetup: {
          ...worktreeSetup,
          [project]: {
            files: lines(textOf('files')),
            commands: lines(textOf('commands')),
            ...(auto ? {} : { autoInstall: false as const }),
          },
        },
      });
      if (data?.settings) store.applySnapshot({ settings: data.settings });
      setDraft({});
      setAutoInstall(null);
      setMsg(tr('settings.saved'));
    } catch (error) {
      // A 400 names the path or command that cannot be used and how to write it instead.
      setMsg(error instanceof ApiError && error.status === 400 ? error.message : describeError(error, tr('settings.saveFailed')));
    }
  };
  const area = (field: Field, label: string, placeholder: string) =>
    h(
      'label',
      { style: { display: 'block', marginTop: '8px' } },
      h('span', { className: 'am-row-hint' }, label),
      h('textarea', {
        className: 'am-input',
        style: { width: '100%', height: 'auto', marginTop: '4px', padding: '6px 9px', resize: 'vertical' },
        rows: 3,
        placeholder,
        value: textOf(field),
        onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [field]: e.target.value }),
      }),
    );
  const hint = (text: string) => h('p', { className: 'am-row-hint', style: { whiteSpace: 'normal' } }, text);
  return h(
    'div',
    { 'data-role': 'project-settings' },
    h('p', { className: 'am-group-title' }, tr('settings.projectTitle')),
    h(
      'select',
      {
        className: 'am-select',
        'aria-label': tr('settings.projectPick'),
        value: project,
        onChange: (e: { target: { value: string } }) => {
          setPicked(e.target.value);
          setDraft({});
          setAutoInstall(null);
          setMsg('');
        },
      },
      ...projects.map((option) => h('option', { key: option.path, value: option.path }, option.label)),
    ),
    h('p', { className: 'am-group-title' }, tr('settings.setupTitle')),
    hint(tr('settings.setupDesc')),
    area('files', tr('settings.setupFiles'), tr('settings.setupFilesHint')),
    area('commands', tr('settings.setupCommands'), tr('settings.setupCommandsHint')),
    h(
      'label',
      { style: { display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px' } },
      h('input', {
        type: 'checkbox',
        checked: auto,
        onChange: (e: { target: { checked: boolean } }) => setAutoInstall(e.target.checked),
      }),
      h('span', { className: 'am-row-hint', style: { whiteSpace: 'normal' } }, tr('settings.setupAuto')),
    ),
    h('p', { className: 'am-group-title' }, tr('settings.verifyTitle')),
    hint(tr('settings.verifyDesc')),
    area('verify', tr('settings.verifyCommands'), 'pnpm check'),
    h(
      'div',
      { className: 'am-footer-bar', style: { marginTop: '10px' } },
      msg ? h('span', { className: 'am-notice' }, msg) : null,
      h(
        'button',
        { type: 'button', className: 'am-btn primary', disabled: Object.keys(draft).length === 0 && auto === savedAuto, onClick: () => void save() },
        tr('settings.saveSettings'),
      ),
    ),
  );
}
