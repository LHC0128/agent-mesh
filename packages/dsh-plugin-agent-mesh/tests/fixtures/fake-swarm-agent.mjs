// Raw ACP v1 (ndjson JSON-RPC over stdio) fake agent used by the swarm tests.
// It records everything it receives in a per-process JSONL log and can drive the
// attached swarm MCP endpoint, request permissions and emit tool calls.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';

const logDir = process.env.FAKE_SWARM_LOG_DIR;
const logFile = logDir ? path.join(logDir, `agent-${process.pid}.jsonl`) : null;
const disableLoadSession = process.env.FAKE_SWARM_DISABLE_LOAD_SESSION === '1';
// Opt-in `session/resume` (context reattach without history replay); FAIL simulates a lost session.
const enableResume = process.env.FAKE_SWARM_ENABLE_RESUME === '1';
const failResume = process.env.FAKE_SWARM_FAIL_RESUME === '1';
// Opt-in native steering (`_session/steering`): initialize advertises `_meta.steering.supported`.
const enableSteering = process.env.FAKE_SWARM_ENABLE_STEERING === '1';
// Opt-in: advertise the model as a config option (like dsh) instead of only `models`.
const modelConfigOption = process.argv.includes('--model-config-option');
// Opt-in delays so tests can prove that N sessions are created / closed in parallel.
const sessionNewDelayMs = Number(process.env.FAKE_SWARM_SESSION_NEW_DELAY_MS ?? 0);
const sessionCloseDelayMs = Number(process.env.FAKE_SWARM_SESSION_CLOSE_DELAY_MS ?? 0);
// Tests that assert the host's turn-summary extraction disable the prompt echo so the only
// assistant text of a turn is what a test directive emitted. Default keeps the historical echo.
const echoPrompts = process.env.FAKE_SWARM_ECHO !== '0';

const sessions = new Map();
const pendingRequests = new Map();
const pendingPrompts = new Map();
let sessionCounter = 0;
let rpcId = 1;

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function notify(method, params) {
  send({ jsonrpc: '2.0', method, params });
}

function request(method, params) {
  return new Promise((resolve, reject) => {
    const id = rpcId++;
    pendingRequests.set(id, { resolve, reject });
    send({ jsonrpc: '2.0', id, method, params });
  });
}

async function log(record) {
  if (!logFile) return;
  await fs.appendFile(logFile, `${JSON.stringify({ at: Date.now(), pid: process.pid, ...record })}\n`, 'utf8');
}

function createSessionState(sessionId, params) {
  return {
    id: sessionId,
    cwd: params.cwd,
    mcpServers: Array.isArray(params.mcpServers) ? params.mcpServers : [],
    cancelled: false,
    cancelledAt: 0,
    cancelWaiters: new Set(),
    modes: {
      currentModeId: 'default',
      availableModes: [
        { id: 'default', name: 'Default' },
        { id: 'plan', name: 'Plan' },
      ],
    },
    models: {
      currentModelId: 'fake-model-a',
      availableModels: [
        { modelId: 'fake-model-a', name: 'Fake Model A' },
        { modelId: 'fake-model-b', name: 'Fake Model B' },
      ],
    },
    configOptions: [
      ...(modelConfigOption
        ? [
            {
              id: 'model',
              name: 'Model',
              type: 'select',
              category: 'model',
              currentValue: 'fake-model-a',
              options: [
                { value: 'fake-model-a', name: 'Fake Model A' },
                { value: 'fake-model-b', name: 'Fake Model B' },
              ],
            },
          ]
        : []),
      {
        id: 'thought_level',
        name: 'Thought Level',
        type: 'select',
        category: 'thought_level',
        currentValue: 'medium',
        options: [
          { value: 'low', name: 'Low' },
          { value: 'medium', name: 'Medium' },
          { value: 'high', name: 'High' },
        ],
      },
    ],
  };
}

function sessionView(state) {
  return {
    modes: structuredClone(state.modes),
    models: structuredClone(state.models),
    configOptions: structuredClone(state.configOptions),
  };
}

function update(sessionId, update) {
  notify('session/update', { sessionId, update });
}

function textChunk(sessionId, text) {
  update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
}

function findSwarmEntry(state) {
  return state.mcpServers.find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

async function callSwarmMcp(state, toolName, args) {
  const entry = findSwarmEntry(state);
  if (!entry) {
    await log({ type: 'swarm_call_missing', sessionId: state.id, tool: toolName });
    return { ok: false, text: 'NO_SWARM_MCP_ENTRY' };
  }

  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  for (const header of entry.headers ?? []) {
    headers[String(header.name).toLowerCase()] = header.value;
  }

  const post = async (body) => {
    const res = await fetch(entry.url, { method: 'POST', headers, body: JSON.stringify(body) });
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : null };
  };

  const init = await post({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'fake-swarm-agent', version: '0.1.0' },
    },
  });
  const list = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const call = await post({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: toolName, arguments: args },
  });

  const result = call.body?.result;
  const text = result?.content?.[0]?.text ?? '';
  await log({
    type: 'swarm_call',
    sessionId: state.id,
    tool: toolName,
    args,
    initStatus: init.status,
    toolNames: (list.body?.result?.tools ?? []).map((tool) => tool.name),
    isError: Boolean(result?.isError),
    text,
  });
  return { ok: !result?.isError, text };
}

async function handlePrompt(params) {
  const state = sessions.get(params.sessionId);
  if (!state) {
    sendError(params.__id, -32002, 'Session not found');
    return;
  }
  // A cancel can be read while this prompt frame is still being logged (the log append awaits),
  // so remember when the frame arrived and let any later cancel apply to this turn instead of
  // resetting the flag to false underneath it.
  const receivedAt = Date.now();
  const promptText = (params.prompt ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
  await log({ type: 'prompt', sessionId: state.id, cwd: state.cwd, text: promptText });

  // Directives are scoped to one member (`TAG@member:...`) because board bodies are
  // visible to every member; a turn only executes the directives addressed to itself.
  // Subsequent turns on the same session omit `<swarm_protocol>` for prompt-cache hygiene,
  // so remember the member identity established on the first turn of the session.
  // Only the host header names this session: board text (e.g. a host relay of another member's
  // echoed reply) is untrusted data and must never redefine who this agent is.
  const header = promptText.split(/<swarm_board_delta/i)[0] ?? '';
  const parsedMember = /<swarm_protocol[^>]*\sname="([a-z0-9_-]+)"/i.exec(header)?.[1] ?? null;
  if (parsedMember) state.memberName = parsedMember;
  const memberName = parsedMember ?? state.memberName ?? null;
  const mine = (tag, suffix = '') =>
    new RegExp(`\\b${tag}@([a-z0-9_-]+)${suffix}`, 'gi');
  const isMine = (value) => memberName !== null && value === memberName;

  state.cancelled = state.cancelledAt >= receivedAt;

  // Execute test directives only from the live board delta (not from `<swarm_charter>` or
  // `<rollover_handoff>` metadata summaries that quote the goal or brief).
  // Greedy: a relayed reply that echoes another member's prompt nests a closing tag in the delta.
  const directiveText =
    /<swarm_board_delta[^>]*>([\s\S]*)<\/swarm_board_delta>/i.exec(promptText)?.[1] ?? promptText;

  for (const match of directiveText.matchAll(mine('SLEEP_MS', ':(\\d+)'))) {
    if (!isMine(match[1])) continue;
    if (!state.cancelled) {
      await new Promise((resolve) => {
        const onCancel = () => {
          clearTimeout(timer);
          state.cancelWaiters.delete(onCancel);
          resolve();
        };
        const timer = setTimeout(() => {
          state.cancelWaiters.delete(onCancel);
          resolve();
        }, Number(match[2]));
        state.cancelWaiters.add(onCancel);
      });
    }
  }

  // HANG@member: never answers the prompt again, not even a cancel.
  if (directiveText.match(mine('HANG', '\\b'))) await new Promise(() => {});
  // WAIT_FILE@member:<path>: block until the test creates <path> (or the turn is cancelled), so a
  // test can order "this worker reports only after X" by an event instead of a guessed sleep.
  for (const match of directiveText.matchAll(mine('WAIT_FILE', ':(\\S+)'))) {
    if (!isMine(match[1])) continue;
    while (!state.cancelled) {
      const exists = await fs.access(match[2]).then(() => true, () => false);
      if (exists) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  for (const match of directiveText.matchAll(mine('SWARM_CALL', ':([a-z_]+):(\\{[^\\n]*\\})'))) {
    const [, owner, toolName, rawArgs] = match;
    if (!isMine(owner)) continue;
    let args = {};
    try {
      args = JSON.parse(rawArgs);
    } catch {
      await log({ type: 'swarm_call_parse_error', sessionId: state.id, raw: rawArgs });
    }
    const result = await callSwarmMcp(state, toolName, args);
    update(state.id, {
      sessionUpdate: 'tool_call',
      toolCallId: `call-${toolName}-${Date.now()}`,
      title: toolName,
      kind: 'other',
      status: result.ok ? 'completed' : 'failed',
    });
    textChunk(state.id, `swarm:${toolName}:${result.text}`);
  }

  let nativeSpawnSeq = 0;
  for (const match of directiveText.matchAll(mine('SPAWN_NATIVE_SUBAGENT'))) {
    if (!isMine(match[1])) continue;
    update(state.id, {
      sessionUpdate: 'tool_call',
      toolCallId: `call-spawn-agent-${Date.now()}-${++nativeSpawnSeq}`,
      title: 'spawn_agent',
      kind: 'other',
      status: 'completed',
    });
  }

  for (const match of directiveText.matchAll(mine('WAIT_AGENT', ':(\\d+)'))) {
    if (!isMine(match[1])) continue;
    const waitMs = Number(match[2]);
    const callId = `call-wait-agent-${Date.now()}`;
    update(state.id, {
      sessionUpdate: 'tool_call',
      toolCallId: callId,
      title: 'wait_agent',
      kind: 'other',
      status: 'in_progress',
    });
    if (!state.cancelled) {
      await new Promise((resolve) => {
        const onCancel = () => {
          clearTimeout(timer);
          state.cancelWaiters.delete(onCancel);
          resolve();
        };
        const timer = setTimeout(() => {
          state.cancelWaiters.delete(onCancel);
          resolve();
        }, waitMs);
        state.cancelWaiters.add(onCancel);
      });
    }
    update(state.id, {
      sessionUpdate: 'tool_call_update',
      toolCallId: callId,
      status: state.cancelled ? 'failed' : 'completed',
    });
  }

  for (const match of directiveText.matchAll(mine('NATIVE_TOOL'))) {
    if (!isMine(match[1])) continue;
    update(state.id, {
      sessionUpdate: 'tool_call',
      toolCallId: `call-native-${Date.now()}`,
      title: 'Read workspace file',
      kind: 'read',
      status: 'completed',
    });
  }

  // Stand-in for the final assistant paragraph: the host extracts exactly this text into the
  // member's progress summary (no model call involved).
  for (const match of directiveText.matchAll(mine('SUMMARY', ':([^\\s<]+)'))) {
    if (!isMine(match[1])) continue;
    textChunk(state.id, match[2]);
  }

  for (const match of directiveText.matchAll(mine('REQUEST_PERMISSION'))) {
    if (!isMine(match[1])) continue;
    const response = await request('session/request_permission', {
      sessionId: state.id,
      toolCall: {
        toolCallId: 'call-perm-1',
        title: 'Write file',
        kind: 'edit',
        status: 'pending',
      },
      options: [
        { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject_once', name: 'Reject once', kind: 'reject_once' },
      ],
    });
    const outcome =
      response?.outcome?.outcome === 'selected'
        ? response.outcome.optionId
        : response?.outcome?.outcome;
    await log({ type: 'permission', sessionId: state.id, outcome: String(outcome) });
    textChunk(state.id, `permission:${outcome}`);
  }

  if (echoPrompts) textChunk(state.id, `echo:${promptText}`);
  await log({ type: 'turn_done', sessionId: state.id, cancelled: state.cancelled });
  sendResult(params.__id, { stopReason: state.cancelled ? 'cancelled' : 'end_turn' });
  pendingPrompts.delete(state.id);
}

async function handleRequest(id, method, params) {
  if (method === 'initialize') {
    sendResult(id, {
      protocolVersion: 1,
      agentInfo: { name: 'fake-swarm-agent', version: '0.1.0' },
      agentCapabilities: {
        loadSession: !disableLoadSession,
        sessionCapabilities: { close: {}, ...(enableResume ? { resume: {} } : {}) },
        promptCapabilities: { image: false, embeddedContext: true },
      },
      ...(enableSteering ? { _meta: { steering: { supported: true } } } : {}),
    });
    return;
  }

  if (method === '_session/steering') {
    if (!enableSteering) {
      sendError(id, -32601, `Method not found: ${method}`);
      return;
    }
    const promptBlocks = Array.isArray(params?.prompt) ? params.prompt : [];
    const text = promptBlocks
      .filter((block) => block && block.type === 'text')
      .map((block) => block.text)
      .join('\n');
    const running = pendingPrompts.has(params?.sessionId);
    const outcome = running
      ? 'injected'
      : params?._meta?.steering?.idleBehavior === 'promptRequired'
        ? 'promptRequired'
        : 'startedNewTurn';
    await log({ type: 'steering', sessionId: params?.sessionId, text, outcome });
    sendResult(id, { outcome });
    return;
  }

  if (method === 'session/new') {
    const sessionId = `swarm-sess-${process.pid}-${++sessionCounter}`;
    const state = createSessionState(sessionId, params);
    sessions.set(sessionId, state);
    await log({
      type: 'session_new',
      sessionId,
      cwd: params.cwd,
      mcpServers: state.mcpServers,
      memberEnv: process.env.AGENT_MESH_MEMBER ?? null,
    });
    if (sessionNewDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, sessionNewDelayMs));
    }
    sendResult(id, { sessionId, ...sessionView(state), _meta: { cwd: params.cwd } });
    return;
  }

  if (method === 'session/load') {
    const state = sessions.get(params.sessionId) ?? createSessionState(params.sessionId, params);
    sessions.set(params.sessionId, state);
    await log({
      type: 'session_load',
      sessionId: params.sessionId,
      cwd: params.cwd,
      mcpServers: state.mcpServers,
    });
    textChunk(params.sessionId, `loaded:${params.sessionId}`);
    sendResult(id, { ...sessionView(state), _meta: { resumed: true, cwd: params.cwd } });
    return;
  }

  if (method === 'session/resume') {
    await log({ type: 'session_resume', sessionId: params.sessionId, cwd: params.cwd });
    if (failResume) {
      sendError(id, -32000, `session ${params.sessionId} not found`);
      return;
    }
    const state = sessions.get(params.sessionId) ?? createSessionState(params.sessionId, params);
    // A reattach reconnects the MCP servers it is given now (fresh swarm token).
    if (Array.isArray(params.mcpServers)) state.mcpServers = params.mcpServers;
    sessions.set(params.sessionId, state);
    sendResult(id, { ...sessionView(state), _meta: { reattached: true, cwd: params.cwd } });
    return;
  }

  if (method === 'session/prompt') {
    pendingPrompts.set(params.sessionId, id);
    void handlePrompt({ ...params, __id: id }).catch(async (error) => {
      await log({ type: 'prompt_error', sessionId: params.sessionId, error: String(error) });
      sendError(id, -32000, String(error));
    });
    return;
  }

  if (method === 'session/close') {
    await log({ type: 'session_close', sessionId: params?.sessionId });
    sessions.delete(params?.sessionId);
    if (sessionCloseDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, sessionCloseDelayMs));
    }
    sendResult(id, {});
    return;
  }

  if (method === 'session/set_mode') {
    const state = sessions.get(params.sessionId);
    if (state) state.modes.currentModeId = params.modeId;
    await log({ type: 'set_mode', sessionId: params.sessionId, modeId: params.modeId });
    update(params.sessionId, { sessionUpdate: 'current_mode_update', currentModeId: params.modeId });
    sendResult(id, {});
    return;
  }

  if (method === 'session/set_config_option') {
    const state = sessions.get(params.sessionId) ?? createSessionState(params.sessionId, { cwd: process.cwd() });
    sessions.set(params.sessionId, state);
    state.configOptions = state.configOptions.map((option) =>
      option.id === params.configId ? { ...option, currentValue: String(params.value) } : option,
    );
    await log({
      type: 'set_config_option',
      sessionId: params.sessionId,
      configId: params.configId,
      value: params.value,
    });
    sendResult(id, { configOptions: structuredClone(state.configOptions) });
    return;
  }

  if (method === 'session/set_model') {
    const state = sessions.get(params?.sessionId);
    if (state && typeof params?.modelId === 'string') {
      state.models.currentModelId = params.modelId;
    }
    await log({ type: 'set_model', sessionId: params?.sessionId, modelId: params?.modelId });
    sendResult(id, {});
    return;
  }

  if (method === 'authenticate') {
    sendResult(id, {});
    return;
  }

  sendError(id, -32601, `Method not found: ${method}`);
}

function handleNotification(method, params) {
  if (method === 'session/cancel') {
    const state = sessions.get(params?.sessionId);
    if (state) {
      state.cancelled = true;
      state.cancelledAt = Date.now();
      for (const wake of Array.from(state.cancelWaiters)) wake();
    }
    void log({ type: 'cancel', sessionId: params?.sessionId });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }

  // Responses to agent -> client requests.
  if (message.id !== undefined && message.method === undefined) {
    const pending = pendingRequests.get(message.id);
    if (!pending) return;
    pendingRequests.delete(message.id);
    if (message.error) pending.reject(new Error(message.error.message ?? 'request failed'));
    else pending.resolve(message.result);
    return;
  }

  if (message.method === undefined) return;

  if (message.id === undefined || message.id === null) {
    handleNotification(message.method, message.params ?? {});
    return;
  }

  void handleRequest(message.id, message.method, message.params ?? {}).catch((error) => {
    sendError(message.id, -32000, error instanceof Error ? error.message : String(error));
  });
});

process.on('SIGTERM', () => process.exit(0));
