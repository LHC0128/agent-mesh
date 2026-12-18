import type { SwarmBoardMessage } from '@agent-mesh/swarm';
import type {
  CordisLikeContext,
  DshCommandContext,
  DshCommandDefinition,
  DshCommandResult,
} from './dsh-bridge.js';
import type { MeshServiceBackend, MeshSwarmBackend } from './mesh-backend.js';
import type { SwarmDetailView } from './swarm-types.js';
import { errorMessage } from '@agent-mesh/wire';

const STATUS_POST_LIMIT = 5;

function parseCommand(rawInput: string): { subcommand: string; rest: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) return { subcommand: 'help', rest: '' };
  const spaceIdx = trimmed.search(/\s/);
  if (spaceIdx === -1) {
    const lower = trimmed.toLowerCase();
    if (lower === 'help' || lower === 'status' || lower === 'stop') {
      return { subcommand: lower, rest: '' };
    }
    return { subcommand: 'start', rest: trimmed };
  }
  const head = trimmed.slice(0, spaceIdx).toLowerCase();
  const tail = trimmed.slice(spaceIdx).trim();
  if (head === 'help' || head === 'status' || head === 'stop') {
    return { subcommand: head, rest: tail };
  }
  return { subcommand: 'start', rest: trimmed };
}

function summarizeDeliverySuffix(post: SwarmBoardMessage): string {
  const parts: string[] = [];
  if (post.reviewUndelivered) parts.push('送审未生效');
  const skipped = (post.skippedWakes ?? []).filter((item) => item.reason !== 'non_waking_kind');
  for (const item of skipped) {
    parts.push(`@${item.memberName} 未唤醒:${item.reason}`);
  }
  return parts.length > 0 ? ` [${parts.join('; ')}]` : '';
}

function formatSwarmStatus(detail: SwarmDetailView): string {
  const { swarm, members, budget, board } = detail;
  const lines: string[] = [
    `Swarm: ${swarm.title || swarm.goal || swarm.id} (${swarm.id})`,
    `状态: ${swarm.status} | 自主度: ${swarm.autonomyMode ?? 'autonomous'} | 唤醒预算: ${budget.used}/${budget.limit}`,
  ];
  if (swarm.goal && swarm.title) {
    lines.push(`目标: ${swarm.goal}`);
  }
  lines.push(`成员 (${members.length}):`);
  for (const member of members) {
    const err = member.lastError ? ` · 错误: ${member.lastError}` : '';
    lines.push(
      `  - @${member.name} [${member.role}, ${member.adapterId}, ${member.state}]${err}`,
    );
  }
  const recent = board.slice(-STATUS_POST_LIMIT);
  if (recent.length > 0) {
    lines.push(`最新留言 (${recent.length}/${board.length}):`);
    for (const post of recent) {
      const from = post.sender ? `@${post.sender}` : '你';
      const to = post.mentions.length > 0 ? post.mentions.map((m) => `@${m}`).join(' ') : '@all';
      const body = post.body.replace(/\s+/g, ' ').trim().slice(0, 120);
      lines.push(`  #${post.seq} ${from} -> ${to} (${post.kind})${summarizeDeliverySuffix(post)}: ${body}`);
    }
  } else {
    lines.push('最新留言: 暂无');
  }
  return lines.join('\n');
}

function formatHelp(swarms: Awaited<ReturnType<MeshSwarmBackend['list']>>): string {
  const lines: string[] = [
    '/swarm 用法:',
    '  /swarm <目标>       在当前目录发起多智能体协同',
    '  /swarm status [id]  查看当前或指定 Swarm 状态与最新留言',
    '  /swarm stop [id]    关闭当前或指定 Swarm',
    '  /swarm help         显示此帮助',
  ];
  if (swarms.length === 0) {
    lines.push('当前活动 Swarm: 无');
  } else {
    lines.push(`当前活动 Swarm (${swarms.length}):`);
    for (const entry of swarms) {
      lines.push(
        `  - ${entry.swarm.id} [${entry.swarm.status}] 成员 ${entry.members.length} | 预算 ${entry.budget.used}/${entry.budget.limit} | ${entry.swarm.goal || entry.swarm.title || '(无目标)'}`,
      );
    }
  }
  return lines.join('\n');
}

async function resolveTargetSwarm(
  service: MeshServiceBackend,
  swarmService: MeshSwarmBackend,
  agentId: string | undefined,
  explicitId: string,
): Promise<{ detail?: SwarmDetailView; error?: string }> {
  const details = await swarmService.listDetails();
  if (explicitId) {
    const query = explicitId.trim();
    const matches = details.filter(
      (entry) => entry.swarm.id === query || entry.swarm.id.startsWith(query),
    );
    if (matches.length === 1) return { detail: matches[0] };
    if (matches.length > 1) {
      return { error: `匹配到多个 Swarm（${matches.map((m) => m.swarm.id).join(', ')}），请指定完整 ID。` };
    }
    return { error: `未找到 Swarm: ${query}` };
  }
  if (agentId) {
    const binding = await service.getBinding(agentId);
    const bound = details.find(
      (entry) =>
        (binding?.acpSessionId && entry.coordinatorSessionId === binding.acpSessionId) ||
        entry.swarm.hostSessionId === agentId ||
        (binding?.acpSessionId && entry.swarm.hostSessionId === binding.acpSessionId),
    );
    if (bound) return { detail: bound };
  }
  if (details.length === 1) return { detail: details[0] };
  if (details.length === 0) return { error: '当前没有运行中的 Swarm。' };
  return {
    error: `当前有 ${details.length} 个活动 Swarm（${details.map((d) => d.swarm.id).join(', ')}），请附加 Swarm ID。`,
  };
}

/**
 * Registers the lightweight `/swarm` chat slash command on DSH when `ctx.commands` is present.
 * Conflicts with an already-registered `/swarm` command log a warning and leave plugin startup intact.
 */
export function registerDshSwarmCommand(
  ctx: CordisLikeContext,
  service: MeshServiceBackend,
  swarmService: MeshSwarmBackend,
): Array<() => void> {
  if (!ctx.commands) return [];

  const definition: DshCommandDefinition = {
    name: 'swarm',
    description: '查看、启动或关闭 Agent Mesh 多智能体协同',
    input: { hint: '<目标> | status [id] | stop [id] | help' },
    async handler({ agent, rawInput }: DshCommandContext): Promise<DshCommandResult> {
      const { subcommand, rest } = parseCommand(rawInput);

      if (subcommand === 'help') {
        return { kind: 'success', text: formatHelp(await swarmService.list()) };
      }

      if (subcommand === 'status') {
        const resolved = await resolveTargetSwarm(service, swarmService, agent?.id, rest);
        if (!resolved.detail) {
          return { kind: resolved.error === '当前没有运行中的 Swarm。' ? 'success' : 'error', text: resolved.error ?? '未找到 Swarm。' };
        }
        return { kind: 'success', text: formatSwarmStatus(resolved.detail) };
      }

      if (subcommand === 'stop') {
        const resolved = await resolveTargetSwarm(service, swarmService, agent?.id, rest);
        if (!resolved.detail) {
          return { kind: 'error', text: resolved.error ?? '未找到要关闭的 Swarm。' };
        }
        try {
          const result = await swarmService.shutdown(resolved.detail.swarm.id);
          const restoreNote =
            result.restoreFailures.length > 0
              ? `\n注意：有 ${result.restoreFailures.length} 项模型/推理偏好恢复失败，请在工作台检查。`
              : '';
          return {
            kind: 'success',
            text: `已关闭 Swarm ${resolved.detail.swarm.id}。${restoreNote}`,
          };
        } catch (error) {
          return { kind: 'error', text: `关闭 Swarm 失败：${errorMessage(error)}` };
        }
      }

      const goal = rest.trim();
      if (!goal) {
        return { kind: 'success', text: formatHelp(await swarmService.list()) };
      }

      const agentId = agent?.id?.trim();
      const binding = agentId ? await service.getBinding(agentId) : undefined;
      if (agentId) {
        const existing = (await swarmService.listDetails()).find(
            (entry) =>
              (binding?.acpSessionId && entry.coordinatorSessionId === binding.acpSessionId) ||
              entry.swarm.hostSessionId === agentId,
          );
        if (existing) {
          return {
            kind: 'error',
            text: `当前对话已有运行中的 Swarm (${existing.swarm.id})。请先使用 /swarm status 或 /swarm stop。`,
          };
        }
      }

      const readyAdapters = service
        .listAdapterDetails({ cloneCapabilities: false })
        .filter((adapter) => adapter.found && adapter.enabled);
      const [firstAdapter] = readyAdapters;
      if (firstAdapter === undefined) {
        return { kind: 'error', text: '未检测到可用的 Agent Mesh CLI 适配器，请先在工作台检查配置。' };
      }

      const boundSession = binding?.acpSessionId
        ? await service.getSession(binding.acpSessionId, { includeEvents: false })
        : undefined;
      const useBoundCoordinator = Boolean(
        boundSession && boundSession.session.status !== 'closed',
      );
      const cwd =
        agent?.cwd?.trim() ||
        agent?.workingDirectory?.trim() ||
        binding?.cwd?.trim() ||
        service.getSettings().defaultCwd.trim() ||
        ctx.workingDirectory?.cwd?.trim() ||
        process.cwd();

      try {
        const detail = await swarmService.start({
          ...(useBoundCoordinator && binding?.acpSessionId
            ? { coordinatorSessionId: binding.acpSessionId }
            : { coordinatorAdapterId: firstAdapter.id, cwd }),
          goal,
          allowedAdapters: readyAdapters.map((adapter) => adapter.id),
        });
        const coord = detail.members.find((m) => m.role === 'coordinator');
        return {
          kind: 'success',
          text: [
            `已启动 Swarm ${detail.swarm.id}（协调者：${coord?.adapterId ?? firstAdapter.id}）。`,
            `目标: ${goal}`,
            '可在 Agent Mesh 协同面板实时查看工作图与留言板，或使用 /swarm status 查看进度。',
          ].join('\n'),
        };
      } catch (error) {
        return { kind: 'error', text: `启动 Swarm 失败：${errorMessage(error)}` };
      }
    },
  };

  try {
    return [ctx.commands.register(definition)];
  } catch (error) {
    ctx.logger?.warn?.('[agent-mesh] /swarm command registration skipped:', errorMessage(error));
    return [];
  }
}
