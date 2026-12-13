import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { Readable, Writable } from 'node:stream';
import { AgentSideConnection, PROTOCOL_VERSION, ndJsonStream } from '@agentclientprotocol/sdk';

const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin),
);

const disableLoadSession = process.env.FAKE_ACP_DISABLE_LOAD_SESSION === '1';
const failInitialize = process.env.FAKE_ACP_FAIL_INITIALIZE === '1';
const hangInitialize = process.env.FAKE_ACP_HANG_INITIALIZE === '1';
const failCloseSession = process.env.FAKE_ACP_FAIL_CLOSE_SESSION === '1';
const methodLog = process.env.FAKE_ACP_METHOD_LOG;
const childPidFile = process.env.FAKE_ACP_CHILD_PID_FILE;
const pidFile = process.env.FAKE_ACP_PID_FILE;

function logMethod(name) {
  if (!methodLog) return;
  try {
    fs.appendFileSync(methodLog, `${name}\n`);
  } catch {
    // Logging must never break the fake agent.
  }
}

if (pidFile) {
  fs.writeFileSync(pidFile, String(process.pid), 'utf8');
}

if (childPidFile) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
  });
  fs.writeFileSync(childPidFile, String(child.pid), 'utf8');
}

let sessionCounter = 0;
const sessions = new Map();
const pendingTurns = new Map();

function createDefaultSessionState(cwd) {
  return {
    cwd,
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

new AgentSideConnection(
  (conn) => ({
    async initialize() {
      logMethod('initialize');
      if (failInitialize) {
        throw new Error('fake initialize failure');
      }
      if (hangInitialize) {
        await new Promise(() => {});
      }
      return {
        protocolVersion: PROTOCOL_VERSION,
        agentInfo: { name: 'fake-acp-agent', title: 'Fake ACP Agent', version: '0.1.0' },
        agentCapabilities: {
          loadSession: !disableLoadSession,
          sessionCapabilities: { close: {}, list: {} },
          promptCapabilities: { image: false, embeddedContext: true },
        },
      };
    },
    async newSession(params) {
      logMethod('session/new');
      const sessionId = `fake-sess-${++sessionCounter}`;
      const state = createDefaultSessionState(params.cwd);
      sessions.set(sessionId, state);

      setTimeout(() => {
        void conn.sessionUpdate({
          sessionId,
          update: {
            sessionUpdate: 'available_commands_update',
            availableCommands: [
              { name: 'help', description: 'Show fake help' },
              { name: 'review', description: 'Run fake review' },
            ],
          },
        });
      }, 20);

      return {
        sessionId,
        modes: structuredClone(state.modes),
        models: structuredClone(state.models),
        configOptions: structuredClone(state.configOptions),
        _meta: { cwd: params.cwd },
      };
    },
    async loadSession(params) {
      logMethod('session/load');
      let state = sessions.get(params.sessionId);
      if (!state) {
        state = createDefaultSessionState(params.cwd);
        sessions.set(params.sessionId, state);
      }
      await conn.sessionUpdate({
        sessionId: params.sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: `loaded:${params.sessionId}` },
        },
      });
      return {
        modes: structuredClone(state.modes),
        models: structuredClone(state.models),
        configOptions: structuredClone(state.configOptions),
        _meta: { resumed: true, cwd: params.cwd },
      };
    },
    async setSessionMode(params) {
      logMethod('session/set_mode');
      const state = sessions.get(params.sessionId);
      if (state) {
        state.modes.currentModeId = params.modeId;
      }
      await conn.sessionUpdate({
        sessionId: params.sessionId,
        update: {
          sessionUpdate: 'current_mode_update',
          currentModeId: params.modeId,
        },
      });
      return {};
    },
    async setSessionConfigOption(params) {
      logMethod('session/set_config_option');
      const state = sessions.get(params.sessionId) ?? createDefaultSessionState(process.cwd());
      sessions.set(params.sessionId, state);
      state.configOptions = state.configOptions.map((opt) =>
        opt.id === params.configId ? { ...opt, currentValue: String(params.value) } : opt,
      );
      return {
        configOptions: structuredClone(state.configOptions),
      };
    },
    async extMethod(method, params) {
      logMethod(method);
      if (method === 'session/set_model') {
        const state = sessions.get(params?.sessionId);
        if (state && typeof params?.modelId === 'string') {
          state.models.currentModelId = params.modelId;
        }
        return {};
      }
      throw new Error(`Unsupported ext method: ${method}`);
    },
    async authenticate() {
      return {};
    },
    async prompt(params) {
      logMethod('session/prompt');
      const textBlock = params.prompt.find((b) => b.type === 'text');
      const promptText = textBlock && 'text' in textBlock ? textBlock.text : '';
      const state = sessions.get(params.sessionId);
      const modePrefix = state ? `[mode:${state.modes.currentModeId}]` : '';

      if (promptText.includes('REPORT_BLOCKS')) {
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: `blocks:${params.prompt.map((b) => b.type).join(',')}` },
          },
        });
        return { stopReason: 'end_turn' };
      }

      if (promptText.includes('SLOW_CANCEL')) {
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: 'working...' },
          },
        });
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            pendingTurns.delete(params.sessionId);
            resolve({ stopReason: 'end_turn' });
          }, 5000);
          pendingTurns.set(params.sessionId, {
            cancel() {
              clearTimeout(timer);
              pendingTurns.delete(params.sessionId);
              resolve({ stopReason: 'cancelled' });
            },
          });
        });
      }

      // A turn that outlives a heartbeat interval, so the panel's streamed `/ask` response can
      // be observed while it is still running (5s is too short for a 15s heartbeat).
      if (promptText.includes('SLOW_HOLD')) {
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: 'holding...' },
          },
        });
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            pendingTurns.delete(params.sessionId);
            resolve({ stopReason: 'end_turn' });
          }, 20_000);
          pendingTurns.set(params.sessionId, {
            cancel() {
              clearTimeout(timer);
              pendingTurns.delete(params.sessionId);
              resolve({ stopReason: 'cancelled' });
            },
          });
        });
      }

      if (promptText.includes('NEED_PERMISSION_WRITE')) {
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: 'planning write' },
          },
        });
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'call-write-1',
            title: 'Write test.txt',
            kind: 'edit',
            status: 'pending',
          },
        });
        const perm = await conn.requestPermission({
          sessionId: params.sessionId,
          toolCall: {
            toolCallId: 'call-write-1',
            title: 'Write test.txt',
            kind: 'edit',
            status: 'pending',
          },
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'Reject once', kind: 'reject_once' },
          ],
        });
        const chosen =
          perm.outcome.outcome === 'selected' ? perm.outcome.optionId : perm.outcome.outcome;
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'call-write-1',
            status: chosen === 'allow_once' ? 'completed' : 'failed',
          },
        });
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: `permission:${chosen}` },
          },
        });
      } else {
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: `thought:${promptText}` },
          },
        });
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'call-echo-1',
            title: 'Echo tool',
            kind: 'read',
            status: 'in_progress',
          },
        });
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'call-echo-1',
            status: 'completed',
          },
        });
        await conn.sessionUpdate({
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: {
              type: 'text',
              text:
                promptText.includes('SHOW_MODE') && modePrefix
                  ? `${modePrefix}echo:${promptText}`
                  : `echo:${promptText}`,
            },
          },
        });
      }

      return { stopReason: 'end_turn' };
    },
    async cancel(params) {
      logMethod('session/cancel');
      const pending = pendingTurns.get(params.sessionId);
      if (pending) {
        pending.cancel();
      }
    },
    async closeSession(params) {
      logMethod('session/close');
      if (failCloseSession) {
        throw new Error('fake close failure');
      }
      const pending = pendingTurns.get(params.sessionId);
      if (pending) {
        pending.cancel();
      }
      return {};
    },
  }),
  stream,
);
