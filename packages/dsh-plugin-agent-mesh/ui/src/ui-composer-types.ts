/**
 * UI-local composer models: message segments, markdown tokens, caret/mention triggers,
 * editor serialisation and composer menu items.
 * Backend DTOs are re-exported from ./contracts.js, never copied.
 */
import type { AdapterDetailView, MeshSessionView, SwarmAutonomyMode } from './contracts.js';
import type { AmPlanEntry, AmPromptContent } from './ui-models.js';
import type { AmSwarmPermission } from './ui-types.js';
import type { AmSkillConfidence, AmSkillScope } from './skill-catalog-state.js';


/* ------------------------------------------------------------------ */
/* UI-local view models                                               */
/* ------------------------------------------------------------------ */

export interface AmMessageSegmentText {
  type: 'text';
  text: string;
}


export interface AmMessageSegmentAgent {
  type: 'agent';
  slotId: string;
  adapterId: string;
  label: string;
  meta: string;
}


export interface AmMessageSegmentMember {
  type: 'member';
  memberName: string;
  adapterId: string;
  label: string;
  meta?: string;
}


export type AmMessageSegment = AmMessageSegmentText | AmMessageSegmentAgent | AmMessageSegmentMember;


export interface AmAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  mimeType?: string;
  size?: number;
  data?: string;
  preview?: string;
  path?: string;
  cwd?: string;
  text?: string;
  uri?: string;
  [key: string]: unknown;
}


export interface AmDisplayAttachment {
  kind: 'image' | 'file';
  name: string;
  preview?: string;
}


export interface AmChatMessage {
  id: string;
  boardSource?: { label: string; adapterId?: string };
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
  cursorId?: string;
  streaming?: boolean;
  toolCallId?: string;
  status?: string;
  kind?: string;
  content?: unknown[];
  segments?: AmMessageSegment[];
  attachments?: AmDisplayAttachment[];
}


export interface AmFeedInput {
  role: 'user' | 'assistant' | 'thought' | 'tool' | 'error';
  text: string;
  streaming?: boolean;
  toolCallId?: string;
  status?: string;
  kind?: string;
  content?: unknown[];
}


export interface AmFeedItem extends AmFeedInput {
  id: string;
}


export interface AmNotice {
  id: string;
  severity?: string;
  title?: string;
  description?: string;
}


export interface AmQueueItem {
  id: string;
  text: string;
  content?: AmPromptContent[];
  attachments?: AmDisplayAttachment[];
}


export interface AmSessionActivity {
  lastTool?: { id: string; title: string; status: string };
  plan?: AmPlanEntry[] | null;
}


export interface AmSwarmDraftSlot {
  id: string;
  adapterId: string;
  name: string;
  model: string;
  reasoningEffort: string;
  permission: AmSwarmPermission;
  workspaceMode: string;
}


export interface AmSwarmDraft {
  active: boolean;
  permissionCeiling: AmSwarmPermission;
  autonomyMode?: SwarmAutonomyMode;
  slots: AmSwarmDraftSlot[];
}


export interface AmRightPanePatch {
  mode?: string;
  dshSessionId?: string | null;
  swarmId?: string | null;
  tab?: string;
  memberName?: string | null;
}


export interface AmInlineToken {
  t: 'code' | 'bold' | 'link';
  v: string;
  href?: string;
}


export interface AmMarkdownParaBlock {
  type: 'para';
  key: string;
  lines: Array<Array<string | AmInlineToken>>;
}


export interface AmMarkdownHeadingBlock {
  type: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  key: string;
  lines: Array<Array<string | AmInlineToken>>;
}


export interface AmMarkdownHrBlock {
  type: 'hr';
  key: string;
  lines: Array<Array<string | AmInlineToken>>;
}


export interface AmMarkdownListBlock {
  type: 'list';
  ordered: boolean;
  key: string;
  lines: Array<Array<string | AmInlineToken>>;
}


export interface AmMarkdownQuoteBlock {
  type: 'quote';
  key: string;
  lines: Array<Array<string | AmInlineToken>>;
}


export interface AmMarkdownCodeBlock {
  type: 'code';
  key: string;
  code: string;
}


export type AmMarkdownBlock =
  | AmMarkdownParaBlock
  | AmMarkdownHeadingBlock
  | AmMarkdownHrBlock
  | AmMarkdownListBlock
  | AmMarkdownQuoteBlock
  | AmMarkdownCodeBlock;


export interface AmMentionTrigger {
  query: string;
  atOffset: number;
}


export interface AmCaretTriggerMention {
  kind: 'mention';
  query: string;
  node: Text;
  startOffset: number;
  endOffset: number;
}


export interface AmCaretTriggerCommand {
  kind: 'command';
  sigil: '/' | '$';
  query: string;
  node: Text;
  startOffset: number;
  endOffset: number;
}


export type AmCaretTrigger = AmCaretTriggerMention | AmCaretTriggerCommand;


export interface AmMentionPillOptions {
  kind?: 'adapter' | 'member';
  slotId?: string;
  memberName?: string;
  adapterId?: string;
  label?: string;
  meta?: string;
  open?: boolean;
  title?: string;
}


export interface AmMentionPillUpdate {
  label?: string;
  meta?: string;
  open?: boolean;
  title?: string;
}


export interface AmSerializedEditor {
  text: string;
  segments: AmMessageSegment[];
  activeSlotIds: Set<string>;
}


export interface AmProviderMark {
  d?: string;
  fill?: string;
  /** The official artwork uses even-odd subpaths (the OpenAI blossom's cutouts). */
  evenodd?: boolean;
  paths?: Array<{ d: string; fill: string }>;
  image?: string;
}


export interface AmPaintContext {
  shape(
    mask: (x: number, y: number) => boolean,
    fill: string | ((x: number, y: number) => string),
    line?: string,
  ): void;
  px(colour: string, points: Array<[number, number]>): void;
  block(colour: string, x: number, y: number, w: number, h: number): void;
}


export type AmGrid = Array<Array<string | null>>;


export type AmSpriteFactory = () => AmGrid;


export interface AmComposerMenuItemAdapter {
  entryKind: 'adapter';
  key: string;
  adapter: AdapterDetailView;
  label: string;
  hint?: string;
}


export interface AmComposerMenuItemMember {
  entryKind: 'member';
  key: string;
  name: string;
  adapterId: string;
  label: string;
  hint?: string;
}


export interface AmComposerMenuItemFile {
  entryKind: 'file';
  key: string;
  path: string;
  label: string;
  hint?: string;
}


export type AmComposerMenuItem =
  | AmComposerMenuItemAdapter
  | AmComposerMenuItemMember
  | AmComposerMenuItemFile;


export interface AmComposerCommandItem {
  name: string;
  /** Raw advertised name; when set the composer inserts it verbatim instead of `/name`. */
  rawName?: string;
  /** Prefix-stripped name used for matching and for the menu label. */
  displayName?: string;
  /** Argument hint advertised by ACP `AvailableCommand.input?.hint`. */
  inputHint?: string;
  /** Entry kind: plugin/CLI command vs skill. */
  kind?: 'command' | 'skill';
  /** Origin layer for menu filtering. */
  source?: 'plugin' | 'catalog' | 'session';
  /** Discovery confidence of a catalog skill; absent for a command the live session advertised. */
  confidence?: AmSkillConfidence;
  /** Where a catalog skill lives; absent for a command the live session advertised. */
  originScope?: AmSkillScope;
  description?: string;
  input?: { hint?: string; [key: string]: unknown } | null;
  [key: string]: unknown;
}


export interface AmComposerMenuMention {
  kind: 'mention';
  query: string;
  rangeInfo: AmCaretTrigger | null;
  items: AmComposerMenuItem[];
  index: number;
  loading: boolean;
  fileError?: string;
}


export interface AmComposerMenuCommand {
  kind: 'command';
  sigil: '/' | '$';
  query: string;
  rangeInfo: AmCaretTrigger | null;
  items: AmComposerCommandItem[];
  index: number;
}


export type AmComposerMenu = AmComposerMenuMention | AmComposerMenuCommand;


export type AmPromptBuildResult =
  | { error: string; blocks?: undefined; mentions?: undefined }
  | { error?: undefined; blocks: AmPromptContent[]; mentions: string[] };


export interface AmToolContentSummary {
  summary: string;
  body: string;
}


/** Response envelope for the per-session control endpoints (mode / model / config / policy). */
export interface AmSessionCommandResponse {
  ok?: boolean;
  session?: MeshSessionView | null;
  result?: unknown;
  [key: string]: unknown;
}

export interface AmSteerResponse {
  ok?: boolean;
  mode?: 'native_steer';
  outcome?: 'injected' | 'startedNewTurn' | 'promptRequired';
  reason?: string;
}

export interface AmForkResponse {
  ok?: boolean;
  session?: MeshSessionView | null;
}

export interface AmRewindResponse {
  ok?: boolean;
  session?: MeshSessionView | null;
}
