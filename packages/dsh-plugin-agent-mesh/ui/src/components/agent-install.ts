/**
 * Official install route of a missing agent: the vendor's own commands to copy, its docs page,
 * the one-time sign-in command and, for agents distributed on npm, a one-click install that runs
 * only after the user confirms the exact command. Everything shown comes from the server's
 * adapter row; nothing here invents a command.
 */
import { h, React } from '../runtime.js';
import { store } from '../store.js';
import { ApiError, apiJson } from '../api.js';
import type { AdapterDetailView } from '../contracts.js';
import { tr } from '../i18n/index.js';

interface InstallJob {
  state: 'running' | 'succeeded' | 'failed';
  command: string;
  output: string;
  exitCode?: number | null;
  timedOut?: boolean;
}

type InstallPhase = 'idle' | 'confirming' | 'running' | 'succeeded' | 'failed';

const POLL_MS = 1500;
/** Enough of npm's output to show the error without flooding the card. */
const OUTPUT_TAIL_CHARS = 1600;

const installUrl = (adapterId: string): string =>
  `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/install`;

function CopyableCommand(props: { command: string }) {
  const [copied, setCopied] = React.useState(false);
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  return h(
    'li',
    { className: 'am-discovery-item' },
    h('code', { className: 'am-mono-inline', style: { userSelect: 'all' } }, props.command),
    clipboard
      ? h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            onClick: () => {
              void clipboard.writeText(props.command).then(() => setCopied(true), () => setCopied(false));
            },
          },
          copied ? tr('settings.installCopied') : tr('settings.installCopy'),
        )
      : null,
  );
}

function startErrorText(error: unknown): string {
  const status = error instanceof ApiError ? error.status : undefined;
  if (status === 409) return tr('settings.installBusy');
  if (status === 400) return tr('settings.installUnavailable');
  return tr('settings.installStartFailed');
}

export function AgentInstallGuide(props: { adapter: AdapterDetailView }) {
  const { adapter } = props;
  const install = adapter.install;
  const [phase, setPhase] = React.useState<InstallPhase>('idle');
  const [job, setJob] = React.useState<InstallJob | null>(null);
  const [notice, setNotice] = React.useState('');

  React.useEffect(() => {
    if (phase !== 'running') return;
    const timer = setTimeout(() => {
      apiJson<{ job: InstallJob }>(installUrl(adapter.id)).then(
        (data) => {
          setJob(data.job);
          if (data.job.state === 'running') return;
          setPhase(data.job.state);
          if (data.job.state === 'succeeded') void store.rediscoverAdapters();
        },
        () => {
          setNotice(tr('settings.installStatusLost'));
          setPhase('failed');
        },
      );
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [phase, job, adapter.id]);

  if (!install) return null;

  const start = async () => {
    setNotice('');
    try {
      const data = await apiJson<{ job: InstallJob }>(installUrl(adapter.id), { method: 'POST' });
      setJob(data.job);
      setPhase('running');
    } catch (error) {
      setNotice(startErrorText(error));
      setPhase('idle');
    }
  };

  const oneClick = install.oneClickCommand
    ? phase === 'confirming'
      ? h(
          'div',
          { className: 'am-agent-toolbar', 'data-role': 'agent-install-confirm' },
          h('span', { className: 'am-notice' }, tr('settings.installConfirmPrompt')),
          h('code', { className: 'am-mono-inline' }, install.oneClickCommand),
          h('button', { type: 'button', className: 'am-btn tiny primary', onClick: () => void start() }, tr('settings.installConfirm')),
          h('button', { type: 'button', className: 'am-btn tiny', onClick: () => setPhase('idle') }, tr('common.cancel')),
        )
      : h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            'data-role': 'agent-install-one-click',
            disabled: phase === 'running',
            'aria-busy': phase === 'running' ? 'true' : undefined,
            onClick: () => setPhase('confirming'),
          },
          phase === 'running' ? tr('settings.installRunning') : tr('settings.installOneClick'),
        )
    : null;

  const outputTail = job?.output ? job.output.slice(-OUTPUT_TAIL_CHARS) : '';
  const result =
    phase === 'succeeded'
      ? h('p', { className: 'am-notice', role: 'status' }, tr('settings.installSucceeded'))
      : phase === 'failed'
        ? h(
            'p',
            { className: 'am-notice', role: 'alert' },
            notice ||
              (job?.timedOut
                ? tr('settings.installTimedOut')
                : tr('settings.installFailed', { code: String(job?.exitCode ?? '?') })),
          )
        : notice
          ? h('p', { className: 'am-notice', role: 'alert' }, notice)
          : null;

  return h(
    'div',
    { className: 'am-discovery', 'data-role': 'agent-install', style: { flexBasis: '100%' } },
    h(
      'div',
      { className: 'am-agent-toolbar' },
      h('strong', null, tr('settings.installTitle')),
      h('a', { href: install.docsUrl, target: '_blank', rel: 'noopener noreferrer' }, tr('settings.installDocs')),
      oneClick,
    ),
    h('ul', { className: 'am-discovery-list', 'aria-label': tr('settings.installCommandsAria') }, ...install.commands.map((command) => h(CopyableCommand, { key: command, command }))),
    install.loginCommand
      ? h(
          'p',
          { className: 'am-notice' },
          tr('settings.installLoginHint'),
          h('code', { className: 'am-mono-inline' }, install.loginCommand),
        )
      : null,
    result,
    (phase === 'running' || phase === 'failed') && outputTail
      ? h('pre', { className: 'am-mono', style: { maxHeight: '160px', overflow: 'auto', whiteSpace: 'pre-wrap' } }, outputTail)
      : null,
  );
}
