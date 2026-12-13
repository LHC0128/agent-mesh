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
