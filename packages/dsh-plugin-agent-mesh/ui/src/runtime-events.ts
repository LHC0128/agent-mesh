import type { AmServerEvent, MeshStore } from './ui-types.js';
import type { StartupSnapshot } from './contracts.js';

export function setStartup(store: MeshStore, startup: StartupSnapshot): void {
  store.startup = startup;
  store.startupReceivedAt = Date.now();
}

export function handleRuntimeEvent(ev: AmServerEvent, store: MeshStore): boolean {
  if (ev.type === 'startup_updated' && ev.startup) {
    setStartup(store, ev.startup);
  } else if (ev.type === 'approval_requested' && ev.approval) {
    const approval = ev.approval;
    if (!store.pendingApprovals.some((a) => a.id === approval.id)) {
      store.pendingApprovals = [...store.pendingApprovals, approval];
    }
  } else if (ev.type === 'approval_resolved') {
    store.pendingApprovals = store.pendingApprovals.filter((a) => a.id !== ev.approvalId);
  } else {
    return false;
  }
  if (ev.view) store.mergeSessionView(ev.view);
  store.scheduleNotify();
  return true;
}
