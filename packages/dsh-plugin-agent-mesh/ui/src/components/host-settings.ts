/**
 * Host page: how this Agent Mesh is running (standalone host or inside DSH) and who outside may
 * drive it (the external-caller ceiling for Claude Code / Codex / Antigravity).
 */
import { store, useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import { ApiError, apiJson, describeError, saveSettings } from '../api.js';
import { tr } from '../i18n/index.js';
import type { AmExternalCallerCeiling, AmHostInfo } from '../ui-types.js';

const CEILINGS: AmExternalCallerCeiling[] = ['off', 'read_only', 'workspace_full'];
const CEILING_LABELS = {
  off: 'settings.ceilingOff',
  read_only: 'settings.ceilingReadOnly',
  workspace_full: 'settings.ceilingWorkspaceFull',
} as const;

function Row(props: { title: string; hint?: string; children?: unknown }) {
  return h(
    'div',
    { className: 'am-row' },
    h(
      'div',
      { className: 'am-row-text' },
      h('div', { className: 'am-row-title' }, props.title),
      props.hint ? h('div', { className: 'am-row-hint', style: { whiteSpace: 'normal' } }, props.hint) : null,
    ),
    props.children ?? null,
  );
}

function Value(props: { text: string | number | null | undefined }) {
  return h('code', { className: 'am-row-hint', style: { userSelect: 'all', wordBreak: 'break-all' } },
    props.text === null || props.text === undefined || props.text === '' ? tr('settings.hostNone') : String(props.text));
}

function ExternalCallersCard() {
  const settings = useMeshStore((s) => s.settings);
  const [msg, setMsg] = React.useState('');
  if (!settings) return null;
  const current = settings.externalCallerCeiling ?? 'read_only';
  const change = async (value: AmExternalCallerCeiling) => {
    setMsg(tr('swarm.saving'));
    try {
      const data = await saveSettings({ externalCallerCeiling: value });
      if (data?.settings) store.applySnapshot({ settings: data.settings });
      setMsg(tr('settings.saved'));
      setTimeout(() => setMsg(''), 2000);
    } catch (error) {
      setMsg(describeError(error, tr('settings.saveFailed')));
    }
  };
  return h(
    'div',
    null,
    h('p', { className: 'am-group-title' }, tr('settings.externalCallersTitle')),
    h(
      'div',
      { className: 'am-list' },
      h(Row, { title: tr('settings.externalCallerCeiling'), hint: tr('settings.externalCallerCeilingDesc') },
        h('select', {
          className: 'am-select',
          'aria-label': tr('settings.externalCallerCeiling'),
          value: current,
          onChange: (e: { target: { value: string } }) => {
            const value = CEILINGS.find((c) => c === e.target.value);
            if (value) void change(value);
          },
        }, ...CEILINGS.map((c) => h('option', { key: c, value: c }, tr(CEILING_LABELS[c])))),
      ),
      msg ? h('div', { className: 'am-notice' }, msg) : null,
    ),
  );
}

function HostInfoCard() {
  const [info, setInfo] = React.useState<AmHostInfo | null | undefined>(undefined);
  const [error, setError] = React.useState('');
  const settings = useMeshStore((s) => s.settings);

  React.useEffect(() => {
    let live = true;
    apiJson<AmHostInfo>('/agent-mesh/api/host')
      .then((data) => {
        if (live) setInfo(data);
      })
      .catch((err: unknown) => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 404) setInfo(null);
        else setError(describeError(err, tr('settings.hostLoadFailed')));
      });
    return () => {
      live = false;
    };
  }, [settings?.externalCallerCeiling]);

  if (error) return h('div', { className: 'am-notice' }, error);
  if (info === undefined) return null;
  if (info === null) {
    return h('div', null,
      h('p', { className: 'am-group-title' }, tr('settings.hostTitle')),
      h('div', { className: 'am-list' }, h(Row, { title: tr('settings.hostEmbedded'), hint: tr('settings.hostEmbeddedDesc') })));
  }
  const portNote = info.requestedPort && info.port !== info.requestedPort
    ? tr('settings.hostPortFallback', { requested: info.requestedPort })
    : undefined;
  const register = info.bridgeCommand ? `claude mcp add --scope user agent-mesh -- ${info.bridgeCommand}` : null;
  return h(
    'div',
    null,
    h('p', { className: 'am-group-title' }, tr('settings.hostTitle')),
    h(
      'div',
      { className: 'am-list', 'data-role': 'host-info' },
      h(Row, { title: tr('settings.hostStandalone'), hint: tr('settings.hostStandaloneDesc') },
        h(Value, { text: `PID ${info.pid}` })),
      h(Row, { title: tr('settings.hostStartedAt') }, h(Value, { text: new Date(info.startedAt).toLocaleString() })),
      h(Row, { title: tr('settings.hostPanel'), hint: portNote ?? tr('settings.hostPanelDesc') }, h(Value, { text: info.panelUrl })),
      h(Row, { title: tr('settings.hostExternalEntry'), hint: tr('settings.hostExternalEntryDesc') },
        h(Value, { text: info.externalEntryFile ?? tr('settings.hostExternalOff') })),
      register ? h(Row, { title: tr('settings.hostRegister'), hint: tr('settings.hostRegisterDesc') }, h(Value, { text: register })) : null,
      h(Row, { title: tr('settings.hostStateDir') }, h(Value, { text: info.stateDir })),
      h(Row, { title: tr('settings.hostLog') }, h(Value, { text: info.logFile })),
      h(Row, { title: tr('settings.hostToken'), hint: tr('settings.hostTokenDesc') }, h(Value, { text: info.tokenFile })),
      h(Row, { title: tr('settings.hostStop'), hint: tr('settings.hostStopDesc') }),
    ),
  );
}

export function HostSection() {
  return h(React.Fragment, null, h(HostInfoCard), h(ExternalCallersCard));
}
