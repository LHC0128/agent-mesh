/**
 * the resident mesh composer.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmPromptCapabilities, AmPromptContent } from '../ui-models.js';
import type { AmAttachment, AmCaretTrigger, AmCaretTriggerMention, AmComposerCommandItem, AmComposerMenu, AmComposerMenuItem, AmComposerMenuMention, AmDisplayAttachment, AmMessageSegment, AmQueueItem, AmSerializedEditor, AmSwarmDraft } from '../ui-composer-types.js';
import type { AmDomEvent, AmNode } from '../ui-types.js';
import { store, useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import { ErrorRow, useDismissPopover } from './common.js';
import { buildSlotMetaSummary, createMentionPillElement, getCaretTriggerInfo, resolveSwarmSlots, serializeEditorNode, sortMembersTree, updateMentionPillElement } from './editor.js';
import { focusEditorAtEnd } from '../composer-draft.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { commandInsertText, commandLabel, filterCommandsBySigil, matchCommandItems, RAW_NAME_STYLE, SKILL_CONFIDENCE_LABELS, SKILL_SCOPE_LABELS, SKILL_SCOPE_STYLE, skillCatalogStatusNode, skillTagStyle } from '../skill-catalog-state.js';
import { buildPromptContent, formatMention, hostPathFor, MAX_ATTACHMENT_BYTES, readFileAsBase64, searchProjectFiles, TEXT_LIKE, uid } from '../prompt.js';
import { STATUS_LABELS } from '../theme.js';
import { AgentSlotPopover, SwarmComposerBar } from './swarm-composer.js';
import type { AdapterDetailView, SwarmDetailView } from '../contracts.js';

interface MeshComposerProps {
  sessionId: string;
  adapterId: string;
  adapterTitle?: string;
  pair?: string;
  busy?: boolean;
  /** A stop request is in flight; the button says so instead of silently repeating the click. */
  stopping?: boolean;
  cwd: string;
  promptCaps?: AmPromptCapabilities | null;
  commands?: AmComposerCommandItem[];
  queue: AmQueueItem[];
  controls?: AmNode;
  meter?: AmNode;
  swarmMode?: boolean;
  activeSwarm?: SwarmDetailView | null;
  swarmDraft?: AmSwarmDraft | null;
  supportsNativeSteering?: boolean;
  supportsFork?: boolean;
  hasRewindableCursor?: boolean;
  hasBoundSession?: boolean;
  hasWorktree?: boolean;
  seedDraft?: { seq: number; text: string } | null;
  onSend: (prompt: string, content: AmPromptContent[], attachments: AmDisplayAttachment[]) => void;
  onInterject?: (prompt: string, content: AmPromptContent[], attachments: AmDisplayAttachment[]) => void;
  onQueue: (item: AmQueueItem) => void;
  onSwarmSend?: (text: string, segments: AmMessageSegment[]) => void;
  onCancel: () => void;
  onSteer: (itemId: string) => void;
  onDequeue: (itemId: string) => void;
  onFork?: () => void;
  onRewindLatest?: () => void;
  onNewSession?: () => void;
  onShowDiff?: () => void;
  onOpenSwarmDock?: () => void;
  onExitSwarm?: () => void;
}


export function MeshComposer(props: MeshComposerProps) {
  const s = useMeshStore();
  const { sessionId, adapterId, busy, cwd, promptCaps } = props;
  const [draft, setDraft] = React.useState('');
  const [attachments, setAttachments] = React.useState<AmAttachment[]>([]);
  const [menu, setMenu] = React.useState<AmComposerMenu | null>(null);
  const [editingSlotId, setEditingSlotId] = React.useState<string | null>(null);
  const [error, setError] = React.useState('');
  const [dragging, setDragging] = React.useState(false);
  const composerRef = React.useRef<HTMLElement | null>(null);
  const editorRef = React.useRef<HTMLElement | null>(null);
  const popRef = React.useRef<HTMLElement | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const currentInput = React.useRef({ sessionId, adapterId, attachments });
  currentInput.current = { sessionId, adapterId, attachments };
  useDismissPopover(
    Boolean(menu),
    (next) => {
      if (!next) setMenu(null);
    },
    composerRef,
  );
  const searchTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeq = React.useRef<number | null>(null);
  const composingRef = React.useRef<boolean | null>(null);
  const lastRangeRef = React.useRef<Range | null>(null);
  const editorSlotIdsRef = React.useRef<Set<string> | null>(null);
  if (searchSeq.current === null) searchSeq.current = 0;
  if (composingRef.current === null) composingRef.current = false;
  if (editorSlotIdsRef.current === null) editorSlotIdsRef.current = new Set();
  const swarmMode = Boolean(props.swarmMode);
  const activeSwarm = props.activeSwarm || null;
  const swarmDraft: AmSwarmDraft = props.swarmDraft || {
    active: false,
    permissionCeiling: 'workspace_full',
    slots: [],
  };
  const editingSlot = (swarmDraft.slots || []).find((slot) => slot.id === editingSlotId) || null;
  const canMentionAgents = Boolean(swarmMode || props.onSwarmSend);

  const clearEditorDom = (): void => {
    const el = editorRef.current;
    if (el) el.textContent = '';
    editorSlotIdsRef.current!.clear();
    lastRangeRef.current = null;
    setDraft('');
  };

  const saveCurrentSelection = (): void => {
    if (typeof window === 'undefined') return;
    const el = editorRef.current;
    const sel = window.getSelection?.();
    if (!el || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.startContainer)) {
      lastRangeRef.current = range.cloneRange();
    }
  };

  const syncFromEditor = (options: { pruneRemovedSlots?: boolean } = {}): AmSerializedEditor => {
    const el = editorRef.current;
    if (!el) return { text: draft, segments: [], activeSlotIds: new Set<string>() };
    const serialized = serializeEditorNode(el, swarmDraft.slots || [], s.adapters);
    const hasPills = serialized.activeSlotIds.size > 0 || Boolean(el.querySelector?.('.am-mention-pill'));
    if (!serialized.text.trim() && !hasPills && el.childNodes.length > 0) {
      // Strip stray Chromium `<br>` left after clearing content so placeholder shows immediately.
      const onlyEmptyBreaks = Array.from(el.childNodes).every(
        (n) =>
          ((n.nodeType === 1 && (n as Element).tagName === 'BR') ||
            (n.nodeType === 3 && !(n.nodeValue || '').trim())),
      );
      if (onlyEmptyBreaks && serialized.text.replace(/\n/g, '').length === 0) {
        el.textContent = '';
        serialized.text = '';
        serialized.segments = [];
      }
    }
    setDraft(serialized.text);
    if (options.pruneRemovedSlots !== false) {
      for (const prevId of Array.from(editorSlotIdsRef.current!)) {
        if (!serialized.activeSlotIds.has(prevId)) {
          editorSlotIdsRef.current!.delete(prevId);
          if (editingSlotId === prevId) setEditingSlotId(null);
          s.removeSwarmSlot(sessionId, prevId);
        }
      }
    }
    return serialized;
  };

  React.useEffect(() => {
    editorRef.current?.focus?.();
  }, [sessionId, adapterId]);
  React.useEffect(() => {
    if (!props.seedDraft) return;
    const text = props.seedDraft.text || '';
    const el = editorRef.current;
    if (el) {
      el.textContent = text;
      focusEditorAtEnd(el);
    }
    setDraft(text);
    setMenu(null);
  }, [props.seedDraft?.seq]);
  // A composer swap (the Agent switch) carries the draft over instead of dropping what was typed.
  React.useEffect(() => {
    const seed = store.composerDrafts.get(sessionId) || '';
    if (!seed) return;
    const el = editorRef.current;
    if (el && !(el.textContent || '').trim()) {
      el.textContent = seed;
      focusEditorAtEnd(el);
    }
    setDraft((prev) => prev || seed);
  }, [sessionId]);
  React.useEffect(() => {
    const el = editorRef.current;
    store.composerDrafts.set(sessionId, el ? el.textContent || '' : draft);
  }, [draft, sessionId]);
  React.useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const slots = swarmDraft.slots || [];
    const { labelById } = resolveSwarmSlots(slots);
    const slotById = new Map(slots.map((slot) => [slot.id, slot]));
    let mutated = false;
    const pills = el.querySelectorAll?.('.am-mention-pill[data-slot-id]') || [];
    for (const pill of pills) {
      const sid = pill.getAttribute('data-slot-id');
      if (!sid) continue;
      const slot = slotById.get(sid);
      if (!slot) {
        pill.remove();
        editorSlotIdsRef.current!.delete(sid);
        mutated = true;
        continue;
      }
      const label = labelById.get(sid) || slot.name || displayAdapterName(slot.adapterId);
      const meta = buildSlotMetaSummary(slot, s.adapters);
      updateMentionPillElement(pill as HTMLElement, {
        label,
        meta,
        open: editingSlotId === sid,
        title: `已选智能体：${label}${meta ? `（${meta}）` : ''}，点击重命名或配置模型/推理强度`,
      });
    }
    if (mutated || pills.length > 0) {
      syncFromEditor({ pruneRemovedSlots: false });
    }
  }, [swarmDraft.slots, editingSlotId, s.adapters]);
  React.useEffect(() => {
    const activeEl = popRef.current?.querySelector?.('[data-active="true"]');
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [menu?.index, menu?.kind]);
  React.useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  const addFiles = async (fileList: Iterable<File> | null | undefined): Promise<void> => {
    const next: AmAttachment[] = [];
    for (const file of Array.from(fileList || [])) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(`「${file.name}」超过 8 MB 上限，未附加。`);
        continue;
      }
      if (file.type.startsWith('image/')) {
        const data = await readFileAsBase64(file);
        next.push({
          id: uid(),
          kind: 'image',
          name: file.name,
          mimeType: file.type,
          size: file.size,
          data,
          preview: `data:${file.type};base64,${data}`,
        });
        continue;
      }
      const filePath = hostPathFor(file);
      if (filePath) {
        next.push({
          id: uid(),
          kind: 'file',
          name: file.name,
          mimeType: file.type || undefined,
          size: file.size,
          path: filePath,
          cwd,
        });
        continue;
      }
      if (TEXT_LIKE.test(file.name) && file.size <= 256 * 1024) {
        next.push({
          id: uid(),
          kind: 'file',
          name: file.name,
          mimeType: file.type || 'text/plain',
          size: file.size,
          text: await file.text(),
          uri: `attachment://${encodeURIComponent(file.name)}`,
        });
        continue;
      }
      setError(`「${file.name}」无法附加：浏览器端没有本机路径，且不是可内嵌的文本文件。`);
    }
    if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
  };

  const buildMentionCandidates = (query: string): AmComposerMenuItem[] => {
    const q = String(query || '').toLowerCase();
    const items: AmComposerMenuItem[] = [];
    if (canMentionAgents) {
      if (activeSwarm) {
        if (!q || 'all'.startsWith(q) || '全体'.includes(q)) {
          items.push({
            entryKind: 'member',
            key: 'member:all',
            name: 'all',
            label: '@all',
            hint: '唤醒全部成员',
            adapterId,
          });
        }
        for (const member of sortMembersTree(activeSwarm.members || [])) {
          if (member.state === 'killed') continue;
          const adapterName = displayAdapterName(member.adapterId);
          if (
            !q ||
            member.name.toLowerCase().includes(q) ||
            adapterName.toLowerCase().includes(q)
          ) {
            items.push({
              entryKind: 'member',
              key: `member:${member.name}`,
              name: member.name,
              label: `@${member.name}`,
              hint: `d${member.depth} · ${adapterName} · ${STATUS_LABELS[member.state] || member.state}`,
              adapterId: member.adapterId,
            });
          }
        }
      }
      const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
      for (const adapter of readyAdapters) {
        const label = displayAdapterName(adapter.id, adapter.title);
        if (!q || adapter.id.toLowerCase().includes(q) || label.toLowerCase().includes(q)) {
          items.push({
            entryKind: 'adapter',
            key: `adapter:${adapter.id}`,
            adapter,
            label: `@${label}`,
            hint: swarmMode ? '指派此 Agent（可点击胶囊调模型）' : '选择此 Agent（自动开启协同）',
          });
        }
      }
    }
    return items;
  };

  const openMentionMenu = (trigger: AmCaretTriggerMention): void => {
    const { query } = trigger;
    const baseItems = buildMentionCandidates(query);
    // Never allow an open AgentSlotPopover to cover the `@` picker.
    setEditingSlotId(null);
    setMenu((prev) => {
      const sameQuery = prev && prev.kind === 'mention' && prev.query === query;
      const nextIndex =
        sameQuery && baseItems.length > 0
          ? Math.min((prev as AmComposerMenuMention).index, baseItems.length - 1)
          : 0;
      return {
        kind: 'mention',
        query,
        rangeInfo: trigger,
        items: baseItems,
        index: nextIndex,
        loading: Boolean(cwd),
        fileError: undefined,
      };
    });
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (!cwd) return;
    const seq = (searchSeq.current = (searchSeq.current || 0) + 1);
    searchTimer.current = setTimeout(async () => {
      const { files, error: fileError } = await searchProjectFiles(cwd, query);
      if (searchSeq.current !== seq) return;
      const fileItems: AmComposerMenuItem[] = files.map((file) => ({
        entryKind: 'file',
        key: `file:${file.path}`,
        path: file.path,
        label: file.path,
        hint: '项目文件',
      }));
      setMenu((prev) => {
        if (!prev || prev.kind !== 'mention' || prev.query !== query) return prev;
        const combined = [...baseItems, ...fileItems];
        const clampedIndex =
          combined.length > 0 ? Math.min(prev.index || 0, combined.length - 1) : 0;
        return { ...prev, items: combined, index: clampedIndex, loading: false, fileError };
      });
    }, 35);
  };

  const buildCommandItems = (): AmComposerCommandItem[] => {
    const cliCommands = props.commands || [];
    const cliNames = new Set(
      cliCommands.map((entry) =>
        String(entry.displayName || entry.name || '')
          .replace(/^[\s$/]+/, '')
          .toLowerCase(),
      ),
    );
    const builtIn: AmComposerCommandItem[] = [
      {
        name: 'swarm',
        displayName: 'swarm',
        kind: 'command',
        source: 'plugin',
        description: activeSwarm
          ? '向当前协同发送任务（支持 @ 成员与模型配置）'
          : '启动 Swarm 多 Agent 协同模式',
      },
    ];
    if (props.supportsFork && props.hasBoundSession && !cliNames.has('fork')) {
      builtIn.push({
        name: 'fork',
        displayName: 'fork',
        kind: 'command',
        source: 'plugin',
        description: '从当前对话分叉出独立新会话',
      });
    }
    if (props.hasRewindableCursor && props.hasBoundSession && !cliNames.has('rewind')) {
      builtIn.push({
        name: 'rewind',
        displayName: 'rewind',
        kind: 'command',
        source: 'plugin',
        description: '回退到上一条用户消息并重新编辑',
      });
    }
    if (busy && !cliNames.has('stop')) {
      builtIn.push({
        name: 'stop',
        displayName: 'stop',
        kind: 'command',
        source: 'plugin',
        description: '停止当前正在运行的回合',
      });
    }
    if (props.hasBoundSession && !cliNames.has('new')) {
      builtIn.push({
        name: 'new',
        displayName: 'new',
        kind: 'command',
        source: 'plugin',
        description: '结束当前外部会话并开始新对话',
      });
    }
    if (props.hasWorktree && !cliNames.has('diff')) {
      builtIn.push({
        name: 'diff',
        displayName: 'diff',
        kind: 'command',
        source: 'plugin',
        description: '查看当前隔离工作树的代码变更',
      });
    }
    const builtInNames = new Set(builtIn.map((entry) => entry.name.toLowerCase()));
    return [
      ...builtIn,
      ...cliCommands.filter((entry) => !builtInNames.has(entry.name.toLowerCase())),
    ];
  };

  const refreshTriggerFromCaret = (): void => {
    const el = editorRef.current;
    if (!el) return;
    const trigger = getCaretTriggerInfo(el);
    if (!trigger) {
      setMenu(null);
      return;
    }
    if (trigger.kind === 'mention') {
      openMentionMenu(trigger);
      return;
    }
    if (trigger.kind === 'command') {
      const query = trigger.query;
      const allCommands = filterCommandsBySigil(buildCommandItems(), trigger.sigil);
      // Both the shown name and the advertised one match, prefix-stripped: a catalog entry for
      // codex is advertised as `$v1-full`, so typing `v1` has to find it.
      const matched = matchCommandItems(allCommands, query);
      if (matched.length > 0 || (trigger.sigil === '/' && query === '')) {
        setEditingSlotId(null);
        setMenu({
          kind: 'command',
          sigil: trigger.sigil,
          query,
          rangeInfo: trigger,
          index: 0,
          items: matched,
        });
        return;
      }
    }
    setMenu(null);
  };

  const handleEditorInput = () => {
    saveCurrentSelection();
    syncFromEditor();
    if (!composingRef.current) {
      refreshTriggerFromCaret();
    }
  };

  const insertNodeIntoEditor = (insertedNode: Node, rangeInfo: AmCaretTrigger | null): void => {
    const el = editorRef.current;
    if (!el || typeof document === 'undefined' || !insertedNode) return;
    el.focus();
    const sel = window.getSelection?.();
    let range: Range | null = null;
    if (
      rangeInfo &&
      rangeInfo.node &&
      el.contains(rangeInfo.node) &&
      rangeInfo.node.nodeType === 3
    ) {
      const maxLen = (rangeInfo.node.nodeValue || '').length;
      const start = Math.max(0, Math.min(rangeInfo.startOffset, maxLen));
      const end = Math.max(start, Math.min(rangeInfo.endOffset, maxLen));
      range = document.createRange();
      range.setStart(rangeInfo.node, start);
      range.setEnd(rangeInfo.node, end);
      range.deleteContents();
    } else if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).startContainer)) {
      range = sel.getRangeAt(0).cloneRange();
      range.deleteContents();
    } else if (lastRangeRef.current && el.contains(lastRangeRef.current.startContainer)) {
      range = lastRangeRef.current.cloneRange();
      range.deleteContents();
    } else {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }

    const spaceNode = document.createTextNode(' ');
    range.insertNode(spaceNode);
    range.insertNode(insertedNode);

    const afterRange = document.createRange();
    afterRange.setStart(spaceNode, 1);
    afterRange.collapse(true);
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(afterRange);
    }
    lastRangeRef.current = afterRange.cloneRange();
  };

  const addAdapterMention = (adapter: AdapterDetailView, rangeInfo: AmCaretTrigger | null): void => {
    const slot = s.addSwarmSlot(sessionId, adapter.id);
    const latestSlots = s.getSwarmDraft(sessionId).slots || [];
    const { labelById } = resolveSwarmSlots(latestSlots);
    const label =
      (slot && labelById.get(slot.id)) || displayAdapterName(adapter.id, adapter.title);
    if (slot) editorSlotIdsRef.current!.add(slot.id);
    const pillEl = createMentionPillElement({
      kind: 'adapter',
      slotId: slot?.id || '',
      adapterId: adapter.id,
      label,
      meta: '',
      open: false,
    });
    if (pillEl) {
      insertNodeIntoEditor(pillEl, rangeInfo);
      syncFromEditor({ pruneRemovedSlots: false });
    } else {
      const token = `@${label}`;
      setDraft((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}${token} `);
    }
    setMenu(null);
    requestAnimationFrame(() => editorRef.current?.focus?.());
  };

  const applyMention = (item: AmComposerMenuItem): void => {
    if (!menu || !item) return;
    const rangeInfo = menu.rangeInfo || null;
    if (item.entryKind === 'adapter') {
      addAdapterMention(item.adapter, rangeInfo);
      return;
    }
    if (item.entryKind === 'member') {
      const pillEl = createMentionPillElement({
        kind: 'member',
        memberName: item.name,
        adapterId: item.adapterId || adapterId,
        label: `@${item.name}`,
      });
      if (pillEl) {
        insertNodeIntoEditor(pillEl, rangeInfo);
        syncFromEditor({ pruneRemovedSlots: false });
      } else {
        setDraft((prev) => `${prev}@${item.name} `);
      }
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
      return;
    }
    const mention = formatMention(item.path);
    if (typeof document !== 'undefined' && editorRef.current) {
      insertNodeIntoEditor(document.createTextNode(mention), rangeInfo);
      syncFromEditor({ pruneRemovedSlots: false });
    } else {
      setDraft((prev) => `${prev}${mention} `);
    }
    setMenu(null);
    requestAnimationFrame(() => editorRef.current?.focus?.());
  };

  const runPluginCommand = (name: string): boolean => {
    if (name === 'swarm') {
      if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
      return true;
    }
    if (name === 'fork' && props.onFork) {
      props.onFork();
      return true;
    }
    if (name === 'rewind' && props.onRewindLatest) {
      props.onRewindLatest();
      return true;
    }
    if (name === 'stop' && busy) {
      props.onCancel();
      return true;
    }
    if (name === 'new' && props.onNewSession) {
      props.onNewSession();
      return true;
    }
    if (name === 'diff' && props.onShowDiff) {
      props.onShowDiff();
      return true;
    }
    return false;
  };

  const applyCommand = (command: AmComposerCommandItem, rangeInfo: AmCaretTrigger | null = null): void => {
    if (!command) return;
    if (command.source === 'plugin' && runPluginCommand(command.name)) {
      clearEditorDom();
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
      return;
    }
    const inserted = commandInsertText(command);
    const el = editorRef.current;
    if (
      el &&
      rangeInfo &&
      rangeInfo.node &&
      el.contains(rangeInfo.node) &&
      rangeInfo.node.nodeType === 3
    ) {
      const maxLen = (rangeInfo.node.nodeValue || '').length;
      const start = Math.max(0, Math.min(rangeInfo.startOffset, maxLen));
      const end = Math.max(start, Math.min(rangeInfo.endOffset, maxLen));
      const range = document.createRange();
      range.setStart(rangeInfo.node, start);
      range.setEnd(rangeInfo.node, end);
      range.deleteContents();
      const textNode = document.createTextNode(inserted);
      range.insertNode(textNode);
      const afterRange = document.createRange();
      afterRange.setStart(textNode, inserted.length);
      afterRange.collapse(true);
      const sel = window.getSelection?.();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(afterRange);
      }
      lastRangeRef.current = afterRange.cloneRange();
      syncFromEditor({ pruneRemovedSlots: false });
    } else if (el) {
      el.textContent = inserted;
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection?.();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      syncFromEditor({ pruneRemovedSlots: false });
    } else {
      setDraft(inserted);
    }
    setMenu(null);
    requestAnimationFrame(() => editorRef.current?.focus?.());
  };

  const submitAsInterject = (): void => {
    if (!props.onInterject) return;
    const serialized = editorRef.current
      ? serializeEditorNode(editorRef.current, swarmDraft.slots || [], s.adapters)
      : { text: draft, segments: [] };
    const text = serialized.text.trim();
    if (!text && attachments.length === 0) return;
    const built = buildPromptContent(attachments, promptCaps);
    if (built.error !== undefined) {
      setError(built.error);
      return;
    }
    const prompt = [text, ...built.mentions].filter(Boolean).join(' ').trim();
    const display = attachments.map((item) => ({
      kind: item.kind,
      name: item.name,
      ...(item.preview ? { preview: item.preview } : {}),
    }));
    setError('');
    clearEditorDom();
    setAttachments([]);
    setMenu(null);
    props.onInterject(prompt, built.blocks, display);
  };

  const submit = async (): Promise<void> => {
    const serialized = editorRef.current
      ? serializeEditorNode(editorRef.current, swarmDraft.slots || [], s.adapters)
      : { text: draft, segments: [] };
    const text = serialized.text.trim();
    const segments = serialized.segments;
    if (!text && attachments.length === 0) return;
    const pluginMatch = /^\/(swarm|fork|rewind|stop|new|diff)(?:\s|$)/i.exec(text);
    if (pluginMatch) {
      const cmdName = pluginMatch[1].toLowerCase();
      const rest = text.slice(pluginMatch[0].length).trim();
      if (cmdName === 'swarm') {
        if (!rest) {
          if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
          clearEditorDom();
          setMenu(null);
          return;
        }
        setError('');
        clearEditorDom();
        setAttachments([]);
        setMenu(null);
        setEditingSlotId(null);
        props.onSwarmSend?.(rest, segments);
        return;
      }
      const isPluginOwned = buildCommandItems().some(
        (entry) => entry.source === 'plugin' && entry.name === cmdName,
      );
      if (!rest && isPluginOwned && runPluginCommand(cmdName)) {
        clearEditorDom();
        setMenu(null);
        return;
      }
    }
    if ((swarmMode || (swarmDraft.slots || []).length > 0) && props.onSwarmSend) {
      setError('');
      clearEditorDom();
      setAttachments([]);
      setMenu(null);
      setEditingSlotId(null);
      props.onSwarmSend(text, segments);
      return;
    }
    // Do not clear text or attachments until the existing transcript is safe to write.
    if (!busy && !s.transcriptReady(sessionId, adapterId)) {
      const editor = editorRef.current;
      const previous = editor?.textContent;
      const ready = await s.restoreBeforeSend(sessionId, adapterId);
      const current = currentInput.current;
      if (current.sessionId !== sessionId || current.adapterId !== adapterId || current.attachments !== attachments ||
          editorRef.current !== editor || editor?.textContent !== previous || s.busyPairs.has(`${sessionId}:${adapterId}`)) return;
      if (!ready) {
        setError('历史消息恢复失败，已保留输入，请重试。');
        return;
      }
    }
    const built = buildPromptContent(attachments, promptCaps);
    if (built.error !== undefined) {
      setError(built.error);
      return;
    }
    const prompt = [text, ...built.mentions].filter(Boolean).join(' ').trim();
    const display = attachments.map((item) => ({
      kind: item.kind,
      name: item.name,
      ...(item.preview ? { preview: item.preview } : {}),
    }));
    setError('');
    clearEditorDom();
    setAttachments([]);
    setMenu(null);
    if (busy) {
      props.onQueue({ id: uid(), text: prompt, content: built.blocks, attachments: display });
      return;
    }
    props.onSend(prompt, built.blocks, display);
  };

  const onKeyDown = (event: AmDomEvent): void => {
    const isComposing = Boolean(event.nativeEvent?.isComposing || composingRef.current);
    if (menu && menu.items.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setMenu((prev) =>
          prev && prev.items.length > 0
            ? { ...prev, index: (prev.index + 1) % prev.items.length }
            : prev,
        );
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setMenu((prev) =>
          prev && prev.items.length > 0
            ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length }
            : prev,
        );
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !isComposing) {
        event.preventDefault();
        const item = menu.items[Math.min(menu.index, menu.items.length - 1)];
        if (menu.kind === 'mention') applyMention(item as AmComposerMenuItem);
        else applyCommand(item as AmComposerCommandItem, menu.rangeInfo || null);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenu(null);
        return;
      }
    }
    if (event.key === 'Enter' && !isComposing) {
      if (busy && (event.ctrlKey || event.metaKey) && props.onInterject) {
        event.preventDefault();
        submitAsInterject();
        return;
      }
      if (!event.shiftKey) {
        event.preventDefault();
        if (busy && props.supportsNativeSteering && props.onInterject) {
          submitAsInterject();
        } else {
          submit();
        }
      }
    }
  };

  const onKeyUp = (event: AmDomEvent): void => {
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Enter' ||
      event.key === 'Tab' ||
      event.key === 'Escape'
    ) {
      return;
    }
    saveCurrentSelection();
    if (!composingRef.current) {
      refreshTriggerFromCaret();
    }
  };

  const onEditorClick = (event: AmDomEvent): void => {
    const pill = event.target?.closest?.('.am-mention-pill[data-slot-id]');
    if (pill) {
      event.preventDefault();
      event.stopPropagation();
      const sid = pill.getAttribute('data-slot-id');
      if (sid) {
        setMenu(null);
        setEditingSlotId((prev) => (prev === sid ? null : sid));
      }
      return;
    }
    saveCurrentSelection();
    refreshTriggerFromCaret();
  };

  const onEditorPaste = (event: AmDomEvent): void => {
    const files = Array.from(event.clipboardData?.files || []);
    if (files.length > 0) {
      event.preventDefault();
      void addFiles(files);
      return;
    }
    const plain = event.clipboardData?.getData?.('text/plain');
    if (typeof plain === 'string') {
      event.preventDefault();
      if (typeof document !== 'undefined' && editorRef.current) {
        const sel = window.getSelection?.();
        if (sel && sel.rangeCount > 0 && editorRef.current.contains(sel.getRangeAt(0).startContainer)) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          const textNode = document.createTextNode(plain);
          range.insertNode(textNode);
          range.setStartAfter(textNode);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          handleEditorInput();
        }
      }
    }
  };

  const renderMenu = (): AmNode => {
    if (!menu) return null;
    if (menu.kind === 'command') {
      return h(
        'div',
        { className: 'am-pop', ref: popRef, role: 'listbox', 'aria-label': '可用命令' },
        skillCatalogStatusNode(adapterId, cwd),
        menu.items.length === 0
          ? h('div', { className: 'am-pop-empty' }, '没有可用命令')
          : menu.items.map((item, index) => {
              const argHint = item.inputHint || item.input?.hint || '';
              const desc = item.description || '';
              return h(
                'button',
                {
                  key: item.name,
                  type: 'button',
                  role: 'option',
                  className: 'am-pop-item',
                  'data-active': String(index === menu.index),
                  'aria-selected': String(index === menu.index),
                  onMouseDown: (e) => e.preventDefault(),
                  onMouseEnter: () => setMenu((prev) => (prev ? { ...prev, index } : prev)),
                  onClick: () => applyCommand(item, menu.rangeInfo || null),
                },
                h('span', { className: 'am-pop-cmd-name' }, commandLabel(item)),
                argHint ? h('span', { className: 'am-pop-cmd-arg' }, argHint) : null,
                item.rawName && item.rawName !== commandLabel(item)
                  ? h('span', { className: 'am-cmd-raw', style: RAW_NAME_STYLE }, item.rawName)
                  : null,
                item.confidence
                  ? h(
                      'span',
                      { className: 'am-cmd-badge', style: skillTagStyle(item.confidence) },
                      SKILL_CONFIDENCE_LABELS[item.confidence],
                    )
                  : null,
                item.originScope
                  ? h(
                      'span',
                      { className: 'am-cmd-scope', style: SKILL_SCOPE_STYLE },
                      SKILL_SCOPE_LABELS[item.originScope],
                    )
                  : null,
                desc
                  ? h('span', { className: 'am-pop-cmd-hint', title: desc }, desc)
                  : null,
              );
            }),
      );
    }

    const sectionLabel: Record<string, string> = {
      member: '当前协同成员（↑↓ 选择，Enter / Tab 插入）',
      adapter: swarmMode
        ? '本机智能体（↑↓ 选择，Enter / Tab 插入胶囊，可多次 @ 同类型）'
        : '本机智能体（↑↓ 选择，自动进入协同模式）',
      file: '项目文件',
    };
    let lastKind = '';
    const rows: AmNode[] = [];
    menu.items.forEach((item, index) => {
      if (item.entryKind !== lastKind) {
        lastKind = item.entryKind;
        if (canMentionAgents) {
          rows.push(
            h('div', { key: `sec-${lastKind}`, className: 'am-pop-section' }, sectionLabel[lastKind] || ''),
          );
        }
      }
      rows.push(
        h(
          'button',
          {
            key: item.key,
            type: 'button',
            role: 'option',
            className: 'am-pop-item',
            'data-active': String(index === menu.index),
            'aria-selected': String(index === menu.index),
            onMouseDown: (e) => e.preventDefault(),
            onMouseEnter: () => setMenu((prev) => (prev ? { ...prev, index } : prev)),
            onClick: () => applyMention(item),
          },
          item.entryKind === 'adapter'
            ? h(AgentFace, { adapterId: item.adapter.id, size: 18 })
            : item.entryKind === 'member'
              ? h(AgentFace, { adapterId: item.adapterId, size: 18 })
              : null,
          h('span', { className: 'am-pop-mention-label' }, item.label),
          item.hint ? h('span', { className: 'am-menu-hint' }, item.hint) : null,
        ),
      );
    });
    if (menu.loading) {
      rows.push(h('div', { key: 'loading', className: 'am-pop-empty' }, '搜索项目文件…'));
    } else if (menu.fileError) {
      rows.push(h('div', { key: 'file-error', className: 'am-pop-empty' }, menu.fileError));
    } else if (rows.length === 0) {
      rows.push(
        h(
          'div',
          { key: 'empty', className: 'am-pop-empty' },
          cwd ? '没有匹配的智能体、成员或项目文件' : '当前会话没有工作目录',
        ),
      );
    }
    return h('div', { className: 'am-pop', ref: popRef, role: 'listbox', 'aria-label': '选择智能体或文件' }, ...rows);
  };

  const placeholderText = swarmMode
    ? activeSwarm
      ? '输入协同指令，@成员 或 @智能体 派发任务（↑↓ 回车选择）…'
      : '输入协同目标，@ 选择智能体（↑↓ 回车确认），Enter 启动 Swarm'
    : busy
      ? props.supportsNativeSteering
        ? 'Agent 处理中：Enter 原生插话，Shift+Enter 换行'
        : 'Agent 处理中：Enter 入队，Ctrl+Enter 插话，Shift+Enter 换行'
      : `向 ${displayAdapterName(adapterId, props.adapterTitle)} 发送消息（@ 智能体或文件，/ 命令，$ Skill）`;

  return h(
    React.Fragment,
    null,
    h(
      'div',
      {
        ref: composerRef,
        className: `am-composer${dragging ? ' am-drop' : ''}`,
        onDragOver: (event) => {
          event.preventDefault();
          setDragging(true);
        },
        onDragLeave: () => setDragging(false),
        onDrop: (event) => {
          event.preventDefault();
          setDragging(false);
          void addFiles(event.dataTransfer?.files);
        },
      },
    menu ? renderMenu() : null,
    editingSlot
      ? (() => {
          const resolvedDraft = resolveSwarmSlots(swarmDraft.slots || []);
          const slotIndex = (swarmDraft.slots || []).findIndex((item) => item.id === editingSlot.id);
          const suggestedName =
            (slotIndex >= 0 && resolvedDraft.slotsPayload[slotIndex]?.name) ||
            `${editingSlot.adapterId}-1`;
          return h(AgentSlotPopover, {
            slot: editingSlot,
            slotLabel: resolvedDraft.labelById.get(editingSlot.id) || '',
            suggestedName,
            onUpdate: (patch) => s.updateSwarmSlot(sessionId, editingSlot.id, patch),
            onRemove: () => {
              setEditingSlotId(null);
              s.removeSwarmSlot(sessionId, editingSlot.id);
            },
            onClose: () => setEditingSlotId(null),
          });
        })()
      : null,
    swarmMode
      ? h(SwarmComposerBar, {
          sessionId,
          activeSwarm,
          draftState: swarmDraft,
          editingSlotId,
          onEditSlot: (nextId) => {
            if (nextId) setMenu(null);
            setEditingSlotId(nextId);
          },
          onOpenDock: props.onOpenSwarmDock,
          onAddAgent: (adapter) => addAdapterMention(adapter, null),
          onExitSwarm: props.onExitSwarm,
        })
      : null,
    attachments.length > 0
      ? h(
          'div',
          { className: 'am-attach-row' },
          ...attachments.map((item) =>
            h(
              'span',
              { key: item.id, className: 'am-chip', title: item.path || item.name },
              item.preview ? h('img', { src: item.preview, alt: '' }) : null,
              h('span', { className: 'am-chip-name' }, item.name),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-chip-x',
                  title: '移除',
                  onClick: () =>
                    setAttachments((prev) => prev.filter((entry) => entry.id !== item.id)),
                },
                '×',
              ),
            ),
          ),
        )
      : null,
    props.queue.length > 0
      ? h(
          'div',
          { className: 'am-queue' },
          ...props.queue.map((item) =>
            h(
              'div',
              { key: item.id, className: 'am-queue-row' },
              h('span', null, '排队'),
              h('span', { className: 'am-queue-text', title: item.text }, item.text || '(附件)'),
              h(
                'button',
                { type: 'button', className: 'am-btn tiny', onClick: () => props.onSteer(item.id) },
                '插队',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny danger',
                  onClick: () => props.onDequeue(item.id),
                },
                '移除',
              ),
            ),
          ),
        )
      : null,
    h('div', {
      ref: editorRef,
      className: 'am-textarea am-editor',
      contentEditable: true,
      suppressContentEditableWarning: true,
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': placeholderText,
      'data-placeholder': placeholderText,
      'data-empty': String(!draft),
      onInput: handleEditorInput,
      onKeyDown,
      onKeyUp,
      onClick: onEditorClick,
      onMouseUp: saveCurrentSelection,
      onBlur: saveCurrentSelection,
      onCompositionStart: () => {
        composingRef.current = true;
      },
      onCompositionEnd: () => {
        composingRef.current = false;
        handleEditorInput();
      },
      onPaste: onEditorPaste,
    }),
    error ? h('div', { className: 'am-error-inline' }, error) : null,
    h(
      'div',
      { className: 'am-bar' },
      h(
        'div',
        { className: 'am-ctrl-group' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-tool-btn icon-only',
            title: '附加图片或文件',
            onClick: () => fileInputRef.current?.click(),
          },
          '＋',
        ),
        h('input', {
          ref: fileInputRef,
          type: 'file',
          multiple: true,
          style: { display: 'none' },
          onChange: (event) => {
            void addFiles(event.target.files);
            event.target.value = '';
          },
        }),
        props.controls || null,
      ),
      h(
        'div',
        { className: 'am-ctrl-group' },
        busy && (draft.trim() || attachments.length > 0) && props.onInterject
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-interject-btn',
                title: props.supportsNativeSteering
                  ? '原生插话：直接注入当前回合，不中断生成'
                  : '插话：中断当前回合并立即发送',
                disabled: Boolean(props.stopping),
                onClick: submitAsInterject,
              },
              '插话',
            )
          : null,
        busy
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-send-circle',
                title: props.stopping ? '正在中断…' : '停止当前回合',
                disabled: Boolean(props.stopping),
                onClick: () => props.onCancel(),
              },
              props.stopping ? '…' : '■',
            )
          : h(
              'button',
              {
                type: 'button',
                className: 'am-send-circle',
                title: '发送',
                disabled: !draft.trim() && attachments.length === 0,
                onClick: submit,
              },
              '↑',
            ),
      ),
    ),
    ),
    h('div', { className: 'am-status-row' }, props.meter || null, h(ErrorRow)),
  );
}
