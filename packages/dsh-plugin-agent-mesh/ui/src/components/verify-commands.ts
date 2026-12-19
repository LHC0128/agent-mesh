/**
 * Verify commands of one project: what the host runs in a worker's worktree before its submission
 * or result wakes anyone. Saved per project directory, so every swarm on that project uses them.
 */
import { store, useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import { ApiError, describeError, saveSettings } from '../api.js';
import { tr } from '../i18n/index.js';
import { collectKnownProjects } from './skill-board.js';

export function VerifyCommandsSection() {
  const s = useMeshStore();
  const [picked, setPicked] = React.useState('');
  const [draft, setDraft] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState('');
  if (!s.settings) return null;
  const saved = s.settings.verifyCommands ?? {};
  const projects = collectKnownProjects(s.sessions, s.swarms, s.settings.defaultCwd || '');
  for (const path of Object.keys(saved)) {
    if (!projects.some((project) => project.path === path)) projects.push({ path, label: path });
  }
  const project = picked || projects[0]?.path || '';
  if (!project) return null;
  const save = async (): Promise<void> => {
    const commands = (draft ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
    setMsg(tr('swarm.saving'));
    try {
      const data = await saveSettings({ verifyCommands: { ...saved, [project]: commands } });
      if (data?.settings) store.applySnapshot({ settings: data.settings });
      setDraft(null);
      setMsg(tr('settings.saved'));
    } catch (error) {
      // A 400 names the command that cannot run and how to write it instead.
      setMsg(error instanceof ApiError && error.status === 400 ? error.message : describeError(error, tr('settings.saveFailed')));
    }
  };
  return h(
    'div',
    { 'data-role': 'verify-commands' },
    h('p', { className: 'am-group-title' }, tr('settings.verifyTitle')),
    h('p', { className: 'am-row-hint', style: { whiteSpace: 'normal' } }, tr('settings.verifyDesc')),
    h(
      'select',
      {
        className: 'am-select',
        'aria-label': tr('settings.verifyProject'),
        value: project,
        onChange: (e: { target: { value: string } }) => {
          setPicked(e.target.value);
          setDraft(null);
          setMsg('');
        },
      },
      ...projects.map((option) => h('option', { key: option.path, value: option.path }, option.label)),
    ),
    h('textarea', {
      className: 'am-input',
      style: { width: '100%', height: 'auto', marginTop: '8px', padding: '6px 9px', resize: 'vertical' },
      rows: 3,
      'aria-label': tr('settings.verifyTitle'),
      placeholder: 'pnpm check',
      value: draft ?? (saved[project] ?? []).join('\n'),
      onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    }),
    h(
      'div',
      { className: 'am-footer-bar', style: { marginTop: '10px' } },
      msg ? h('span', { className: 'am-notice' }, msg) : null,
      h('button', { type: 'button', className: 'am-btn primary', disabled: draft === null, onClick: () => void save() },
        tr('settings.saveSettings')),
    ),
  );
}
