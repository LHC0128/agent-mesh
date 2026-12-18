/**
 * Next steps when no local Agent CLI is usable: re-detect, see what is supported and how each one
 * is installed. Everything listed comes from the adapter rows the server returned; nothing here
 * invents an install command.
 */
import { h, React } from '../runtime.js';
import { store } from '../store.js';
import { AgentLogo, displayAdapterName } from '../marks.js';
import type { AdapterDetailView } from '../contracts.js';
import { tr } from '../i18n/index.js';
import { AgentInstallGuide } from './agent-install.js';

/**
 * Rescans the machine (the server drops its discovery cache) and re-reads state, so a CLI
 * installed seconds ago is found on the first try. Filesystem lookups only: no Agent starts.
 */
export function RediscoverButton(props: { label?: string }) {
  const [pending, setPending] = React.useState(false);
  const label = props.label || tr('settings.redetect');
  return h(
    'button',
    {
      type: 'button',
      className: 'am-btn tiny',
      'data-role': 'rediscover-agents',
      disabled: pending,
      'aria-busy': pending ? 'true' : undefined,
      title: tr('settings.redetectTitle'),
      onClick: async () => {
        setPending(true);
        try {
          await store.rediscoverAdapters();
        } finally {
          setPending(false);
        }
      },
    },
    pending ? tr('settings.detecting') : label,
  );
}


/** Re-detect, then the offline check that never sends a prompt; shown wherever a user is stuck on discovery. */
export function ProbeHint() {
  return h('p', { className: 'am-notice' }, tr('settings.discoveryProbeHint'));
}


/** One supported adapter: what discovery looks for and the install hint it reported, if any. */
function SupportedAgentRow(props: { adapter: AdapterDetailView }) {
  const adapter = props.adapter;
  return h(
    'li',
    { className: 'am-discovery-item' },
    h(AgentLogo, { adapterId: adapter.id, size: 14 }),
    h('span', { className: 'am-discovery-name' }, displayAdapterName(adapter.id, adapter.title)),
    adapter.command
      ? h('code', { className: 'am-mono-inline', title: tr('settings.discoveryCommandTitle') }, adapter.command)
      : null,
    adapter.notes ? h('span', { className: 'am-discovery-note' }, adapter.notes) : null,
    h(AgentInstallGuide, { adapter }),
  );
}


/**
 * Empty state of the agent roster. With no adapter rows at all the server has not answered yet;
 * with rows but none found, the rows themselves are the supported list.
 */
export function AgentDiscoveryGuide(props: { adapters: AdapterDetailView[] }) {
  const missing = props.adapters.filter((adapter) => !adapter.found);
  const loaded = props.adapters.length > 0;
  return h(
    'section',
    { className: 'am-discovery', 'aria-label': tr('settings.discoveryAria'), 'data-role': 'agent-discovery' },
    h(
      'div',
      { className: 'am-agent-toolbar' },
      h(
        'strong',
        null,
        loaded ? tr('settings.discoveryNoneUsable') : tr('settings.discoveryNoneFound'),
      ),
      h(RediscoverButton, {}),
    ),
    h(
      'p',
      { className: 'am-notice' },
      loaded
        ? tr('settings.discoveryInstallHint')
        : tr('settings.discoveryNoList'),
    ),
    missing.length > 0
      ? h(
          'ul',
          { className: 'am-discovery-list', 'aria-label': tr('settings.supportedAgentsAria') },
          ...missing.map((adapter) => h(SupportedAgentRow, { key: adapter.id, adapter })),
        )
      : null,
    loaded ? h(ProbeHint) : null,
  );
}


/** An expanded card of an agent that is not installed: what was not found, re-detect, how to install. */
export function MissingAgentNextStep(props: { adapter: AdapterDetailView }) {
  const { adapter } = props;
  return h(
    React.Fragment,
    null,
    h(
      'div',
      { className: 'am-agent-toolbar', 'data-role': 'missing-agent-next-step' },
      h(
        'span',
        { className: 'am-notice' },
        tr('settings.cliMissingNotice', { notes: adapter.notes || tr('settings.cliNotFoundOnPathDot') }),
      ),
      h(RediscoverButton, {}),
    ),
    h(AgentInstallGuide, { adapter }),
  );
}


/** Compact next step under the collapsed "not installed" cards when other agents are ready. */
export function MissingAgentsHint() {
  return h(
    'div',
    { className: 'am-agent-toolbar', 'data-role': 'missing-agents-hint' },
    h(
      'span',
      { className: 'am-notice' },
      tr('settings.discoveryCardHint'),
    ),
    h(RediscoverButton, {}),
  );
}
