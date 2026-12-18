/**
 * Host (DSH web) services the panel talks to, plus the mutable bindings apply() fills in.
 *
 * appCtx and the injected service handles are assigned from apply(); exports stay live bindings
 * so every consumer reads the current value instead of a stale import.
 */
import type {
  AmBetterSidebarService,
  AmHostContext,
  AmLayoutService,
  AmSessionReference,
  AmSessionsService,
  AmSidebarRightService,
  AmUiWorkspaceService,
  AmWorkspacesService,
} from './ui-types.js';

export let appCtx: AmHostContext | null = null;
/** True when agent-mesh-host serves the panel itself (no DSH chat, sidebar or sessions). */
export let standaloneHost = false;

export function setStandaloneHost(value: boolean): void {
  standaloneHost = value;
}
export let injectedSessionsSvc: AmSessionsService | null = null;
export let injectedWorkspacesSvc: AmWorkspacesService | null = null;
export let injectedUiWorkspaceSvc: AmUiWorkspaceService | null = null;
export let injectedLayoutSvc: AmLayoutService | null = null;
export let injectedSidebarRightSvc: AmSidebarRightService | null = null;
export let injectedBetterSidebarSvc: AmBetterSidebarService | null = null;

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

export function setInjectedSidebarRightSvc(value: AmSidebarRightService | null): void {
  injectedSidebarRightSvc = value;
}

export function setInjectedBetterSidebarSvc(value: AmBetterSidebarService | null): void {
  injectedBetterSidebarSvc = value;
}

function readCtxService(target: AmHostContext | null | undefined, id: string): unknown {
  if (!target) return undefined;
  try {
    return target.get?.(id);
  } catch (error) {
    console.warn(`[agent-mesh] host service lookup '${id}' failed:`, error);
    return undefined;
  }
}

export function getSessionsService(ctx?: AmHostContext | null): AmSessionsService | null {
  return (
    readCtxService(ctx, 'sessions') ||
    ctx?.sessions ||
    injectedSessionsSvc ||
    readCtxService(appCtx, 'sessions') ||
    appCtx?.sessions ||
    null
  ) as AmSessionsService | null;
}

export function getWorkspacesService(ctx?: AmHostContext | null): AmWorkspacesService | null {
  return (
    readCtxService(ctx, 'workspaces') ||
    ctx?.workspaces ||
    injectedWorkspacesSvc ||
    readCtxService(appCtx, 'workspaces') ||
    appCtx?.workspaces ||
    null
  ) as AmWorkspacesService | null;
}

export function getUiWorkspaceService(ctx?: AmHostContext | null): AmUiWorkspaceService | null {
  return (
    readCtxService(ctx, 'uiWorkspace') ||
    ctx?.uiWorkspace ||
    injectedUiWorkspaceSvc ||
    readCtxService(appCtx, 'uiWorkspace') ||
    appCtx?.uiWorkspace ||
    null
  ) as AmUiWorkspaceService | null;
}

export function getLayoutService(ctx?: AmHostContext | null): AmLayoutService | null {
  return (
    readCtxService(ctx, 'layout') ||
    ctx?.layout ||
    injectedLayoutSvc ||
    readCtxService(appCtx, 'layout') ||
    appCtx?.layout ||
    null
  ) as AmLayoutService | null;
}

export function getSidebarRightService(ctx?: AmHostContext | null): AmSidebarRightService | null {
  return (
    readCtxService(ctx, 'sidebarRight') ||
    injectedSidebarRightSvc ||
    readCtxService(appCtx, 'sidebarRight') ||
    null
  ) as AmSidebarRightService | null;
}

export function getBetterSidebarService(ctx?: AmHostContext | null): AmBetterSidebarService | null {
  return (
    readCtxService(ctx, 'betterSidebar') ||
    injectedBetterSidebarSvc ||
    readCtxService(appCtx, 'betterSidebar') ||
    null
  ) as AmBetterSidebarService | null;
}

/** Creates a DSH session in `workspaceId` through the app context; a host without one is an error. */
export async function createWorkspaceSession(workspaceId: string): Promise<unknown> {
  const sessions = appCtx?.get?.('sessions');
  if (!sessions?.create) throw new Error('DSH sessions service has no create()');
  return sessions.create({ workspaceId });
}

/** Renames the session behind a `sessions.using` reference; a session without rename() is an error. */
export function renameReferencedSession(reference: AmSessionReference, title: string): unknown {
  const { session } = reference.binding;
  if (!session.rename) throw new Error('DSH session has no rename()');
  return session.rename(title);
}
