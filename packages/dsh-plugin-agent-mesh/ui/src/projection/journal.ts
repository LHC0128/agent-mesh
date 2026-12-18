/** Pure paging helpers for a member's turn journal (see components/member-conversation.ts). */
export interface JournalItem {
  role: 'user' | 'assistant' | 'tool';
  text: string;
  timestamp: string;
}

export interface JournalPage {
  items: JournalItem[];
  nextBefore: string | null;
  partial: boolean;
}

const itemKey = (item: JournalItem): string => `${item.timestamp}\u0000${item.role}\u0000${item.text}`;

/**
 * Appends a freshly read tail page to what is already loaded. The journal is append-only, so the
 * new page starts somewhere inside the loaded tail: the longest suffix/prefix match is the overlap.
 * No overlap means more than a page was written meanwhile, so the loaded range starts over.
 */
export function mergeJournalTail(loaded: JournalItem[], tail: JournalItem[]): { items: JournalItem[]; contiguous: boolean } {
  if (loaded.length === 0) return { items: tail, contiguous: false };
  const max = Math.min(loaded.length, tail.length);
  for (let k = max; k > 0; k -= 1) {
    let same = true;
    for (let i = 0; i < k && same; i += 1) {
      const a = loaded[loaded.length - k + i];
      const b = tail[i];
      same = a !== undefined && b !== undefined && itemKey(a) === itemKey(b);
    }
    if (same) return { items: [...loaded, ...tail.slice(k)], contiguous: true };
  }
  return { items: tail, contiguous: false };
}

