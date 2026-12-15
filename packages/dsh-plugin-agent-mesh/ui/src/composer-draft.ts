/**
 * Draft handoff between the host's resident composer and the mesh takeover composer.
 * The host keeps its own input state, so a switch reads the visible field before the resident
 * composer is hidden; writing back is intentionally not attempted (the host preserves it).
 */

const FIELD_SELECTOR = 'textarea, [contenteditable="true"]';


function isVisible(field: HTMLElement): boolean {
  const rect = field.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}


function fieldText(field: HTMLElement): string {
  if (field instanceof HTMLTextAreaElement) return field.value;
  // `innerText` keeps the line breaks the rich editor renders as blocks.
  return field.innerText || field.textContent || '';
}


/**
 * The text the resident composer currently holds, found by walking up from a node inside it
 * (the agent switch lives in the composer tool row, so its first field-bearing ancestor is the
 * composer itself).
 */
export function readComposerDraft(start: Element | null | undefined): string {
  // Guarded by duck typing: the panel bundle is also loaded without a DOM (host-free tests).
  if (!start || typeof start.querySelectorAll !== 'function') return '';
  for (let node: Element | null = start; node; node = node.parentElement) {
    const field = Array.from(node.querySelectorAll<HTMLElement>(FIELD_SELECTOR)).find(isVisible);
    if (field) return fieldText(field);
  }
  return '';
}


/**
 * The resident composer card's viewport band, read while the element is still on screen.
 * The takeover card cannot know how tall the resident one was, so the switch records it.
 */
export function readComposerBar(start: Element | null | undefined): { top: number; height: number } | null {
  const rect = composerBox(start)?.getBoundingClientRect();
  return rect ? { top: rect.top, height: rect.height } : null;
}

export function composerBox(start: Element | null | undefined): HTMLElement | null {
  if (!start || typeof start.closest !== 'function') return null;
  const bar = start.closest<HTMLElement>('[data-slot="conversation.composer.bar"]');
  if (!bar) return null;
  // Slot outlets can be `display: contents`; the first descendant with a real box is the card.
  for (let box: HTMLElement | null = bar; box; box = box.firstElementChild as HTMLElement | null) {
    const rect = box.getBoundingClientRect();
    if (rect.height > 0) return box;
  }
  return null;
}


/** Places the caret at the end of an editor whose text was written directly. */
export function focusEditorAtEnd(editor: HTMLElement): void {
  if (typeof window === 'undefined') return;
  const selection = window.getSelection?.();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}
