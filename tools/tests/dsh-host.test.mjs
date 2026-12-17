/**
 * dsh web 与桌面版是同一个 "DeepSeek Harness.exe"：运行态必须按命令行挑出目标自己的进程，
 * 否则桌面版或隔离验证实例（--profile agent-mesh）的启动时刻会被当成用户 dsh web 的。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyHostCommand, pickHostProcess, splitCommandLine } from '../lib/dsh-host.mjs';

const EXE = '"C:\\Users\\u\\AppData\\Local\\Programs\\DeepSeek Harness\\DeepSeek Harness.exe"';
const CLI = '"C:\\Users\\u\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\cli.js"';
const RUNNER = '"C:\\Users\\u\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-subprocess-local\\lib\\runner.js"';

const userWeb = `${EXE}  --expose-internals ${CLI} web --host 127.0.0.1 --port 3080 --public-url https://example.test/ --no-open`;
const scratch = `${EXE} --expose-internals ${CLI} --profile agent-mesh --patch "D:\\Code\\Agent 互联\\.tmp\\overlay.yml" --no-open --port 0 --host 127.0.0.1`;
const desktopMain = `${EXE}`;
const desktopRenderer = `${EXE} --type=renderer --user-data-dir="C:\\x"`;
const webChild = `${EXE} ${RUNNER} -`;

const procs = [
  { pid: 1, startMs: Date.parse('2026-12-16T08:00:00Z'), commandLine: desktopMain },
  { pid: 2, startMs: Date.parse('2026-12-16T08:00:01Z'), commandLine: desktopRenderer },
  { pid: 3, startMs: Date.parse('2026-12-16T09:00:00Z'), commandLine: scratch },
  { pid: 44080, startMs: Date.parse('2026-12-16T10:51:31Z'), commandLine: userWeb },
  { pid: 36628, startMs: Date.parse('2026-12-16T10:51:38Z'), commandLine: webChild },
];

test('splitCommandLine keeps quoted paths with spaces and CJK intact', () => {
  assert.deepEqual(splitCommandLine('"a b\\c.exe"  x "D:\\Code\\Agent 互联"'), ['a b\\c.exe', 'x', 'D:\\Code\\Agent 互联']);
});

test('classifyHostCommand separates dsh web, desktop, scratch profile and child processes', () => {
  assert.equal(classifyHostCommand(userWeb).kind, 'web');
  assert.equal(classifyHostCommand(userWeb).profile, 'web');
  assert.equal(classifyHostCommand(scratch).profile, 'agent-mesh');
  assert.equal(classifyHostCommand(desktopMain).kind, 'desktop');
  assert.equal(classifyHostCommand(desktopRenderer), null);
  assert.equal(classifyHostCommand(webChild), null);
  assert.equal(classifyHostCommand(`${EXE} ${CLI} plugin --profile web add x`), null);
});

test('web target picks the user dsh web, never the earlier desktop or scratch instance', () => {
  const host = pickHostProcess('web', procs);
  assert.equal(host.pid, 44080);
  assert.equal(host.count, 1);
  assert.equal(host.restartCommand, 'dsh web --host 127.0.0.1 --port 3080 --public-url https://example.test/ --no-open');
});

test('desktop target picks the GUI main process only', () => {
  const host = pickHostProcess('desktop', procs);
  assert.equal(host.pid, 1);
  assert.equal(host.restartCommand, null);
});

test('no matching process yields null instead of a guessed start time', () => {
  assert.equal(pickHostProcess('web', procs.filter((p) => p.pid !== 44080)), null);
  assert.throws(() => pickHostProcess('mobile', procs), /未知宿主目标/);
});
