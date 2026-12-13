/**
 * transcript rows: plan blocks, the message timeline and the collapsible execution log.
 * Raw tool calls and thinking fold into one collapsed area per burst so answers stay readable.
 */
import type { AmPermissionResolution, AmPlanEntry } from '../ui-models.js';
import { h, memoComponent, React } from '../runtime.js';
import type { AmChatMessage } from '../ui-composer-types.js';
import { getMarkdown, getThoughtBlock } from '../markdown.js';
import { AgentFace, AgentLogo, displayAdapterName } from '../marks.js';
import { describeToolContent } from '../prompt.js';
import type { AmDict, AmNode } from '../ui-types.js';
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


/**
 * Low-level agent activity belongs in the collapsed execution log. Agent-emitted tool calls carry
 * the ACP toolCallId; the panel's own status notices ("已向 @x 派发任务", "等待授权") do not, and
 * stay in the timeline because they are answers to the user, not raw execution noise.
 */
function isLowLevelRecord(message: AmChatMessage): boolean {
  if (message.role === 'thought') return true;
  return message.role === 'tool' && Boolean(message.toolCallId);
}

/** Tool statuses that must surface as an error badge on the collapsed log header. */
const FAILED_TOOL_STATUSES: ReadonlySet<string> = new Set(['failed', 'error']);

export interface AmTranscriptLogItem {
  kind: 'log';
  key: string;
  entries: AmChatMessage[];
  failed: number;
}

export interface AmTranscriptMessageItem {
  kind: 'message';
  key: string;
  message: AmChatMessage;
}

export type AmTranscriptItem = AmTranscriptLogItem | AmTranscriptMessageItem;


/**
 * Folds every contiguous run of low-level records (tool calls and thinking) into one collapsible
 * log item, so a turn shows its answers instead of dozens of raw tool rows.
 *
 * The key is the first record's id: while a burst is still streaming, the item keeps its identity,
 * so React keeps the user's expanded/collapsed choice instead of remounting the log.
 */
export function groupTranscriptItems(messages: AmChatMessage[]): AmTranscriptItem[] {
  const items: AmTranscriptItem[] = [];
  let burst: AmChatMessage[] = [];
  const flush = (): void => {
    if (burst.length === 0) return;
    items.push({
      kind: 'log',
      key: `log:${burst[0].id}`,
      entries: burst,
      failed: burst.filter((entry) => FAILED_TOOL_STATUSES.has(String(entry.status || ''))).length,
    });
    burst = [];
  };
  for (const message of messages) {
    if (isLowLevelRecord(message)) {
      burst.push(message);
      continue;
    }
    flush();
    items.push({ kind: 'message', key: `msg:${message.id}`, message });
  }
  flush();
  return items;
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
  const items = groupTranscriptItems(props.messages);
  const lastItem = items[items.length - 1];
  // Only the trailing burst is still running; older bursts are finished records.
  const runningKey = props.busy && lastItem?.kind === 'log' ? lastItem.key : '';

  return h(
    'div',
    { className: 'am-scroll-wrap' },
    h(
      'div',
      { ref: bodyRef, className: props.className || 'am-mesh-body', onScroll: handleScroll },
      ...items.map((item) => {
        if (item.kind === 'log') {
          return h(ExecutionLog, {
            key: item.key,
            entries: item.entries,
            failed: item.failed,
            running: item.key === runningKey,
          });
        }
        const m = item.message;
        if (m.role === 'user') {
          const hasSegments = Array.isArray(m.segments) && m.segments.length > 0;
          return h(
            'div',
            { key: item.key, className: 'am-msg user' },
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
                  ...m.attachments.map((attachment, index) =>
                    h(
                      'span',
                      { key: index, className: 'am-chip' },
                      attachment.preview ? h('img', { src: attachment.preview, alt: '' }) : null,
                      h('span', { className: 'am-chip-name' }, attachment.name),
                    ),
                  ),
                )
              : null,
          );
        }
        if (m.role === 'tool') {
          // Panel notices have no toolCallId, so they are not folded into the execution log.
          return h(getToolRow(), { key: item.key, message: m });
        }
        if (m.role === 'error') {
          return h('div', { key: item.key, className: 'am-msg error' }, m.text);
        }
        return h(
          'div',
          { key: item.key, className: 'am-msg assistant' },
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


const ToolRowInner = function ToolRow(props: { message: AmChatMessage; detailed?: boolean }) {
  const message = props.message;
  // Inside an expanded execution log the record is already fully visible; standalone rows stay closed.
  const [open, setOpen] = React.useState(Boolean(props.detailed));
  const detail = describeToolContent(message.content);
  const failed = message.status === 'failed' || message.status === 'error';
  const running = message.status === 'pending' || message.status === 'in_progress';
  // Status glyph, not an expand caret: the detail button below owns that affordance.
  const icon = failed ? '✕' : running ? '◐' : message.status === 'completed' ? '✓' : '▸';
  return h(
    'div',
    { className: 'am-tool', 'data-status': message.status || '' },
    h(
      'div',
      { className: 'am-tool-main' },
      h('span', null, icon),
      h('span', null, message.text),
      detail
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-tool-toggle',
              title: open ? '收起工具返回结果' : `展开工具返回结果：${detail.summary}`,
              onClick: () => setOpen((value) => !value),
            },
            open ? '收起结果' : detail.summary,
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


export interface AmExecutionLogProps {
  entries: AmChatMessage[];
  failed: number;
  running?: boolean;
}


/**
 * The one collapsible area for raw agent activity. Only the header is mounted while collapsed, so
 * a long turn stays readable; the records mount on demand and keep their original text, params,
 * results and error status.
 *
 * Toggling is local component state: it never calls the store or the ACP session, so expanding and
 * collapsing cannot change what the agent is doing. The header keeps a failure badge so an
 * important error stays visible even while the log is collapsed.
 */
export function ExecutionLog(props: AmExecutionLogProps) {
  const [open, setOpen] = React.useState(false);
  const count = props.entries.length;
  const failed = props.failed;
  return h(
    'div',
    {
      className: 'am-exec-log',
      'data-open': String(open),
      'data-failed': String(failed > 0),
    },
    h(
      'button',
      {
        type: 'button',
        className: 'am-exec-log-head',
        'aria-expanded': String(open),
        title: open
          ? '收起执行日志'
          : '展开执行日志，查看完整工具调用与思考记录（不影响 Agent 执行）',
        onClick: () => setOpen((value) => !value),
      },
      h('span', { className: 'am-exec-log-caret' }, open ? '▾' : '▸'),
      h('span', { className: 'am-exec-log-title' }, '执行日志'),
      h('span', { className: 'am-exec-log-meta' }, `· ${count} 条`),
      failed > 0
        ? h(
            'span',
            {
              className: 'am-exec-log-alert',
              role: 'alert',
              title: `${failed} 条工具调用失败，展开可查看错误详情`,
            },
            `⚠ ${failed} 项失败`,
          )
        : null,
      props.running
        ? h(
            'span',
            { className: 'am-exec-log-running' },
            h('span', { className: 'am-typing-pulse' }),
            '运行中',
          )
        : null,
    ),
    open
      ? h(
          'div',
          { className: 'am-exec-log-body' },
          ...props.entries.map((entry, index) => renderLogRecord(entry, index)),
        )
      : null,
  );
}


/** Expanded records reuse the existing tool row and thought block; both open their body by default. */
function renderLogRecord(entry: AmChatMessage, index: number): AmNode {
  const key = entry.id || `record-${index}`;
  if (entry.role === 'thought') {
    return h(getThoughtBlock(), { key, text: entry.text, defaultOpen: true });
  }
  return h(getToolRow(), { key, message: entry, detailed: true });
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
