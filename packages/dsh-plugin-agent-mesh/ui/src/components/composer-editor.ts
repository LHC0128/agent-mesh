/** DOM editing only. No knowledge of Agent commands, capabilities, or dispatch. */
import type { AmCaretTrigger } from '../ui-composer-types.js';
import type { AmDomEvent, AmRef } from '../ui-types.js';
import { focusEditorAtEnd } from '../composer-draft.js';

function selectionRange(editor: HTMLElement): Range | null {
  const selection = window.getSelection?.();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  return editor.contains(range.commonAncestorContainer) ? range : null;
}

function triggerRange(editor: HTMLElement, trigger: AmCaretTrigger | null): Range | null {
  if (!trigger || !editor.contains(trigger.node) || trigger.node.nodeType !== 3) return null;
  const length = (trigger.node.nodeValue || '').length;
  const start = Math.max(0, Math.min(trigger.startOffset, length));
  const range = document.createRange();
  range.setStart(trigger.node, start);
  range.setEnd(trigger.node, Math.max(start, Math.min(trigger.endOffset, length)));
  return range;
}

function placeCaret(node: Text, offset: number): Range {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = window.getSelection?.();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return range.cloneRange();
}

/** Keep the last caret when the user clicks an external suggestion or mention control. */
export function editorSelection(editorRef: AmRef<HTMLElement | null>, saved: AmRef<Range | null>) {
  function saveCurrentSelection() {
    const editor = editorRef.current;
    if (!editor || typeof window === 'undefined') return;
    const range = selectionRange(editor);
    if (range) saved.current = range.cloneRange();
  }
  function insertNodeIntoEditor(node: Node, trigger: AmCaretTrigger | null) {
    const editor = editorRef.current;
    if (!editor || typeof document === 'undefined') return;
    editor.focus();
    let range = triggerRange(editor, trigger) || selectionRange(editor)?.cloneRange();
    if (!range && saved.current && editor.contains(saved.current.commonAncestorContainer)) {
      range = saved.current.cloneRange();
    }
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    range.deleteContents();
    const separator = document.createTextNode(' ');
    range.insertNode(separator);
    range.insertNode(node);
    saved.current = placeCaret(separator, 1);
  }
  function replaceTrigger(text: string, trigger: AmCaretTrigger | null) {
    const editor = editorRef.current;
    if (!editor) return false;
    const range = triggerRange(editor, trigger);
    if (range) {
      const node = document.createTextNode(text);
      range.deleteContents();
      range.insertNode(node);
      saved.current = placeCaret(node, text.length);
    } else {
      editor.textContent = text;
      focusEditorAtEnd(editor);
      saveCurrentSelection();
    }
    return true;
  }
  return { saveCurrentSelection, insertNodeIntoEditor, replaceTrigger };
}

export function pasteIntoEditor(
  editor: HTMLElement | null, event: AmDomEvent, addFiles: (files: File[]) => void, onInput: () => void,
) {
  const files = Array.from(event.clipboardData?.files || []);
  if (files.length) {
    event.preventDefault();
    addFiles(files);
    return;
  }
  const plain = event.clipboardData?.getData?.('text/plain');
  if (typeof plain !== 'string') return;
  event.preventDefault();
  if (!editor || typeof document === 'undefined') return;
  const range = selectionRange(editor);
  if (!range) return;
  const node = document.createTextNode(plain);
  range.deleteContents();
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  onInput();
}

/** IME owns the keyboard until composition ends; suggestions take precedence over submit. */
export function editorKeyAction(event: AmDomEvent, composing: boolean, hasItems: boolean, canInterject: boolean, nativeSteering: boolean) {
  if (event.nativeEvent?.isComposing || composing) return;
  if (hasItems) {
    if (event.key === 'ArrowDown') return 'next';
    if (event.key === 'ArrowUp') return 'previous';
    if (event.key === 'Enter' || event.key === 'Tab') return 'pick';
    if (event.key === 'Escape') return 'dismiss';
  }
  if (event.key !== 'Enter') return;
  if (canInterject && (event.ctrlKey || event.metaKey)) return 'interject';
  if (!event.shiftKey) return canInterject && nativeSteering ? 'interject' : 'submit';
  return undefined;
}
