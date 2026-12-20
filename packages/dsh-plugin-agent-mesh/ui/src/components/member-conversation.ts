/**
 * The whole conversation of one live swarm member for the activity tab.
 *
 * The live feed only holds what this page saw since it opened (plus the host's short ring of recent
 * events), so on its own it shows the last few steps. The host also journals every finished turn
 * per member version (answers and tool summaries, append-only). This hook pages that journal from
 * its tail, interleaves the board posts addressed to the member, and keeps only the turn still in
 * progress from the live feed, so finished turns are never shown twice.
 */
import { React } from '../runtime.js';
import { apiJson, describeError } from '../api.js';
import { tr } from '../i18n/index.js';
import { store } from '../store.js';
import type { AmChatMessage, AmWakePost } from '../ui-composer-types.js';
import type { SwarmBoardMessage, SwarmMemberRecord } from '../contracts.js';
import { mergeJournalTail, type JournalItem, type JournalPage } from '../projection/journal.js';

const PAGE_LIMIT = 100;
/** A turn's journal is appended right after it ends; give the write a moment before re-reading. */
const REFRESH_DELAY_MS = 800;

function journalUrl(swarmId: string, member: string, version: number, before?: string | null): string {
  const params = new URLSearchParams({ member, version: String(version), limit: String(PAGE_LIMIT) });
  if (before) params.set('before', before);
  return `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/history/transcript?${params}`;
}

function journalMessage(item: JournalItem, index: number): AmChatMessage {
  const id = `journal:${index}:${item.timestamp}`;
  if (item.role !== 'tool') return { id, role: item.role, text: item.text };
  // Tool rows are journaled as "<kind> · <status>" summaries; titles and payloads are never kept.
  // A swarm call the host refused carries its reason as a third part.
  const [kind, status, ...reason] = item.text.split(' · ');
  const text = [kind || tr('chat.toolCall'), ...reason].join(' · ');
  return { id, role: 'tool', text, kind: kind || undefined, status: status || 'completed' };
}

/** Posts the member received (from the coordinator, peers or the system) and the ones it posted. */
function boardMessages(member: SwarmMemberRecord, members: SwarmMemberRecord[], board: SwarmBoardMessage[], since: string | null) {
  const adapterOf = (name: string | null) => members.find((m) => m.name === name)?.adapterId;
  const out: Array<{ at: string; message: AmChatMessage }> = [];
  let wake: { at: string; posts: AmWakePost[] } | null = null;
  const flushWake = () => {
    const first = wake?.posts[0];
    if (!wake || !first) return;
    out.push({
      at: wake.at,
      message: {
        id: `board-in:${member.name}:${first.seq}`,
        role: 'tool',
        kind: 'swarm_wake',
        text: wake.posts.map((post) => `@${post.sender}`).join(', '),
        wake: { posts: wake.posts, memberName: member.name, memberRole: member.role === 'coordinator' ? 'coordinator' : 'worker' },
      },
    });
    wake = null;
  };
  for (const post of board) {
    if (since && post.createdAt < since) continue;
    if (!post.body.trim()) continue;
    const sender = post.sender ?? 'system';
    if (sender === member.name) {
      flushWake();
      out.push({
        at: post.createdAt,
        message: {
          id: `board-out:${member.name}:${post.seq}`,
          role: 'assistant',
          text: post.body,
          boardSource: { label: tr('swarm.boardResultLabel', { sender, seq: post.seq }), adapterId: member.adapterId },
        },
      });
      continue;
    }
    // Operator posts are journaled as the member's own user turns already.
    if (sender === 'user') continue;
    const addressed = post.mentions.includes(member.name)
      || (member.role === 'coordinator' && post.mentions.length === 0);
    if (!addressed) continue;
    const entry: AmWakePost = { seq: post.seq, sender, kind: post.kind, body: post.body, adapterId: adapterOf(sender) };
    if (wake) wake.posts.push(entry);
    else wake = { at: post.createdAt, posts: [entry] };
  }
  flushWake();
  return out;
}

export interface MemberConversation {
  /** Null until the journal answered (or failed): callers fall back to the live feed alone. */
  messages: AmChatMessage[] | null;
  hasOlder: boolean;
  loadingOlder: boolean;
  loadOlder: () => void;
  partial: boolean;
  error: string | null;
}

export function useMemberConversation(input: {
  swarmId: string | null;
  member: SwarmMemberRecord | null;
  members: SwarmMemberRecord[];
  board: SwarmBoardMessage[];
  feed: AmChatMessage[];
}): MemberConversation {
  const { swarmId, member, members, board, feed } = input;
  const version = member?.activeVersion ?? 1;
  const scope = swarmId && member ? `${swarmId}\u0000${member.name}\u0000${version}` : '';
  const [state, setState] = React.useState<{
    scope: string;
    items: JournalItem[];
    olderCursor: string | null;
    partial: boolean;
    error: string | null;
    /** Last live-feed id already covered by the journal; the tail after it is the running turn. */
    feedMark: string | null;
  } | null>(null);
  const [loadingOlder, setLoadingOlder] = React.useState(false);
  const feedRef = React.useRef(feed);
  feedRef.current = feed;
  const sessionId = member?.sessionId ?? null;
  // The journal is read once the live feed holds its replayed recent events, so the turn in
  // progress can be told apart from turns the journal already has. Ask for that replay here: the
  // member selected when the page loads is not hydrated by anything else, and the store does not
  // re-render this pane when the replay changes nothing, so the settled promise drives it.
  const [settledSession, setSettledSession] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!sessionId || store.hydratedFeedSessions.has(sessionId)) return undefined;
    let alive = true;
    void store.loadSessionHistory(sessionId).finally(() => {
      if (alive) setSettledSession(sessionId);
    });
    return () => {
      alive = false;
    };
  }, [sessionId]);
  const hydrated = !sessionId || store.hydratedFeedSessions.has(sessionId) || settledSession === sessionId;
  // Re-read the tail whenever a turn completes or the member changes state.
  const refreshKey = `${scope}\u0000${member?.sessionTurnCount ?? 0}\u0000${member?.state ?? ''}\u0000${hydrated}`;
  const firstLoad = state?.scope !== scope;

  React.useEffect(() => {
    if (!scope || !swarmId || !member || !hydrated) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void apiJson<JournalPage>(journalUrl(swarmId, member.name, version), { signal: controller.signal }).then(
        (page) => {
          if (controller.signal.aborted) return;
          setState((prev) => {
            const same = prev?.scope === scope;
            const merged = same ? mergeJournalTail(prev.items, page.items) : { items: page.items, contiguous: false };
            return {
              scope,
              items: merged.items,
              olderCursor: same && merged.contiguous ? prev.olderCursor : page.nextBefore,
              partial: page.partial || Boolean(same && prev.partial && merged.contiguous),
              error: null,
              feedMark: feedRef.current.at(-1)?.id ?? null,
            };
          });
        },
        (error) => {
          if (controller.signal.aborted) return;
          setState((prev) => ({
            scope,
            items: prev?.scope === scope ? prev.items : [],
            olderCursor: prev?.scope === scope ? prev.olderCursor : null,
            partial: false,
            error: describeError(error, tr('swarm.historyLoadFailedShort')),
            feedMark: prev?.scope === scope ? prev.feedMark : null,
          }));
        },
      );
    }, firstLoad ? 0 : REFRESH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [refreshKey]);

  const current = state?.scope === scope ? state : null;

  const loadOlder = () => {
    if (!current?.olderCursor || !swarmId || !member || loadingOlder) return;
    setLoadingOlder(true);
    void apiJson<JournalPage>(journalUrl(swarmId, member.name, version, current.olderCursor)).then(
      (page) => {
        setState((prev) => (prev?.scope === scope
          ? { ...prev, items: [...page.items, ...prev.items], olderCursor: page.nextBefore, partial: prev.partial || page.partial }
          : prev));
      },
      (error) => {
        setState((prev) => (prev?.scope === scope
          ? { ...prev, error: describeError(error, tr('swarm.historyLoadFailedShort')) }
          : prev));
      },
    ).finally(() => setLoadingOlder(false));
  };

  const messages = ((): AmChatMessage[] | null => {
    if (!current || !member) return null;
    const journal = current.items.map((item, index) => ({ at: item.timestamp, message: journalMessage(item, index) }));
    const since = current.olderCursor ? current.items[0]?.timestamp ?? null : null;
    const posts = boardMessages(member, members, board, since);
    const merged: Array<{ at: string; message: AmChatMessage }> = [];
    let p = 0;
    for (const entry of journal) {
      let post = posts[p];
      while (post && post.at <= entry.at) { merged.push(post); post = posts[++p]; }
      merged.push(entry);
    }
    merged.push(...posts.slice(p));
    const markAt = current.feedMark ? feed.findIndex((item) => item.id === current.feedMark) : -1;
    // Wake cards in the live feed repeat the board posts merged above.
    // No mark (the feed was empty when the journal was read) or a mark trimmed away: all of it is new.
    const tail = (markAt >= 0 ? feed.slice(markAt + 1) : feed)
      .filter((item) => item.kind !== 'swarm_wake');
    return [...merged.map((entry) => entry.message), ...tail];
  })();

  return {
    messages,
    hasOlder: Boolean(current?.olderCursor),
    loadingOlder,
    loadOlder,
    partial: Boolean(current?.partial),
    error: current?.error ?? null,
  };
}
