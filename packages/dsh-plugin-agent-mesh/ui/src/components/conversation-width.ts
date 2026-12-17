/**
 * Draggable conversation-width handles for the Agent Mesh takeover.
 *
 * Mirrors native DSH WEB ConversationWidthControls: two pointer-captured strips beside the
 * transcript column, a shared localStorage preference (`dsh.conversation.contentWidth`), and
 * the host `--dsh-chat-user-width` / `--dsh-conversation-column-width` variables. The plugin
 * only renders the handles; the native width axis still owns the base measurement.
 */
import { h, React } from '../runtime.js';
import type { AmDomEvent } from '../ui-types.js';

export const CONVERSATION_WIDTH_KEY = 'dsh.conversation.contentWidth';
export const CONVERSATION_CONTENT_MIN = 640;
export const CONVERSATION_EDGE_BUDGET = 176;
const ADAPTIVE_MIN = 680;
const ADAPTIVE_MAX = 880;
const FALLBACK_LINE_PX = 16;

type HandleSide = 'left' | 'right';

interface WidthPointerEvent {
  button: number;
  pointerId: number;
  clientX: number;
  clientY: number;
  preventDefault(): void;
  currentTarget: HTMLElement;
}

interface WidthCancelEvent {
  currentTarget: HTMLElement;
}

interface WidthWheelEvent extends AmDomEvent {
  deltaY?: number;
  deltaMode?: number;
}

interface WidthDrag {
  active: boolean;
  pointerId: number;
  originX: number;
  latestX: number;
  appliedX: number;
  width: number;
  frame: number | null;
}

function widthStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch (error) {
    console.warn('[agent-mesh] conversation width storage unavailable:', error);
    return null;
  }
}

/** Read a valid persisted width preference, or null when absent or corrupt. */
export function readWidthPreference(storage: Storage | null = widthStorage()): number | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(CONVERSATION_WIDTH_KEY);
  } catch (error) {
    console.warn('[agent-mesh] could not read conversation width preference:', error);
    return null;
  }
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Persist one dragged width preference; returns false when storage refuses the write. */
export function writeWidthPreference(
  value: number,
  storage: Storage | null = widthStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(CONVERSATION_WIDTH_KEY, `${value}`);
    return true;
  } catch (error) {
    console.warn('[agent-mesh] could not save conversation width preference:', error);
    return false;
  }
}

/** Resolve the displayed content width for one measured conversation column. */
export function resolveContentWidth(columnWidth: number, preference: number | null): number {
  const max = Math.max(CONVERSATION_CONTENT_MIN, columnWidth - CONVERSATION_EDGE_BUDGET);
  if (preference !== null) return Math.min(Math.max(preference, CONVERSATION_CONTENT_MIN), max);
  return Math.max(ADAPTIVE_MIN, Math.min(columnWidth * 0.64, ADAPTIVE_MAX));
}

/**
 * Content-width change per pixel of outward pointer travel: a centered column grows from both
 * edges, while a scrollport that reserves inline-end padding pins the end edge (scale 1).
 */
function widthPerPixel(body: HTMLElement | null): number {
  if (!body || typeof getComputedStyle !== 'function') return 2;
  const scrollport = body.querySelector<HTMLElement>('[data-conversation-scroll]');
  if (!scrollport) return 2;
  const endInset = Number.parseFloat(getComputedStyle(scrollport).paddingInlineEnd);
  return endInset > 0 ? 1 : 2;
}

function conversationBody(target: HTMLElement): HTMLElement | null {
  return target.closest<HTMLElement>('[data-conversation-content]');
}

function applyDraggedWidth(target: HTMLElement, width: number): void {
  const body = conversationBody(target);
  if (!body) return;
  body.style.setProperty(
    '--dsh-chat-user-width',
    `${resolveContentWidth(body.offsetWidth, width)}px`,
  );
}

/** Re-publish the host width axis from the measured column and the saved preference. */
function publishWidths(target: HTMLElement): void {
  const body = conversationBody(target);
  if (!body) return;
  const column = body.offsetWidth;
  body.style.setProperty('--dsh-conversation-column-width', `${column}px`);
  const preference = readWidthPreference();
  if (preference === null) body.style.removeProperty('--dsh-chat-user-width');
  else {
    body.style.setProperty(
      '--dsh-chat-user-width',
      `${resolveContentWidth(column, preference)}px`,
    );
  }
}

/** Advance the live drag by the pointer travel since the last rendered step. */
function advanceDrag(target: HTMLElement, drag: WidthDrag, side: HandleSide): number {
  const dx = drag.latestX - drag.appliedX;
  drag.appliedX = drag.latestX;
  const outward = side === 'right' ? dx : -dx;
  drag.width += outward * widthPerPixel(conversationBody(target));
  applyDraggedWidth(target, drag.width);
  return drag.width;
}

function cancelDragFrame(drag: WidthDrag): void {
  if (drag.frame !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(drag.frame);
  }
  drag.frame = null;
}

/**
 * The two drag handles of an Agent Mesh takeover. Rendered inside `.am-mesh` roots that own a
 * transcript; the host hides native handles while this takeover is visible.
 */
export function ConversationWidthHandles() {
  const dragRef = React.useRef<WidthDrag | null>(null);
  const anchorRef = React.useRef<HTMLElement | null>(null);

  (React.useLayoutEffect ?? React.useEffect)(() => {
    const anchor = anchorRef.current;
    if (!anchor || typeof ResizeObserver === 'undefined') return undefined;
    const mesh = anchor.closest<HTMLElement>('.am-mesh');
    const body = conversationBody(anchor);
    if (!mesh || !body) return undefined;
    const sync = (): void => {
      const column = body.offsetWidth;
      if (column > 0) mesh.style.setProperty('--am-column-width', `${column}px`);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(body, { box: 'border-box' });
    return () => {
      observer.disconnect();
      mesh.style.removeProperty('--am-column-width');
    };
  }, []);

  const pointerDown = () => (event: WidthPointerEvent): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    if (typeof target.setPointerCapture === 'function') target.setPointerCapture(event.pointerId);
    const body = conversationBody(target);
    const column = body ? body.offsetWidth : 0;
    const drag: WidthDrag = {
      active: true,
      pointerId: event.pointerId,
      originX: event.clientX,
      latestX: event.clientX,
      appliedX: event.clientX,
      width: resolveContentWidth(column, readWidthPreference()),
      frame: null,
    };
    dragRef.current = drag;
    target.toggleAttribute('data-dragging', true);
  };

  const pointerMove = (side: HandleSide) => (event: WidthPointerEvent): void => {
    const drag = dragRef.current;
    if (!drag?.active) return;
    const target = event.currentTarget;
    if (typeof target.hasPointerCapture === 'function' && !target.hasPointerCapture(drag.pointerId)) return;
    if (typeof target.getBoundingClientRect === 'function' && typeof target.style.setProperty === 'function') {
      const box = target.getBoundingClientRect();
      target.style.setProperty('--am-width-handle-pointer-y', `${event.clientY - box.top}px`);
    }
    drag.latestX = event.clientX;
    const step = (): void => {
      drag.frame = null;
      advanceDrag(target, drag, side);
    };
    if (typeof requestAnimationFrame === 'function') {
      if (drag.frame === null) drag.frame = requestAnimationFrame(step);
    } else {
      step();
    }
  };

  const pointerUp = (side: HandleSide) => (event: WidthPointerEvent): void => {
    const drag = dragRef.current;
    if (!drag?.active) return;
    const target = event.currentTarget;
    if (typeof target.hasPointerCapture === 'function' && !target.hasPointerCapture(drag.pointerId)) return;
    drag.active = false;
    target.toggleAttribute('data-dragging', false);
    if (typeof target.releasePointerCapture === 'function') target.releasePointerCapture(drag.pointerId);
    cancelDragFrame(drag);
    drag.latestX = event.clientX;
    let committed: number | null = null;
    let saved = true;
    if (drag.latestX !== drag.originX) {
      committed = advanceDrag(target, drag, side);
      const body = conversationBody(target);
      saved = writeWidthPreference(resolveContentWidth(body ? body.offsetWidth : 0, committed));
    }
    publishWidths(target);
    if (committed !== null && !saved) applyDraggedWidth(target, committed);
  };

  const pointerCancel = (event: WidthCancelEvent): void => {
    const drag = dragRef.current;
    if (!drag?.active) return;
    drag.active = false;
    cancelDragFrame(drag);
    const target = event.currentTarget;
    target.toggleAttribute('data-dragging', false);
    publishWidths(target);
  };

  const wheel = (event: WidthWheelEvent): void => {
    if (event.ctrlKey || !event.deltaY) return;
    const mesh = event.currentTarget.closest('.am-mesh');
    const scroller = mesh ? mesh.querySelector<HTMLElement>('.am-mesh-body') : null;
    if (!scroller) return;
    let delta = event.deltaY;
    if (event.deltaMode === 1) {
      const lineHeight = typeof getComputedStyle === 'function'
        ? Number.parseFloat(getComputedStyle(scroller).lineHeight)
        : Number.NaN;
      delta *= Number.isFinite(lineHeight) ? lineHeight : FALLBACK_LINE_PX;
    } else if (event.deltaMode === 2) {
      delta *= scroller.clientHeight;
    }
    if (typeof scroller.scrollBy === 'function') scroller.scrollBy({ top: delta });
    else scroller.scrollTop += delta;
  };

  const handle = (side: HandleSide): unknown => h(
    'div',
    {
      className: 'am-width-handle',
      'data-am-width-handle': side,
      'data-side': side,
      ...(side === 'left' ? { ref: anchorRef } : {}),
      onPointerDown: pointerDown(),
      onPointerMove: pointerMove(side),
      onPointerUp: pointerUp(side),
      onPointerCancel: pointerCancel,
      onLostPointerCapture: pointerCancel,
      onWheel: wheel,
    },
  );

  return h(React.Fragment, null, handle('left'), handle('right'));
}
