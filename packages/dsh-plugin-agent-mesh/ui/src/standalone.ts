/**
 * Standalone bundle entry (ui/standalone.js): the panel served by agent-mesh-host without DSH.
 *
 * DSH normally hands the panel React, a slot registry, a locale service and its own services.
 * Here a minimal host supplies the first three; every DSH-only service stays absent, which the
 * panel already treats as "not available" (no DSH chats, sidebars or native primitives).
 */
import ReactDefault from 'react';
import { createRoot } from 'react-dom/client';
import { setStandaloneHost } from './host.js';
import { createModule } from './module.js';
import { useMeshStore } from './store.js';
import { StandaloneLaunch } from './components/standalone-launch.js';
import { SwarmConversations } from './components/swarm-conversations.js';
import { h, React, setReact } from './runtime.js';
import { normalizeLang, tr, type UiLang } from './i18n/index.js';
import type { AmHostContext, AmSlotDescriptor, ReactModule } from './ui-types.js';

const LANG_STORAGE_KEY = 'agent-mesh.standalone.lang';

interface SlotEntry {
  descriptor: AmSlotDescriptor;
  component: unknown;
}

type Dictionaries = { zh: Record<string, string>; en: Record<string, string> };

function initialLang(): UiLang {
  try {
    const saved = normalizeLang(window.localStorage.getItem(LANG_STORAGE_KEY));
    if (saved) return saved;
  } catch (error) {
    console.debug('[agent-mesh] language preference unavailable:', error);
  }
  return normalizeLang(navigator.language) ?? 'zh';
}

/** The slice of DSH's plugin host the panel's apply() uses, backed by plain maps. */
function createStandaloneHost() {
  const slots = new Map<string, SlotEntry[]>();
  const dictionaries = new Map<string, Dictionaries>();
  const listeners = new Set<() => void>();
  let lang = initialLang();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const ctx: AmHostContext = {
    get: () => undefined,
    effect: (fn) => fn(),
    slots: {
      register: (descriptor, component) => {
        const name = descriptor.name ?? '';
        const list = slots.get(name) ?? [];
        const entry = { descriptor, component };
        list.push(entry);
        slots.set(name, list);
        notify();
        return () => {
          list.splice(list.indexOf(entry), 1);
          notify();
        };
      },
      inject: (_slot, callback) => callback(),
    },
    locale: {
      bind: (namespace) => (key) => {
        const dict = dictionaries.get(namespace);
        return (lang === 'en' ? dict?.en : dict?.zh)?.[key] ?? dict?.zh?.[key] ?? key;
      },
      register: (namespace, dicts) => {
        dictionaries.set(namespace, dicts);
        notify();
        return () => dictionaries.delete(namespace);
      },
      getLocale: () => ({ active: lang }),
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
  return {
    ctx,
    slot: (name: string): SlotEntry | undefined => slots.get(name)?.[0],
    lang: () => lang,
    setLang: (next: UiLang) => {
      lang = next;
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, next);
      } catch (error) {
        console.debug('[agent-mesh] language preference not saved:', error);
      }
      document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
      notify();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

type StandaloneHost = ReturnType<typeof createStandaloneHost>;
type View = 'workbench' | 'launch' | 'conversations';
const VIEWS: View[] = ['workbench', 'launch', 'conversations'];

/** The view lives in the URL hash so a reload or a bookmark lands on the same page. */
function viewFromHash(): View {
  const value = window.location.hash.replace(/^#/, '');
  return (VIEWS as string[]).includes(value) ? (value as View) : 'workbench';
}

function renderSlot(entry: SlotEntry | undefined) {
  if (!entry) return h('div', { className: 'am-standalone-empty' }, tr('host.standaloneEmpty'));
  const props = typeof entry.descriptor.inject === 'function' ? entry.descriptor.inject() : {};
  return h(entry.component as Parameters<typeof h>[0], (props ?? {}) as Record<string, unknown>);
}

/**
 * Three views. The workbench is DSH's board page (agents, sessions, live swarms, defaults, skills,
 * host); starting a swarm and its history get a page of their own; "conversations" reads what the
 * agents of a swarm said, mainly for swarms an external tool coordinates. DSH's settings section
 * is not mounted: it would only repeat a subset of the workbench tabs.
 */
function Shell(props: { host: StandaloneHost }) {
  const { host } = props;
  const [, setTick] = React.useState(0);
  const [view, setViewState] = React.useState<View>(viewFromHash);
  React.useEffect(() => host.subscribe(() => setTick((n: number) => n + 1)), [host]);
  React.useEffect(() => {
    const onHash = () => setViewState(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const setView = (next: View) => {
    setViewState(next);
    window.history.replaceState(null, '', next === 'workbench' ? window.location.pathname : `#${next}`);
  };
  // A swarm started from the launch page opens on the workbench. Creation time, not the count:
  // the list also grows when the page first loads the swarms that were already running.
  const enteredLaunchAt = React.useRef(0);
  if (view !== 'launch') enteredLaunchAt.current = 0;
  else if (!enteredLaunchAt.current) enteredLaunchAt.current = Date.now();
  const startedHere = useMeshStore((st) =>
    view === 'launch' && st.swarms.some((entry) => Date.parse(entry.swarm.createdAt) >= enteredLaunchAt.current));
  React.useEffect(() => {
    if (startedHere) setView('workbench');
  }, [startedHere]);
  const tab = (id: View, label: string) => h('button', {
    type: 'button', className: 'am-standalone-tab', 'data-active': String(view === id), onClick: () => setView(id),
  }, label);
  return h(
    'div',
    { className: 'am-standalone' },
    h(
      'header',
      { className: 'am-standalone-bar' },
      h('strong', { className: 'am-standalone-brand' }, tr('host.nav')),
      h('span', { className: 'am-standalone-badge' }, tr('host.standaloneBadge')),
      h('nav', { className: 'am-standalone-tabs' },
        tab('workbench', tr('host.standaloneViewWorkbench')),
        tab('launch', tr('host.standaloneViewLaunch')),
        tab('conversations', tr('host.standaloneViewConversations'))),
      h('button', {
        type: 'button',
        className: 'am-standalone-lang',
        title: tr('host.standaloneLanguageHint'),
        onClick: () => host.setLang(host.lang() === 'zh' ? 'en' : 'zh'),
      }, tr('host.standaloneLanguage')),
    ),
    h('main', { className: 'am-standalone-main', 'data-view': view },
      view === 'launch'
        ? h(StandaloneLaunch, { onOpenWorkbench: () => setView('workbench') })
        : view === 'conversations'
          ? h(SwarmConversations)
          : renderSlot(host.slot('main'))),
  );
}

setReact(ReactDefault as ReactModule);
setStandaloneHost(true);
const host = createStandaloneHost();
document.documentElement.lang = host.lang() === 'zh' ? 'zh-CN' : 'en';
const mod = createModule();
mod.apply?.(host.ctx);
const container = document.getElementById('agent-mesh-root');
if (container) createRoot(container).render(h(Shell, { host }));
