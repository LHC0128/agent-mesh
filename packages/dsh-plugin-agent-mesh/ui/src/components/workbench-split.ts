/**
 * Two-column layout of the full-canvas swarm workbench with a draggable divider. The left share is
 * remembered per browser; double-click (or Home) restores the default, arrow keys nudge it.
 */
import { h, React } from '../runtime.js';
import { tr } from '../i18n/index.js';

const SPLIT_STORAGE_KEY = 'agent-mesh.workbench.split';
const DEFAULT_SPLIT = 57;
const MIN_SPLIT = 30;
const MAX_SPLIT = 80;

function clampSplit(value: number): number {
  return Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, Math.round(value * 10) / 10));
}

function readSplit(): number {
  try {
    const saved = Number(globalThis.localStorage?.getItem(SPLIT_STORAGE_KEY));
    return Number.isFinite(saved) && saved > 0 ? clampSplit(saved) : DEFAULT_SPLIT;
  } catch (error) {
    console.debug('[agent-mesh] workbench split preference unavailable:', error);
    return DEFAULT_SPLIT;
  }
}

function saveSplit(value: number): void {
  try {
    globalThis.localStorage?.setItem(SPLIT_STORAGE_KEY, String(value));
  } catch (error) {
    console.debug('[agent-mesh] workbench split preference not saved:', error);
  }
}

interface PointerLike {
  clientX: number;
  preventDefault(): void;
}

export function WorkbenchSplit(props: { left: unknown; right: unknown }) {
  const [split, setSplit] = React.useState<number>(readSplit);
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = React.useState(false);

  const update = (next: number, persist: boolean) => {
    const value = clampSplit(next);
    setSplit(value);
    if (persist) saveSplit(value);
  };

  const onPointerDown = (event: PointerLike) => {
    const grid = gridRef.current;
    if (!grid) return;
    event.preventDefault();
    const rect = grid.getBoundingClientRect();
    let latest = split;
    setDragging(true);
    const move = (e: PointerEvent) => {
      latest = clampSplit(((e.clientX - rect.left) / rect.width) * 100);
      setSplit(latest);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDragging(false);
      saveSplit(latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onKeyDown = (event: { key: string; preventDefault(): void }) => {
    if (event.key === 'ArrowLeft') update(split - 2, true);
    else if (event.key === 'ArrowRight') update(split + 2, true);
    else if (event.key === 'Home') update(DEFAULT_SPLIT, true);
    else return;
    event.preventDefault();
  };

  return h(
    'div',
    {
      ref: gridRef,
      className: 'am-workbench-full-grid am-workbench-split',
      'data-role': 'dual-pane-workbench',
      'data-dragging': String(dragging),
      style: { '--am-split': `${split}%` },
    },
    h('div', { className: 'am-workbench-graph-col' }, props.left),
    h('div', {
      className: 'am-workbench-splitter',
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-valuemin': MIN_SPLIT,
      'aria-valuemax': MAX_SPLIT,
      'aria-valuenow': split,
      'aria-label': tr('swarm.workbenchSplitter'),
      title: tr('swarm.workbenchSplitterTitle'),
      tabIndex: 0,
      onPointerDown,
      onDoubleClick: () => update(DEFAULT_SPLIT, true),
      onKeyDown,
    }),
    h('div', { className: 'am-workbench-side-col' }, props.right),
  );
}
