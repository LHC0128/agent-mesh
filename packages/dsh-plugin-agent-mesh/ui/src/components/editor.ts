/**
 * contenteditable mention/editor helpers.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmCaretTrigger, AmMentionPillOptions, AmMentionPillUpdate, AmMentionTrigger, AmMessageSegment, AmSerializedEditor, AmSwarmDraftSlot } from '../ui-composer-types.js';
import type { AmSwarmSlotPreference } from '../ui-models.js';
import { displayAdapterName, MARKS } from '../marks.js';
import { extractCaps, localizeOption } from '../config.js';
import { EFFORT_LABELS } from '../theme.js';
import type { AdapterDetailView, SwarmMemberRecord } from '../contracts.js';
import { tr } from '../i18n/index.js';

/** Detects an active `@query` immediately before the caret, including after CJK text or punctuation. */
export function matchMentionTrigger(beforeText: string): AmMentionTrigger | null {
  const source = String(beforeText || '');
  const match = /(?:^|[^A-Za-z0-9._%+-])@([^\s@]*)$/.exec(source);
  if (!match) return null;
  const query = match[1];
  return {
    query,
    atOffset: source.length - query.length - 1,
  };
}


/** Detects an active `$query` immediately before the caret (works at line start or mid-sentence). */
export function matchDollarTrigger(beforeText: string): AmMentionTrigger | null {
  const source = String(beforeText || '');
  const match = /(?:^|[^A-Za-z0-9._%+-])\$([\w:.-]*)$/.exec(source);
  if (!match) return null;
  const query = match[1];
  return {
    query,
    atOffset: source.length - query.length - 1,
  };
}


/** Computes payload slots and disambiguated display/prompt names when multiple slots share an adapter (e.g. 2x DSH). */
export function resolveSwarmSlots(slots: AmSwarmDraftSlot[] | undefined): {
  slotsPayload: AmSwarmSlotPreference[];
  labelById: Map<string, string>;
  tokenById: Map<string, string>;
} {
  const list = Array.isArray(slots) ? slots : [];
  const countByAdapter = new Map<string, number>();
  const usedNames = new Set<string>();
  for (const slot of list) {
    if (!slot?.adapterId) continue;
    countByAdapter.set(slot.adapterId, (countByAdapter.get(slot.adapterId) || 0) + 1);
    if (slot.name && slot.name.trim()) {
      usedNames.add(slot.name.trim().toLowerCase());
    }
  }
  const seqByAdapter = new Map<string, number>();
  const labelById = new Map<string, string>();
  const tokenById = new Map<string, string>();
  const slotsPayload: AmSwarmSlotPreference[] = [];
  for (const slot of list) {
    if (!slot?.adapterId) continue;
    const baseTitle = displayAdapterName(slot.adapterId);
    const total = countByAdapter.get(slot.adapterId) || 1;
    const idx = (seqByAdapter.get(slot.adapterId) || 0) + 1;
    seqByAdapter.set(slot.adapterId, idx);
    let effectiveName = (slot.name || '').trim();
    let displayLabel = effectiveName || (total > 1 ? `${baseTitle} #${idx}` : baseTitle);
    if (!effectiveName && total > 1) {
      let n = idx;
      while (usedNames.has(`${slot.adapterId}-${n}`.toLowerCase())) n += 1;
      effectiveName = `${slot.adapterId}-${n}`;
      usedNames.add(effectiveName.toLowerCase());
    }
    const promptToken = effectiveName ? `@${effectiveName}` : `@${baseTitle}`;
    labelById.set(slot.id, displayLabel);
    tokenById.set(slot.id, promptToken);
    slotsPayload.push({
      adapterId: slot.adapterId,
      ...(effectiveName ? { name: effectiveName } : {}),
      ...(slot.model ? { model: slot.model } : {}),
      ...(slot.reasoningEffort ? { reasoningEffort: slot.reasoningEffort } : {}),
      ...(slot.permission ? { permission: slot.permission } : {}),
      ...(slot.workspaceMode ? { workspaceMode: slot.workspaceMode } : {}),
    });
  }
  return { slotsPayload, labelById, tokenById };
}


export function buildSlotMetaSummary(
  slot: AmSwarmDraftSlot | null | undefined,
  adapters?: AdapterDetailView[],
): string {
  if (!slot) return '';
  const adapter = (adapters || []).find((a) => a.id === slot.adapterId);
  const caps = extractCaps(adapter, null);
  const parts: string[] = [];
  if (slot.model) {
    const hit = caps.models?.options?.find((m) => m.id === slot.model);
    parts.push(hit?.label || slot.model);
  }
  if (slot.reasoningEffort) {
    parts.push(localizeOption(EFFORT_LABELS, slot.reasoningEffort, slot.reasoningEffort));
  }
  if (slot.permission === 'read_only') parts.push(tr('common.modeReadOnly'));
  return parts.join(' · ');
}


function createLogoDomElement(adapterId: string, size = 14): Element | null {
  if (typeof document === 'undefined') return null;
  const id = adapterId === 'dsh-native' ? 'dsh' : adapterId;
  const mark = MARKS[id];
  if (!mark) {
    const span = document.createElement('span');
    span.className = 'am-logo-fallback';
    span.style.width = `${size}px`;
    span.style.height = `${size}px`;
    span.style.fontSize = `${Math.max(9, Math.round(size * 0.6))}px`;
    span.textContent = String(id || '?').slice(0, 1).toUpperCase();
    return span;
  }
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'am-logo');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (mark.image) {
    const img = document.createElementNS(SVG_NS, 'image');
    img.setAttribute('href', mark.image);
    img.setAttribute('width', '24');
    img.setAttribute('height', '24');
    svg.appendChild(img);
  } else if (mark.paths) {
    for (const part of mark.paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', part.d);
      p.setAttribute('fill', part.fill);
      svg.appendChild(p);
    }
  } else if (mark.d) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', mark.d);
    p.setAttribute('fill', mark.fill as string);
    if (mark.evenodd) p.setAttribute('fill-rule', 'evenodd');
    svg.appendChild(p);
  }
  return svg;
}


export function createMentionPillElement(opts: AmMentionPillOptions): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const span = document.createElement('span');
  span.className = 'am-mention-pill';
  span.setAttribute('contenteditable', 'false');
  span.setAttribute('data-kind', opts.kind || 'adapter');
  span.setAttribute('data-adapter', opts.adapterId || 'dsh');
  if (opts.slotId) span.setAttribute('data-slot-id', opts.slotId);
  if (opts.memberName) span.setAttribute('data-member-name', opts.memberName);
  span.setAttribute('data-open', String(Boolean(opts.open)));
  span.title =
    opts.title ||
    (opts.kind === 'member'
      ? tr('chat.chipMemberTitle', { member: opts.memberName || opts.label })
      : tr('chat.chipAgentTitle', { label: opts.label }));

  const logo = createLogoDomElement(opts.adapterId || 'dsh', 14);
  if (logo) span.appendChild(logo);

  const labelEl = document.createElement('span');
  labelEl.className = 'am-mention-label';
  labelEl.textContent = opts.label || '';
  span.appendChild(labelEl);

  const metaEl = document.createElement('span');
  metaEl.className = 'am-mention-meta';
  if (opts.meta) {
    metaEl.textContent = `· ${opts.meta}`;
  } else {
    metaEl.style.display = 'none';
  }
  span.appendChild(metaEl);

  if (opts.kind !== 'member') {
    const caretEl = document.createElement('span');
    caretEl.className = 'am-mention-caret';
    caretEl.textContent = '▾';
    span.appendChild(caretEl);
  }
  return span;
}


export function updateMentionPillElement(el: HTMLElement | null, opts: AmMentionPillUpdate): void {
  if (!el) return;
  el.setAttribute('data-open', String(Boolean(opts.open)));
  if (opts.title) el.title = opts.title;
  const labelEl = el.querySelector('.am-mention-label');
  if (labelEl && typeof opts.label === 'string') {
    labelEl.textContent = opts.label;
  }
  const metaEl = el.querySelector('.am-mention-meta') as HTMLElement | null;
  if (metaEl) {
    if (opts.meta) {
      metaEl.textContent = `· ${opts.meta}`;
      metaEl.style.display = '';
    } else {
      metaEl.textContent = '';
      metaEl.style.display = 'none';
    }
  }
}


export function serializeEditorNode(
  root: Node | null,
  slots?: AmSwarmDraftSlot[],
  adapters?: AdapterDetailView[],
): AmSerializedEditor {
  if (!root) return { text: '', segments: [], activeSlotIds: new Set<string>() };
  const { labelById, tokenById } = resolveSwarmSlots(slots);
  const slotById = new Map((slots || []).map((slot) => [slot.id, slot]));
  const activeSlotIds = new Set<string>();
  const segments: AmMessageSegment[] = [];
  const textParts: string[] = [];

  const pushText = (str: string): void => {
    if (!str) return;
    textParts.push(str);
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') prev.text += str;
    else segments.push({ type: 'text', text: str });
  };

  const walk = (node: Node): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        pushText(child.nodeValue || '');
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      if (el.classList && el.classList.contains('am-mention-pill')) {
        const kind = el.getAttribute('data-kind') || 'adapter';
        const adapterId = el.getAttribute('data-adapter') || 'dsh';
        if (kind === 'member') {
          const memberName = el.getAttribute('data-member-name') || '';
          const label = `@${memberName}`;
          textParts.push(label);
          segments.push({ type: 'member', memberName, adapterId, label });
        } else {
          const slotId = el.getAttribute('data-slot-id') || '';
          if (slotId) activeSlotIds.add(slotId);
          const slot = slotById.get(slotId);
          const label =
            (slotId && labelById.get(slotId)) ||
            el.querySelector?.('.am-mention-label')?.textContent ||
            displayAdapterName(adapterId);
          const token = (slotId && tokenById.get(slotId)) || `@${displayAdapterName(adapterId)}`;
          const meta = slot ? buildSlotMetaSummary(slot, adapters) : '';
          textParts.push(token);
          segments.push({ type: 'agent', slotId, adapterId, label, meta });
        }
        continue;
      }
      const tag = el.tagName;
      if (tag === 'BR') {
        pushText('\n');
        continue;
      }
      const isBlock = tag === 'DIV' || tag === 'P';
      if (isBlock && textParts.length > 0 && !textParts[textParts.length - 1].endsWith('\n')) {
        pushText('\n');
      }
      walk(child);
    }
  };

  walk(root);
  const rawText = textParts.join('').replace(/\u00a0/g, ' ');
  return { text: rawText, segments, activeSlotIds };
}


export function getCaretTriggerInfo(root: HTMLElement | null): AmCaretTrigger | null {
  if (typeof window === 'undefined' || !root) return null;
  const sel = window.getSelection?.();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return null;

  let textNode: Text | null = null;
  let offset = 0;
  if (range.startContainer.nodeType === 3) {
    textNode = range.startContainer as Text;
    offset = range.startOffset;
  } else if (range.startContainer.nodeType === 1 && range.startOffset > 0) {
    const prev = range.startContainer.childNodes[range.startOffset - 1];
    if (prev && prev.nodeType === 3) {
      textNode = prev as Text;
      offset = (prev.nodeValue || '').length;
    }
  }
  if (!textNode) return null;

  const beforeInNode = (textNode.nodeValue || '').slice(0, offset).replace(/\u00a0/g, ' ');
  const mention = matchMentionTrigger(beforeInNode);
  if (mention) {
    return {
      kind: 'mention',
      query: mention.query,
      node: textNode,
      startOffset: mention.atOffset,
      endOffset: offset,
    };
  }

  const dollar = matchDollarTrigger(beforeInNode);
  if (dollar) {
    return {
      kind: 'command',
      sigil: '$',
      query: dollar.query.toLowerCase(),
      node: textNode,
      startOffset: dollar.atOffset,
      endOffset: offset,
    };
  }

  // Check `/` slash command only when the entire content before caret has no pills and matches /^\/.../
  const hasPills = Boolean(root.querySelector?.('.am-mention-pill'));
  if (!hasPills) {
    const fullBefore = (root.textContent || '').slice(0, offset).replace(/\u00a0/g, ' ');
    if (fullBefore === beforeInNode) {
      const command = /^\/([\w:.-]*)$/.exec(beforeInNode);
      if (command) {
        return {
          kind: 'command',
          sigil: '/',
          query: command[1].toLowerCase(),
          node: textNode,
          startOffset: 0,
          endOffset: offset,
        };
      }
    }
  }
  return null;
}


export function parseMentionedMembers(
  text: string,
  members?: SwarmMemberRecord[],
): string[] {
  const source = String(text || '');
  if (!source) return [];
  const found: string[] = [];
  if (/(?:^|[^A-Za-z0-9._%+-])@(?:all|全体)(?=$|[^A-Za-z0-9_-])/i.test(source)) {
    found.push('all');
  }
  const sorted = [...(members || [])].sort((a, b) => b.name.length - a.name.length);
  for (const member of sorted) {
    const escaped = member.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^A-Za-z0-9._%+-])@${escaped}(?=$|[^A-Za-z0-9_-])`, 'i');
    if (re.test(source) && !found.includes(member.name)) {
      found.push(member.name);
    }
  }
  return found;
}


/** Orders swarm members in parent-child hierarchy (depth 0 -> 1 -> 2) so sub-agents sit under their spawner. */
export function sortMembersTree(members: SwarmMemberRecord[] | undefined): SwarmMemberRecord[] {
  const list = Array.isArray(members) ? members : [];
  const byName = new Map<string, SwarmMemberRecord>(list.map((m) => [m.name, m]));
  const children = new Map<string, SwarmMemberRecord[]>();
  const roots: SwarmMemberRecord[] = [];
  for (const member of list) {
    if (member.spawnedBy && byName.has(member.spawnedBy)) {
      const bucket = children.get(member.spawnedBy) || [];
      bucket.push(member);
      children.set(member.spawnedBy, bucket);
    } else {
      roots.push(member);
    }
  }
  const order = (a: SwarmMemberRecord, b: SwarmMemberRecord): number =>
    (a.depth || 0) - (b.depth || 0) ||
    (a.state === 'killed' ? 1 : 0) - (b.state === 'killed' ? 1 : 0) ||
    a.name.localeCompare(b.name);
  roots.sort(order);
  const out: SwarmMemberRecord[] = [];
  const visit = (node: SwarmMemberRecord): void => {
    out.push(node);
    const kids = (children.get(node.name) || []).slice().sort(order);
    for (const kid of kids) visit(kid);
  };
  for (const root of roots) visit(root);
  return out;
}
