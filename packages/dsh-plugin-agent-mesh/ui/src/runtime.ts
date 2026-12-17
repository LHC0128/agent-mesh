/**
 * Lazy React access for the panel bundle.
 *
 * The host calls window.__ModuleLoader__.load({ factory }) and only the factory receives
 * `require`. setReact() therefore runs before createModule(), and modules must never touch
 * React at module-evaluation time (an ESM import is evaluated before the factory runs).
 * Everything goes through h()/memoComponent()/the exported React binding, which is only ever
 * dereferenced from inside render or event code.
 */
import type { AmCreateElement, AmMemoComponent, AmNode, ReactModule } from './ui-types.js';

/** Set once by the loader factory. Read only from component code (never at import time). */
export let React: ReactModule;

let reactReady = false;

export interface HostMarkdownTextProps {
  text: string;
  /** Host parser runs incrementally only while set; default false re-parses the whole answer. */
  streaming?: boolean;
  labels?: {
    code?: {
      copyLabel?: string;
      copiedLabel?: string;
      toolbarLabels?: {
        codeLabel?: string;
        wrapLabel?: string;
        unwrapLabel?: string;
      };
    };
    footnotes?: string;
  };
}

export type HostMarkdownTextComponent = (props: HostMarkdownTextProps) => AmNode;

/**
 * Host UI primitives this panel renders when the host exposes them. The host package calls its
 * entity exports a shrinking historical exception, so every caller keeps a fallback and every
 * shape below is the minimal subset we pass (copied from the package's own TypeScript sources).
 */
type HostComponent<P> = (props: P) => AmNode;
interface HostCodeToolbarLabels { codeLabel: string; wrapLabel: string; unwrapLabel: string }
export interface HostTerminalBlockLabels {
  commandLine: (line: number) => string; signal: (signal: string) => string; exitCode: (code: number) => string;
  noExitCode: string; running: string; failed: string; done: string; copy: string; copied: string;
  noOutput: string; collapse: string; collapseAria: string;
  expand: (hidden: number) => string; expandAria: (hidden: number) => string;
}
export type HostStateDotState = 'done' | 'warning' | 'ongoing' | 'error' | 'idle';
export interface HostMenuItem {
  id: string;
  label: AmNode;
  disabled?: boolean;
  icon?: AmNode;
  submenu?: readonly HostMenuEntry[];
}
export type HostMenuEntry = HostMenuItem | { type: 'separator'; id: string } | { type: 'label'; id: string; text: string };
export interface HostUiComponents {
  MarkdownText: HostComponent<HostMarkdownTextProps>;
  UserMessageBubble: HostComponent<Record<string, unknown>>;
  DisclosureRow: HostComponent<{
    icon: AmNode; title: AmNode; open: boolean; expandable: boolean; onToggle: () => void;
    running?: boolean; expandOnRowClick?: boolean; headerAccessory?: AmNode; children?: AmNode; className?: string;
  }>;
  DiffBlock: HostComponent<{
    diffs: Array<{ path: string; oldText: string | null; newText: string }>;
    labels: HostCodeToolbarLabels & {
      copy: string; copied: string; collapse: string; collapseAria: string;
      expand: (hidden: number) => string; expandAria: (hidden: number) => string;
    };
    maxLines?: number; className?: string;
  }>;
  CodeBlock: HostComponent<{
    code: string; lang?: string; copyLabel: string; copiedLabel: string;
    toolbarLabels?: HostCodeToolbarLabels; className?: string;
  }>;
  StateDot: HostComponent<{ state: HostStateDotState; size?: number; appearance?: 'dot' | 'step'; className?: string }>;
  QuotePreview: HostComponent<{
    text: string;
    summary?: { label: string; title: string; detail?: string; body?: string };
    removal?: { label: string; onRemove: () => void };
  }>;
  Menu: HostComponent<{
    open: boolean; anchor: AmNode; items: readonly HostMenuEntry[]; onClose: () => void;
    onSelect: (id: string) => void; selectedIds?: readonly string[]; submenuBackLabel?: string;
    side?: 'bottom' | 'top' | 'right'; align?: 'start' | 'end'; autoFocus?: boolean; className?: string;
  }>;
  Switch: HostComponent<{ checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; title?: string; className?: string }>;
  Checkbox: HostComponent<{ checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; title?: string; className?: string }>;
  Tag: HostComponent<{ tone?: string; className?: string; children?: AmNode }>;
  ConnectionIndicator: HostComponent<{
    state: 'disconnected' | 'connecting' | 'recovered' | undefined;
    disconnectedLabel: string; connectingLabel: string; recoveredLabel: string;
    reconnectActionLabel: string; restartActionLabel: string; onReconnect: () => void;
  }>;
  TerminalBlock: HostComponent<{
    command: string; output?: string; cwd?: string; exitCode?: number | null; running?: boolean;
    copyText?: string; maxLines?: number; className?: string; labels: HostTerminalBlockLabels;
  }>;
  TextShimmer: HostComponent<{ active?: boolean; className?: string; children?: AmNode }>;
  PathLabel: HostComponent<{ path: string; className?: string }>;
  IconChevronDownOutlineRegular: HostComponent<{ size?: number; className?: string }>;
  IconChevronUpOutlineRegular: HostComponent<{ size?: number; className?: string }>;
  IconCloseOutlineRegular: HostComponent<{ size?: number; className?: string }>;
}
export type HostUiName = keyof HostUiComponents;
const HOST_UI_NAMES: readonly HostUiName[] = [
  'MarkdownText', 'UserMessageBubble', 'DisclosureRow', 'DiffBlock', 'CodeBlock', 'StateDot', 'QuotePreview',
  'Menu', 'Switch', 'Checkbox', 'Tag', 'ConnectionIndicator', 'TerminalBlock', 'TextShimmer', 'PathLabel',
  'IconChevronDownOutlineRegular', 'IconChevronUpOutlineRegular', 'IconCloseOutlineRegular',
];

let hostUi: Partial<HostUiComponents> = {};

/** `relativeTime(from, now)` from the host: the bucket only; the caller owns the wording. */
export type HostRelativeTime = (from: number, now: number) => { unit: 'now' | 'minutes' | 'hours' | 'days' | 'months' | 'years'; n: number };
let hostRelativeTimeFn: HostRelativeTime | null = null;

function isReactComponentType<P>(value: unknown): value is (props: P) => AmNode {
  return (
    typeof value === 'function' ||
    (typeof value === 'object' && value !== null && '$$typeof' in value &&
      (value.$$typeof === Symbol.for('react.memo') || value.$$typeof === Symbol.for('react.forward_ref') ||
       value.$$typeof === Symbol.for('react.lazy')))
  );
}

/** Public aliases can expose different subsets. Never lose a working primitive on fallback. */
export function loadHostPrimitives(require: (id: string) => unknown): void {
  const found: Partial<Record<HostUiName, unknown>> = {};
  for (const spec of ['@deepseek-ai/dsh-client-ui-primitives/client', '@deepseek-ai/dsh-client-ui-primitives']) {
    try {
      const mod = require(spec);
      if (!mod || typeof mod !== 'object') continue;
      for (const name of HOST_UI_NAMES) {
        const value: unknown = Reflect.get(mod, name);
        if (found[name] === undefined && isReactComponentType(value)) found[name] = value;
      }
      const relative: unknown = Reflect.get(mod, 'relativeTime');
      if (!hostRelativeTimeFn && typeof relative === 'function') hostRelativeTimeFn = relative as HostRelativeTime;
      if (HOST_UI_NAMES.every((name) => found[name] !== undefined)) break;
    } catch (error) {
      console.debug?.(`[agent-mesh] optional host module '${spec}' unavailable:`, error);
    }
  }
  hostUi = found as Partial<HostUiComponents>;
}

/** The host component, or null when this host does not expose it (callers render their fallback). */
export function hostUiComponent<K extends HostUiName>(name: K): HostUiComponents[K] | null {
  return hostUi[name] ?? null;
}

export function hostRelativeTime(): HostRelativeTime | null {
  return hostRelativeTimeFn;
}

export function hostCapabilities(): Record<HostUiName, boolean> {
  return Object.fromEntries(HOST_UI_NAMES.map((name) => [name, hostUi[name] !== undefined])) as Record<HostUiName, boolean>;
}

export function getHostMarkdownText(): HostMarkdownTextComponent | null {
  return hostUiComponent('MarkdownText');
}

export function setReact(value: ReactModule): void {
  React = value;
  reactReady = true;
}

export function getReact(): ReactModule {
  if (!reactReady) {
    throw new Error('[agent-mesh] React used before setReact(); the host factory must run first');
  }
  return React;
}

/** React.createElement, deferred so importing a component module never calls into React. */
type RawCreateElement = (type: unknown, props?: unknown, ...children: AmNode[]) => AmNode;

export const h: AmCreateElement = ((
  type: unknown,
  props?: unknown,
  ...children: AmNode[]
) => (getReact().createElement as unknown as RawCreateElement)(type, props, ...children)) as AmCreateElement;

/**
 * createElement for host primitives. Their props reuse DOM names with other meanings (a node
 * `title`, `onChange(next: boolean)`), so they are typed by the primitive, not by AmElementProps.
 */
export function hostEl<P>(type: (props: P) => AmNode, props: P, ...children: AmNode[]): AmNode {
  return (getReact().createElement as unknown as RawCreateElement)(type, props, ...children);
}

/** React.memo when the host provides it; created lazily by each component's getter. */
export const memoComponent: AmMemoComponent = (fn) => {
  const runtime = getReact();
  return typeof runtime.memo === 'function' ? runtime.memo(fn) : fn;
};
