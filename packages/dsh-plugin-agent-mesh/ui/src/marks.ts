import { h } from './runtime.js';
import { portraits } from './portraits/variants.js';
import { sceneUrl, type PortraitScene } from './portraits/scenes.js';

export function pixelMascotUrl(adapterId: string): string | undefined {
  const id = adapterId === 'dsh' || adapterId === 'dsh-native' ? 'deepseek' : adapterId;
  return portraits.get(id);
}

interface AgentFaceProps {
  adapterId: string;
  scene?: PortraitScene;
  size?: number;
  className?: string;
  title?: string;
}

export function AgentFace(props: AgentFaceProps) {
  const size = props.size || 20;
  const src = (props.scene ? sceneUrl(props.adapterId, props.scene) : undefined) ?? pixelMascotUrl(props.adapterId);
  if (!src) {
    return h(
      'span',
      { className: 'am-logo-fallback', style: { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.6)) } },
      String(props.adapterId || '?').slice(0, 1).toUpperCase(),
    );
  }
  return h('img', {
    className: `am-mascot${props.className ? ` ${props.className}` : ''}`,
    'data-portrait': props.adapterId,
    'data-scene': props.scene,
    title: props.title || displayAdapterName(props.adapterId),
    src, alt: '', draggable: false, width: size, height: size,
  });
}

export function AgentLogo(props: AgentFaceProps) {
  return AgentFace({ ...props, size: props.size || 16 });
}

export function SwarmIcon() {
  return h(
    'svg',
    { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true },
    h('path', { d: 'M8 3 3 12.5h10Z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 }),
    h('circle', { cx: 8, cy: 3, r: 2.3 }),
    h('circle', { cx: 3, cy: 12.5, r: 2.3 }),
    h('circle', { cx: 13, cy: 12.5, r: 2.3 }),
  );
}

export function AgentMeshNavIcon(props: { size?: number }) {
  const size = props.size || 16;
  return h(
    'svg',
    {
      width: size, height: size, viewBox: '0 0 16 16',
      fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
    },
    h('path', { d: 'M2.5 11.5v-7M3.56 4.06 8 8.5l4.44-4.44M13.5 4.5v7' }),
    h('circle', { cx: 2.5, cy: 3, r: 1.5 }),
    h('circle', { cx: 13.5, cy: 3, r: 1.5 }),
    h('circle', { cx: 2.5, cy: 13, r: 1.5 }),
    h('circle', { cx: 13.5, cy: 13, r: 1.5 }),
    h('circle', { cx: 8, cy: 8.5, r: 2, fill: 'currentColor', stroke: 'none' }),
  );
}

export function displayAdapterName(id: string, title?: string): string {
  if (id === 'qoder') return 'Qoder CLI';
  if (id === 'antigravity') return 'Antigravity';
  if (id === 'dsh') return 'DeepSeek Harness';
  if (id === 'codex') return 'Codex';
  if (id === 'claude') return 'Claude Code';
  if (id === 'minimax') return 'MiniMax Code';
  return title || id;
}


export function FolderIcon(props: { size?: number }) {
  const size = (props && props.size) || 14;
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('path', { d: 'M2.2 4.4c0-.66.54-1.2 1.2-1.2h3l1.3 1.4h4.9c.66 0 1.2.54 1.2 1.2v5.8c0 .66-.54 1.2-1.2 1.2H3.4c-.66 0-1.2-.54-1.2-1.2V4.4Z' }),
  );
}


export function BranchIcon(props: { size?: number }) {
  const size = (props && props.size) || 14;
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('circle', { cx: 4.5, cy: 3.5, r: 1.5 }),
    h('circle', { cx: 4.5, cy: 12.5, r: 1.5 }),
    h('circle', { cx: 11.5, cy: 5.5, r: 1.5 }),
    h('path', { d: 'M4.5 5v6M11.5 7c0 2.2-1.8 3.5-7 3.5' }),
  );
}


export function ShieldIcon(props: { size?: number }) {
  const size = (props && props.size) || 14;
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('path', { d: 'M8 2.2 12.8 4v3.8c0 2.8-1.9 4.9-4.8 6-2.9-1.1-4.8-3.2-4.8-6V4L8 2.2Z' }),
  );
}


/** Native DSH send arrow (16x16 grid, matching InputBar `.primary`). */
export function SendIcon(props?: { size?: number }) {
  const size = (props && props.size) || 16;
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      'aria-hidden': true,
    },
    h('path', {
      d: 'M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z',
      fill: 'currentColor',
    }),
  );
}


/** Native DSH stop square (16x16 grid, matching InputBar `.primary`). */
export function StopIcon(props?: { size?: number }) {
  const size = (props && props.size) || 16;
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      'aria-hidden': true,
    },
    h('rect', {
      x: 3,
      y: 3,
      width: 10,
      height: 10,
      rx: 3,
      fill: 'currentColor',
    }),
  );
}


/** Native DSH in-flight sending arc spinner (16x16 grid, matching InputBar `.sendingSpinner`). */
export function SendSpinnerIcon(props?: { size?: number }) {
  const size = (props && props.size) || 16;
  return h(
    'svg',
    {
      className: 'am-send-spinner',
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      'aria-hidden': true,
    },
    h('circle', {
      cx: 8,
      cy: 8,
      r: 6,
      fill: 'none',
      stroke: 'currentColor',
      strokeOpacity: 0.35,
      strokeWidth: 2,
    }),
    h('path', {
      d: 'M8 2a6 6 0 0 1 6 6',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
    }),
  );
}
