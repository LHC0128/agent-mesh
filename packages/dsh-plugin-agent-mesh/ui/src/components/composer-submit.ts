/** Submission contract shared by the rich editor and any future host draft source. */
import type { AmPromptCapabilities, AmPromptContent } from '../ui-models.js';
import type { AmAttachment, AmComposerCommandItem, AmDisplayAttachment, AmMessageSegment, AmQueueItem } from '../ui-composer-types.js';
import type { MeshStore } from '../ui-types.js';
import { buildPromptContent, uid } from '../prompt.js';
import { tr } from '../i18n/index.js';

type SendPrompt = (prompt: string, content: AmPromptContent[], attachments: AmDisplayAttachment[]) => void;

export interface ComposerActions {
  sessionId: string;
  adapterId: string;
  busy?: boolean;
  canStop?: boolean;
  promptCaps?: AmPromptCapabilities | null;
  commands?: AmComposerCommandItem[];
  supportsFork?: boolean;
  hasRewindableCursor?: boolean;
  hasBoundSession?: boolean;
  hasWorktree?: boolean;
  onSend: SendPrompt;
  onInterject?: SendPrompt;
  onQueue: (item: AmQueueItem) => void;
  onSwarmSend?: (text: string, segments: AmMessageSegment[]) => void;
  onCancel: () => void;
  onFork?: () => void;
  onRewindLatest?: () => void;
  onNewSession?: () => void;
  onShowDiff?: () => void;
}

/** Only /swarm is reserved. Advertised CLI names override optional local shortcuts. */
export function composerCommands(actions: ComposerActions, activeSwarm: boolean, startSwarm: () => void) {
  const cli = actions.commands || [];
  const advertised = new Set(cli.map((entry) =>
    (entry.displayName || entry.name || '').replace(/^[\s$/]+/, '').toLowerCase(),
  ));
  const local = new Map<string, () => void>();
  const items: AmComposerCommandItem[] = [];
  function register(name: string, description: string, run?: () => void) {
    if (!run || (name !== 'swarm' && advertised.has(name))) return;
    local.set(name, run);
    items.push({ name, displayName: name, kind: 'command', source: 'plugin', description });
  }
  register('swarm', activeSwarm ? tr('chat.sendToSwarmDesc') : tr('chat.startSwarmDesc'), startSwarm);
  if (actions.hasBoundSession && actions.supportsFork) register('fork', tr('chat.cmdForkDesc'), actions.onFork);
  if (actions.hasBoundSession && actions.hasRewindableCursor) register('rewind', tr('chat.cmdRewindDesc'), actions.onRewindLatest);
  if (actions.busy || actions.canStop) register('stop', tr('chat.cmdStopDesc'), actions.onCancel);
  if (actions.hasBoundSession) register('new', tr('chat.cmdNewDesc'), actions.onNewSession);
  if (actions.hasWorktree) register('diff', tr('chat.cmdDiffDesc'), actions.onShowDiff);
  items.push(...cli.filter((entry) => !local.has(entry.name.toLowerCase())));
  return { items, local };
}

interface Submission {
  text: string;
  segments: AmMessageSegment[];
  attachments: AmAttachment[];
  swarm: boolean;
  interject: boolean;
  commands: () => ReturnType<typeof composerCommands>;
  isCurrent: () => boolean;
  consume: (target: 'command' | 'swarm' | 'agent') => void;
  report: (error: string) => void;
}

/** No DOM or React dependencies: the caller owns draft identity and its consumption. */
export async function submitDraft(
  actions: ComposerActions,
  history: Pick<MeshStore, 'transcriptReady' | 'restoreBeforeSend' | 'busyPairs'>,
  input: Submission,
): Promise<void> {
  const { sessionId, adapterId, busy } = actions;
  const { attachments, segments, interject } = input;
  let text = input.text.trim();
  if (!text && !attachments.length) return;
  // An explicit interjection always goes to the running Agent, even for slash-prefixed text.
  if (interject && !actions.onInterject) return;
  if (!interject) {
    const match = /^\/(\w+)(?:\s|$)/.exec(text);
    const name = match?.[1].toLowerCase();
    const command = name && input.commands().local.get(name);
    const rest = match ? text.slice(match[0].length).trim() : '';
    if (command && !rest) {
      command();
      input.consume('command');
      return;
    }
    if (name === 'swarm' || (input.swarm && actions.onSwarmSend)) {
      if (!actions.onSwarmSend) return;
      if (name === 'swarm') text = rest;
      input.consume('swarm');
      actions.onSwarmSend(text, segments);
      return;
    }
    if (!busy && !history.transcriptReady(sessionId, adapterId)) {
      const ready = await history.restoreBeforeSend(sessionId, adapterId);
      if (!input.isCurrent() || history.busyPairs.has(`${sessionId}:${adapterId}`)) return;
      if (!ready) return input.report(tr('chat.historyRestoreFailed'));
    }
  }

  const built = buildPromptContent(attachments, actions.promptCaps);
  if (built.error !== undefined) return input.report(built.error);
  const prompt = [text, ...built.mentions].filter(Boolean).join(' ').trim();
  const display = attachments.map(({ kind, name, preview }) => ({ kind, name, ...(preview ? { preview } : {}) }));
  input.consume('agent');
  if (interject) actions.onInterject?.(prompt, built.blocks, display);
  else if (busy) actions.onQueue({ id: uid(), text: prompt, content: built.blocks, attachments: display });
  else actions.onSend(prompt, built.blocks, display);
}
