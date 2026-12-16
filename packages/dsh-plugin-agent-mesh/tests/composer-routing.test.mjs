import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/** Exercise the bundled editor's actual event handlers without a browser or an ACP process. */
function composer(options = {}) {
  let module;
  const source = readFileSync(new URL('../ui/client.js', import.meta.url), 'utf8');
  new Function('window', source)({ __ModuleLoader__: { load(value) { module = value; } } });
  const nodes = [];
  const react = {
    Fragment: 'fragment',
    createElement(type, props = {}) { nodes.push(props); return { type, props }; },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}]; },
    useEffect() {},
    useRef(current) { return { current }; },
  };
  const { MeshComposer, store } = module.factory((name) => name === 'react' ? react : null).__testables;
  const calls = [];
  store.transcriptReady = () => true;
  MeshComposer({
    sessionId: 'chat', adapterId: 'codex', cwd: 'D:/project', queue: [],
    onSend: (text) => calls.push(['send', text]),
    onQueue: (item) => calls.push(['queue', item.text]),
    onInterject: (text) => calls.push(['interject', text]),
    onSwarmSend: (text) => calls.push(['swarm', text]),
    onCancel: () => calls.push(['stop']),
    ...options,
  });
  const editor = nodes.find((node) => node?.contentEditable);
  const field = { textContent: '', firstChild: null, childNodes: [] };
  editor.ref.current = field;
  function input(text) {
    field.textContent = text;
    field.firstChild = { nodeType: 3, nodeValue: text };
  }
  function enter(modifiers = {}) {
    let prevented = false;
    editor.onKeyDown({ key: 'Enter', preventDefault() { prevented = true; }, ...modifiers });
    return prevented;
  }
  return { store, editor, field, calls, input, enter };
}

test('composer respects IME and newlines, queues by default and steers only on the intended shortcuts', () => {
  const c = composer({ busy: true });
  c.input('first');
  c.editor.onCompositionStart();
  assert.equal(c.enter(), false);
  c.editor.onCompositionEnd();
  assert.equal(c.enter({ nativeEvent: { isComposing: true } }), false);
  assert.equal(c.enter({ shiftKey: true }), false);
  assert.equal(c.enter(), true);
  c.input('/stop');
  c.enter({ ctrlKey: true });
  c.input('third');
  c.enter({ metaKey: true });
  assert.deepEqual(c.calls, [['queue', 'first'], ['interject', '/stop'], ['interject', 'third']]);
  const native = composer({ busy: true, supportsNativeSteering: true });
  native.input('steer');
  native.enter();
  assert.deepEqual(native.calls, [['interject', 'steer']]);
});

test('composer distinguishes plugin commands, CLI-owned commands, swarm dispatch and normal send', () => {
  const c = composer({ canStop: true });
  for (const text of ['/stop', '/swarm review', 'hello']) {
    c.input(text);
    c.enter();
  }
  assert.deepEqual(c.calls, [['stop'], ['swarm', 'review'], ['send', 'hello']]);
  const cli = composer({ canStop: true, commands: [{ name: '/stop', source: 'session' }] });
  cli.input('/stop');
  cli.enter();
  assert.deepEqual(cli.calls, [['send', '/stop']]);
});

test('composer leaves the draft alone on failed history restore or edits made during restore', async () => {
  const c = composer();
  c.store.transcriptReady = () => false;
  c.store.restoreBeforeSend = async () => false;
  c.input('first');
  c.enter();
  await Promise.resolve();
  assert.equal(c.field.textContent, 'first');
  c.store.restoreBeforeSend = async () => true;
  c.enter();
  c.input('newer');
  await Promise.resolve();
  assert.deepEqual(c.calls, []);
  assert.equal(c.field.textContent, 'newer');
  c.enter();
  await Promise.resolve();
  assert.deepEqual(c.calls, [['send', 'newer']]);
});
