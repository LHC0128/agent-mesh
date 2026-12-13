/**
 * transcript rows: plan blocks and the message timeline.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmPermissionResolution, AmPlanEntry } from '../ui-models.js';
import { h, memoComponent, React } from '../runtime.js';
import type { AmChatMessage } from '../ui-composer-types.js';
import { getMarkdown, getThoughtBlock } from '../markdown.js';
import { AgentFace, AgentLogo, displayAdapterName } from '../marks.js';
import { describeToolContent } from '../prompt.js';
import type { AmDict } from '../ui-types.js';
import { decideApproval } from '../api.js';
import { store } from '../store.js';
import type { PendingPermissionView } from '../contracts.js';

export function PlanBlock(props: { entries?: AmPlanEntry[] }) {
  const entries = props.entries || [];
  const [open, setOpen] = React.useState(true);
  if (entries.length === 0) return null;
  const done = entries.filter((entry) => entry.status === 'completed').length;
  return h(
    'div',
    { className: 'am-plan' },
    h(
      'button',
      { type: 'button', className: 'am-plan-head', onClick: () => setOpen((value) => !value) },
      h('span', null, `计划 ${done}/${entries.length}`),
      h('span', null, open ? '▾' : '▸'),
    ),
    open
      ? entries.map((entry, index) =>
          h(
            'div',
            {
              key: index,
              className: 'am-plan-item',
              'data-status': entry.status || 'pending',
            },
            h(
              'span',
              null,
              entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '◐' : '○',
            ),
            h('span', null, entry.content),
          ),
        )
      : null,
  );
}


export function TranscriptView(props: {
  messages: AmChatMessage[];
  adapterId: string;
  busy?: boolean;
  className?: string;
}) {
  const bodyRef = React.useRef<HTMLDivElement | null>(null);
  const bottomRef = React.useRef<HTMLDivElement | null>(null);
  const stickyRef = React.useRef<boolean | null>(null);
  if (stickyRef.current === null) stickyRef.current = true;
  const [showJump, setShowJump] = React.useState(false);

  const handleScroll = () => {
    const el = bodyRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
    stickyRef.current = nearBottom;
    setShowJump((prev) => (prev === !nearBottom ? prev : !nearBottom));
  };

  React.useEffect(() => {
    if (stickyRef.current) {
      bottomRef.current?.scrollIntoView?.({ block: 'end' });
    }
  }, [props.messages.length, props.messages[props.messages.length - 1]?.text, props.busy]);

  const lastMsg = props.messages[props.messages.length - 1];
  const waitingFirstToken = Boolean(props.busy) && !(lastMsg?.role === 'assistant' && lastMsg?.streaming);

  return h(
    'div',
    { className: 'am-scroll-wrap' },
    h(
      'div',
      { ref: bodyRef, className: props.className || 'am-mesh-body', onScroll: handleScroll },
      ...props.messages.map((m) => {
        if (m.role === 'thought') return h(getThoughtBlock(), { key: m.id, text: m.text });
        if (m.role === 'tool') return h(getToolRow(), { key: m.id, message: m });
        if (m.role === 'user') {
          const hasSegments = Array.isArray(m.segments) && m.segments.length > 0;
          return h(
            'div',
            { key: m.id, className: 'am-msg user' },
            hasSegments
              ? m.segments!.map((seg, idx) =>
                  seg.type === 'agent' || seg.type === 'member'
                    ? h(
                        'span',
                        {
                          key: `seg-${idx}`,
                          className: 'am-mention-pill in-msg',
                          'data-kind': seg.type === 'member' ? 'member' : 'adapter',
                          'data-adapter': seg.adapterId || '',
                          title:
                            seg.type === 'agent'
                              ? `智能体：${seg.label}${seg.meta ? ` (${seg.meta})` : ''}`
                              : `协同成员：@${seg.memberName || seg.label}`,
                        },
                        h(AgentLogo, { adapterId: seg.adapterId || 'dsh', size: 13 }),
                        h('span', null, seg.label),
                        seg.meta ? h('span', { className: 'am-mention-meta' }, `· ${seg.meta}`) : null,
                      )
                    : seg.text,
                )
              : m.text,
            m.attachments && m.attachments.length
              ? h(
                  'div',
                  { className: 'am-attach-row' },
                  ...m.attachments.map((item, index) =>
                    h(
                      'span',
                      { key: index, className: 'am-chip' },
                      item.preview ? h('img', { src: item.preview, alt: '' }) : null,
                      h('span', { className: 'am-chip-name' }, item.name),
                    ),
                  ),
                )
              : null,
          );
        }
        if (m.role === 'error') {
          return h('div', { key: m.id, className: 'am-msg error' }, m.text);
        }
        return h(
          'div',
          { key: m.id, className: 'am-msg assistant' },
          h(AgentFace, { adapterId: props.adapterId, size: 22 }),
          h('div', { className: 'am-msg-body' }, h(getMarkdown(), { text: m.text })),
        );
      }),
      waitingFirstToken
        ? h(
            'div',
            { className: 'am-msg assistant' },
            h(AgentFace, { adapterId: props.adapterId, size: 22 }),
            h(
              'div',
              { className: 'am-typing' },
              h('span', { className: 'am-typing-pulse' }),
              h('span', null, '正在响应…'),
            ),
          )
        : null,
      h('div', { ref: bottomRef }),
    ),
    showJump
      ? h(
          'button',
          {
            type: 'button',
            className: 'am-scroll-bottom',
            onClick: () => {
              stickyRef.current = true;
              setShowJump(false);
              bottomRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
            },
          },
          '↓ 回到底部',
        )
      : null,
  );
}


const ToolRowInner = function ToolRow(props: { message: AmChatMessage }) {
  const message = props.message;
  const [open, setOpen] = React.useState(false);
  const detail = describeToolContent(message.content);
  return h(
    'div',
    { className: 'am-tool', 'data-status': message.status || '' },
    h(
      'div',
      { className: 'am-tool-main' },
      h('span', null, message.status === 'failed' || message.status === 'error' ? '✕' : '▸'),
      h('span', null, message.text),
      detail
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-tool-toggle',
              onClick: () => setOpen((value) => !value),
            },
            open ? '收起' : detail.summary,
          )
        : null,
    ),
    open && detail ? h('pre', { className: 'am-tool-detail' }, detail.body) : null,
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let toolRowMemo: typeof ToolRowInner | null = null;
export function getToolRow(): typeof ToolRowInner {
  return (toolRowMemo ??= memoComponent(ToolRowInner));
}


export function ApprovalQueueRows(props: { approvals?: PendingPermissionView[] }) {
  const approvals = props.approvals || [];
  if (approvals.length === 0) return null;
  const decide = async (approvalId: string, payload: AmPermissionResolution | AmDict): Promise<void> => {
    try {
      await decideApproval(approvalId, payload);
    } catch (error) {
      store.reportError(error, '提交审批失败');
    }
    if (store.sseState !== 'open') await store.refreshState();
  };

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
    ...approvals.map((ap) =>
      h(
        'div',
        { key: ap.id, className: 'am-approval-row' },
        h(
          'span',
          null,
          h('strong', null, `${displayAdapterName(ap.adapterId)}`),
          ` 请求执行：${ap.title}`,
        ),
        h(
          'div',
          { className: 'am-ctrl-group' },
          ...(ap.options || []).map((opt) =>
            h(
              'button',
              {
                key: opt.optionId,
                type: 'button',
                className: `am-btn tiny ${String(opt.kind).startsWith('allow') ? 'primary' : ''}`,
                onClick: () => void decide(ap.id, { outcome: 'selected', optionId: opt.optionId }),
              },
              opt.name || opt.optionId,
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny danger',
              onClick: () => void decide(ap.id, { outcome: 'cancelled' }),
            },
            '取消',
          ),
        ),
      ),
    ),
  );
}
