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

let hostMarkdownText: HostMarkdownTextComponent | null = null;

export let UserMessageBubble: unknown;
export let DisclosureRow: unknown;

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
  hostMarkdownText = UserMessageBubble = DisclosureRow = null;
  for (const spec of ['@deepseek-ai/dsh-client-ui-primitives/client', '@deepseek-ai/dsh-client-ui-primitives']) {
    try {
      const mod = require(spec);
      if (!mod || typeof mod !== 'object') continue;
      if ('MarkdownText' in mod && isReactComponentType<HostMarkdownTextProps>(mod.MarkdownText)) hostMarkdownText ??= mod.MarkdownText;
      if ('UserMessageBubble' in mod && isReactComponentType(mod.UserMessageBubble)) UserMessageBubble ??= mod.UserMessageBubble;
      if ('DisclosureRow' in mod && isReactComponentType(mod.DisclosureRow)) DisclosureRow ??= mod.DisclosureRow;
      if (hostMarkdownText && UserMessageBubble && DisclosureRow) break;
    } catch (error) {
      console.debug?.(`[agent-mesh] optional host module '${spec}' unavailable:`, error);
    }
  }
}

export function hostCapabilities() {
  return { MarkdownText: !!hostMarkdownText, UserMessageBubble: !!UserMessageBubble, DisclosureRow: !!DisclosureRow };
}

export function getHostMarkdownText(): HostMarkdownTextComponent | null {
  return hostMarkdownText;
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

/** React.memo when the host provides it; created lazily by each component's getter. */
export const memoComponent: AmMemoComponent = (fn) => {
  const runtime = getReact();
  return typeof runtime.memo === 'function' ? runtime.memo(fn) : fn;
};
