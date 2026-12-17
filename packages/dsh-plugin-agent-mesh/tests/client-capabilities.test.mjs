import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Retain hook values across menu clicks and incoming ACP option updates.
function client() {
  let loaded;
  const source = readFileSync(new URL('../ui/client.js', import.meta.url), 'utf8');
  new Function('window', source)({ __ModuleLoader__: { load: (mod) => (loaded = mod) } });
  const hooks = [];
  let i = 0;
  const nodes = [];
  const react = {
    Fragment: 'fragment',
    createElement(type, props, ...children) {
      const node = { type, props: props || {}, children };
      nodes.push(node);
      return node;
    },
    useRef: (current) => ({ current }),
    useEffect() {},
    useState(value) {
      const index = i++;
      if (!(index in hooks)) hooks[index] = value;
      return [hooks[index], (next) => { hooks[index] = typeof next === 'function' ? next(hooks[index]) : next; }];
    },
  };
  const api = loaded.factory((name) => name === 'react' ? react : null).__testables;
  function render(props) {
    nodes.length = i = 0;
    api.ModelConfigSwitch(props);
    return (name) => nodes.filter((node) => node.props.className === name);
  }
  return { ...api, render };
}

test('only explicit native capabilities enable steering and fork; a live session overrides cached features', () => {
  const { sessionSupportsNativeSteering: steer, sessionSupportsNativeFork: fork } = client();
  const adapter = { capabilities: { features: { steering: true, fork: true } } };
  const invalid = { capabilities: { features: { steering: 'false', fork: 'false' } } };
  for (const supports of [steer, fork]) {
    assert.equal(supports(null, adapter), true);
    assert.equal(supports(null, invalid), false);
    assert.equal(supports({ session: {} }, adapter), false);
  }
  const steering = (supported) => ({ session: { initMeta: { steering: { supported } } } });
  assert.equal(steer(steering(false), adapter), false);
  assert.equal(steer(steering(true)), true);
  const forkView = (value) => ({ session: { agentCapabilities: { sessionCapabilities: { fork: value } } } });
  assert.equal(fork(forkView({})), true);
  assert.equal(fork(forkView('false'), adapter), false);
});

test('the unified menu follows available ACP options, never invents a selection or writes on render', () => {
  const { render } = client();
  const writes = [];
  const props = {
    caps: {
      models: { currentId: 'retired', options: [{ id: 'a', label: 'A', group: 'G' }] },
      efforts: { configId: 'reasoning_effort', currentId: 'high', options: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High' }] },
      modes: { currentId: 'plan', options: [{ id: 'plan' }, { id: 'edit' }] },
    },
    onModelChange: (id) => writes.push(['model', id]),
    onEffortChange: (id) => writes.push(['effort', id]),
  };
  render(props)('am-tool-btn')[0].props.onClick();
  const root = render(props);
  assert.deepEqual(root('am-cfg-row').length, 2, 'only model and reasoning rows; modes stay out of the composer menu');
  root('am-cfg-row')[0].props.onClick();
  const model = render(props);
  assert.equal(model('am-cfg-group')[0].children[0], 'G');
  assert.equal(model('am-cfg-opt')[0].props['data-active'], 'false');
  model('am-cfg-opt')[0].props.onClick();
  assert.deepEqual(writes, [['model', 'a']]);
  assert.equal(render(props)('am-cfg-card').length, 0);

  const effortProps = { ...props, caps: { ...props.caps, models: null } };
  render(effortProps)('am-tool-btn')[0].props.onClick();
  const effortRoot = render(effortProps);
  assert.equal(effortRoot('am-cfg-row').length, 1, 'a missing model list leaves the reasoning row');
  effortRoot('am-cfg-row')[0].props.onClick();
  const efforts = render(effortProps)('am-cfg-opt');
  assert.deepEqual(efforts.map((m) => m.props['data-active']), ['false', 'true']);
  efforts[0].props.onClick();
  assert.deepEqual(writes, [['model', 'a'], ['effort', 'low']]);

  const modesOnly = render({ ...props, caps: { ...props.caps, models: null, efforts: null } });
  assert.equal(modesOnly('am-tool-btn').length, 0, 'modes alone never render a menu');
});
