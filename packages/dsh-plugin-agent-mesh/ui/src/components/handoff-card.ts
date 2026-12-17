/** Removable handoff context card shown above the target composer before sending. */
import type { HandoffBundle } from '../contracts.js';
import { tr } from '../i18n/index.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { h, hostEl, hostUiComponent, React } from '../runtime.js';
import { glyph } from '../host-ui.js';
import { cancelNativeHandoff, fetchNativeHandoff } from '../api.js';
import { store, useMeshStore } from '../store.js';

export function formatHandoffReceipt(handoff: HandoffBundle): string {
  const agent = displayAdapterName(handoff.sourceAdapterId);
  if (handoff.mode === 'file' && handoff.filePath) {
    return tr('chat.handoffReceiptFile', {
      agent,
      count: handoff.messageCount,
      path: handoff.filePath,
    });
  }
  return tr('chat.handoffReceiptInline', {
    agent,
    count: handoff.messageCount,
  });
}

export function handoffQuoteSummary(handoff: HandoffBundle): {
  label: string;
  title: string;
  detail?: string;
  body?: string;
} {
  const agent = displayAdapterName(handoff.sourceAdapterId);
  const modeText =
    handoff.mode === 'file' && handoff.filePath
      ? tr('chat.handoffModeFile', { path: handoff.filePath })
      : tr('chat.handoffModeInline');
  return {
    label: tr('chat.handoffTitle', { agent, count: handoff.messageCount }),
    title: tr('chat.handoffTitle', { agent, count: handoff.messageCount }),
    detail: modeText,
    ...(handoff.preview ? { body: handoff.preview } : {}),
  };
}

export function HandoffCard(props: {
  handoff: HandoffBundle;
  onRemove: () => void;
}) {
  const { handoff, onRemove } = props;
  const [expanded, setExpanded] = React.useState(false);
  const QuotePreview = hostUiComponent('QuotePreview');
  if (QuotePreview) {
    // Same quote chip the native DSH composer shows for this handoff; hovering reveals the block.
    return h(
      'div',
      { className: 'am-handoff-card', 'data-mode': handoff.mode, 'data-host': 'true' },
      h('span', { className: 'am-handoff-face', 'aria-hidden': true }, h(AgentFace, { adapterId: handoff.sourceAdapterId, size: 22 })),
      hostEl(QuotePreview, {
        text: handoff.promptBlock,
        summary: handoffQuoteSummary(handoff),
        removal: { label: tr('chat.handoffRemove'), onRemove },
      }),
    );
  }
  const agent = displayAdapterName(handoff.sourceAdapterId);
  const modeLabel =
    handoff.mode === 'file' && handoff.filePath
      ? tr('chat.handoffModeFile', { path: handoff.filePath })
      : tr('chat.handoffModeInline');

  return h(
    'div',
    { className: 'am-handoff-card', 'data-mode': handoff.mode },
    h(
      'div',
      { className: 'am-handoff-head' },
      h(
        'div',
        { className: 'am-handoff-meta' },
        h(AgentFace, { adapterId: handoff.sourceAdapterId, size: 20 }),
        h('span', { className: 'am-handoff-badge' }, tr('chat.handoffBadge')),
        h('span', { className: 'am-handoff-title' }, tr('chat.handoffTitle', { agent, count: handoff.messageCount })),
        h('span', { className: 'am-handoff-mode', title: handoff.filePath || modeLabel }, modeLabel),
      ),
      h(
        'div',
        { className: 'am-handoff-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            'aria-expanded': String(expanded),
            onClick: () => setExpanded((prev) => !prev),
          },
          expanded ? tr('chat.handoffHidePreview') : tr('chat.handoffShowPreview'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-chip-x',
            title: tr('chat.handoffRemove'),
            'aria-label': tr('chat.handoffRemove'),
            onClick: onRemove,
          },
          glyph('close'),
        ),
      ),
    ),
    handoff.preview ? h('div', { className: 'am-handoff-preview' }, handoff.preview) : null,
    expanded ? h('pre', { className: 'am-handoff-body' }, handoff.promptBlock) : null,
  );
}

/**
 * Native composer chip for a handoff the server holds for this DSH session: DSH's next turn
 * receives it as a context row. It re-checks the server whenever a turn starts or ends, so the
 * chip disappears once a turn took the handoff (or the server no longer holds it).
 */
export function NativeHandoffChip(props: { sessionId: string; running: boolean }) {
  const { sessionId, running } = props;
  const handoff = useMeshStore((s) => s.nativeHandoffBySession.get(sessionId) || null);
  const handoffId = handoff?.id || '';
  React.useEffect(() => {
    if (!handoffId) return;
    let cancelled = false;
    void fetchNativeHandoff(sessionId)
      .then((held) => {
        if (!cancelled && held?.id !== handoffId) store.setNativeHandoff(sessionId, null);
      })
      .catch((error) => store.reportError(tr('chat.srcPrepareHandoff'), error));
    return () => {
      cancelled = true;
    };
  }, [sessionId, handoffId, running]);
  if (!handoff) return null;
  const label = tr('chat.handoffTitle', { agent: displayAdapterName(handoff.sourceAdapterId), count: handoff.messageCount });
  const remove = () => {
    store.setNativeHandoff(sessionId, null);
    void cancelNativeHandoff(sessionId).catch((error) => store.reportError(tr('chat.srcPrepareHandoff'), error));
  };
  return h(
    'span',
    { className: 'am-native-handoff', title: tr('chat.nativeHandoffTitle', { label }), 'data-handoff': handoff.id },
    h(AgentFace, { adapterId: handoff.sourceAdapterId, size: 18 }),
    h('span', { className: 'am-native-handoff-label' }, label),
    h('span', { className: 'am-native-handoff-short' }, tr('chat.nativeHandoffShort', { count: handoff.messageCount })),
    h(
      'button',
      {
        type: 'button',
        className: 'am-chip-x',
        title: tr('chat.handoffRemove'),
        'aria-label': tr('chat.handoffRemove'),
        onClick: remove,
      },
      glyph('close'),
    ),
  );
}
