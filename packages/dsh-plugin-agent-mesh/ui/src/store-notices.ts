/**
 * Notice queue slice of the mesh store: every failed operation becomes one labelled toast.
 *
 * A toast names the operation that failed (its `source`), so two failures never overwrite each
 * other. A repeat of the same source and message folds into the existing entry and counts up, the
 * queue keeps the newest MAX_TOASTS entries, and a later success of the same operation clears its
 * stale entries (`clearErrors`). The realtime link is not a notice: its state is `sseState`.
 */
import { describeError } from './api.js';
import type { AmToast, AmToastOptions, MeshStore } from './ui-types.js';
import { tr } from './i18n/index.js';

export const MAX_TOASTS = 5;

let toastSeq = 0;

/** Pure queue update: dedupes by source + message, moves the repeat to the end, caps the length. */
export function upsertToast(
  list: AmToast[],
  source: string,
  message: string,
  options: AmToastOptions = {},
): AmToast[] {
  const index = list.findIndex((toast) => toast.source === source && toast.message === message);
  const previous = index >= 0 ? list[index] : null;
  toastSeq += 1;
  const entry: AmToast = {
    id: previous?.id ?? `toast-${toastSeq}`,
    source,
    message,
    level: options.level ?? 'error',
    at: Date.now(),
    count: (previous?.count ?? 0) + 1,
    ...(options.retry ? { retry: options.retry } : {}),
  };
  const rest = index >= 0 ? list.filter((_, position) => position !== index) : list;
  return [...rest, entry].slice(-MAX_TOASTS);
}

export const noticeSlice = {
  showError(source, text, options) {
    if (!text) {
      this.clearErrors(source);
      return;
    }
    this.toasts = upsertToast(this.toasts, source, text, options);
    this.notify();
  },

  /** Plain-language failure: the server text is only kept when it maps to a known hint. */
  reportError(source, error, options = {}) {
    this.showError(source, describeError(error, options.fallback || tr('common.sourceFailed', { source })), options);
  },

  /** Swarm start failures are written for the user; the sanitised hint would hide the reason. */
  reportServerError(source, error, options = {}) {
    const lead = options.fallback || tr('common.sourceFailed', { source });
    const raw = error instanceof Error ? error.message : String(error ?? '');
    this.showError(source, raw ? tr('common.leadWithDetail', { lead, raw }) : lead, options);
  },

  clearErrors(source) {
    const next = this.toasts.filter((toast) => toast.source !== source);
    if (next.length === this.toasts.length) return;
    this.toasts = next;
    this.notify();
  },

  dismissToast(id) {
    const next = this.toasts.filter((toast) => toast.id !== id);
    if (next.length === this.toasts.length) return;
    this.toasts = next;
    this.notify();
  },

  /**
   * Runs the failed operation again. The entry leaves the queue first: the operation reports its
   * own failure, so a second failure comes back as a fresh entry and a success leaves nothing.
   */
  async retryToast(id) {
    const toast = this.toasts.find((entry) => entry.id === id);
    if (!toast?.retry) return;
    this.dismissToast(id);
    try {
      await toast.retry();
    } catch (error) {
      this.reportError(toast.source, error, { retry: toast.retry, level: toast.level });
    }
  },
} satisfies Partial<MeshStore> & ThisType<MeshStore>;
