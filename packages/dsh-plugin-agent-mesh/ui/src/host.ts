/**
 * Host (DSH web) services the panel talks to, plus the mutable bindings apply() fills in.
 *
 * appCtx and the injected service handles are assigned from apply(); exports stay live bindings
 * so every consumer reads the current value instead of a stale import.
 */
import type {
  AmHostContext,
  AmLayoutService,
  AmSessionsService,
  AmUiWorkspaceService,
  AmWorkspacesService,
} from './ui-types.js';

export let appCtx: AmHostContext | null = null;
export let injectedSessionsSvc: AmSessionsService | null = null;
export let injectedWorkspacesSvc: AmWorkspacesService | null = null;
export let injectedUiWorkspaceSvc: AmUiWorkspaceService | null = null;
export let injectedLayoutSvc: AmLayoutService | null = null;

export function setAppCtx(ctx: AmHostContext | null): void {
  appCtx = ctx;
}

export function setInjectedSessionsSvc(value: AmSessionsService | null): void {
  injectedSessionsSvc = value;
}

export function setInjectedWorkspacesSvc(value: AmWorkspacesService | null): void {
  injectedWorkspacesSvc = value;
}

export function setInjectedUiWorkspaceSvc(value: AmUiWorkspaceService | null): void {
  injectedUiWorkspaceSvc = value;
}

export function setInjectedLayoutSvc(value: AmLayoutService | null): void {
  injectedLayoutSvc = value;
}

export function getSessionsService(ctx?: AmHostContext | null): AmSessionsService | null {
  return (
    ctx?.get?.('sessions') ||
    ctx?.sessions ||
    injectedSessionsSvc ||
    appCtx?.get?.('sessions') ||
    appCtx?.sessions ||
    null
  ) as AmSessionsService | null;
}

export function getWorkspacesService(ctx?: AmHostContext | null): AmWorkspacesService | null {
  return (
    ctx?.get?.('workspaces') ||
    ctx?.workspaces ||
    injectedWorkspacesSvc ||
    appCtx?.get?.('workspaces') ||
    appCtx?.workspaces ||
    null
  ) as AmWorkspacesService | null;
}

export function getUiWorkspaceService(ctx?: AmHostContext | null): AmUiWorkspaceService | null {
  return (
    ctx?.get?.('uiWorkspace') ||
    ctx?.uiWorkspace ||
    injectedUiWorkspaceSvc ||
    appCtx?.get?.('uiWorkspace') ||
    appCtx?.uiWorkspace ||
    null
  ) as AmUiWorkspaceService | null;
}

export function getLayoutService(ctx?: AmHostContext | null): AmLayoutService | null {
  return (
    ctx?.get?.('layout') ||
    ctx?.layout ||
    injectedLayoutSvc ||
    appCtx?.get?.('layout') ||
    appCtx?.layout ||
    null
  ) as AmLayoutService | null;
}
