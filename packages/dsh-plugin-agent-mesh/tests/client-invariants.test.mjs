import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');

function extractCssTemplate(source) {
  const marker = 'const CSS = `';
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'client.js must keep its styles in a `const CSS = \\`...\\`` template');
  const from = start + marker.length;
  const end = source.indexOf('`;', from);
  assert.notEqual(end, -1, 'unterminated CSS template in client.js');
  return source.slice(from, end);
}

function ruleBody(css, selector) {
  const index = css.indexOf(`${selector}{`);
  assert.notEqual(index, -1, `missing CSS rule for ${selector}`);
  const end = css.indexOf('}', index);
  return css.slice(index + selector.length + 1, end);
}

function loadClientModule() {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  const windowStub = { __ModuleLoader__: { load: (mod) => (loaded = mod) } };
  new Function('window', source)(windowStub);
  assert.ok(loaded?.factory, 'client.js must register a module factory');
  const fakeReact = {
    createElement: () => null,
    Fragment: 'Fragment',
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useRef: () => ({ current: null }),
  };
  return loaded.factory((name) => {
    assert.equal(name, 'react', `unexpected require(${name}) from client.js`);
    return fakeReact;
  });
}

function createFakeCtx() {
  const slotRegistrations = [];
  const injected = [];
  return {
    slotRegistrations,
    injected,
    locale: { bind: () => (key) => key, register: () => {} },
    effect: (fn) => {
      const cleanup = fn();
      return () => cleanup?.();
    },
    slots: {
      inject: (_name, fn) => {
        fn();
        return () => {};
      },
      register: (meta, component) => {
        slotRegistrations.push({ meta, component });
        return () => {};
      },
    },
    inject: (deps, cb) => {
      injected.push({ deps, cb });
      return () => {};
    },
    get: () => undefined,
  };
}

test('ui styles never declare a font shorthand with an `inherit` family', async () => {
  const clientSource = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const sources = [
    ['ui/client.js', extractCssTemplate(clientSource)],
    ['ui/styles.css', await fs.readFile(path.join(uiDir, 'styles.css'), 'utf8')],
  ];

  for (const [name, css] of sources) {
    for (const match of css.matchAll(/font\s*:\s*([^;{}]*)/g)) {
      const value = match[1].trim();
      if (value === 'inherit') continue;
      assert.ok(
        !/\binherit\b/.test(value),
        `${name}: \`font: ${value}\` is invalid CSS and the browser drops the whole declaration. ` +
          'Use font-size / line-height / font-weight longhands and font-family: inherit instead.',
      );
    }
  }
});

test('takeover composer geometry follows the DSH composer contract', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  assert.match(
    css,
    /\.am-composer,\.am-composer \*,\.am-status-row\{box-sizing:border-box\}/,
    'the composer subtree must be border-box, otherwise min-height plus padding overflows the DSH card height',
  );
  assert.match(ruleBody(css, '.am-composer'), /padding:8px 0 0/, 'card padding must match DSH (8px top)');
  assert.match(ruleBody(css, '.am-composer'), /gap:12px/, 'card gap must match DSH (12px)');
  assert.match(ruleBody(css, '.am-composer'), /border-radius:28px/, 'card radius must match DSH (28px)');
  assert.match(ruleBody(css, '.am-textarea'), /min-height:36px/, 'draft must start at one DSH line (36px)');
  assert.match(
    ruleBody(css, '.am-textarea'),
    /max-height:var\(--dsh-composer-text-max-height/,
    'the draft cap must come from the DSH token, not a hardcoded pixel value',
  );
  assert.match(ruleBody(css, '.am-bar'), /min-height:42px/, 'control row must match DSH (42px)');
  assert.match(ruleBody(css, '.am-bar'), /flex-wrap:nowrap/, 'the control row must stay one line');
  assert.doesNotMatch(
    source,
    /Math\.min\(\s*el\.scrollHeight/,
    'the auto-grow cap belongs to the CSS max-height token, not a JavaScript constant',
  );
});

test('right-pane tab type registers when sidebarRightTabs appears after apply', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx();
  moduleExports.apply(ctx);

  const late = ctx.injected.find((entry) => entry.deps.includes('sidebarRightTabs'));
  assert.ok(
    late,
    'the right-pane tab type must be registered through ctx.inject; an apply-time ctx.get finds nothing and the tab silently never exists',
  );

  const registered = [];
  late.cb({
    get: (name) =>
      name === 'sidebarRightTabs'
        ? {
            register: (definition) => {
              registered.push(definition);
              return () => {};
            },
          }
        : undefined,
    effect: (fn) => {
      fn();
      return () => {};
    },
  });

  assert.equal(
    registered.length,
    1,
    'the tab type must be registered from the injected scope (scope.get); reading the service from the root ctx at apply time finds nothing and the tab never exists',
  );
  assert.equal(registered[0].id, 'agent-mesh-chat');
  assert.equal(registered[0].kind, 'agent-mesh-chat');

  const paneSlots = ctx.slotRegistrations.filter(
    (entry) =>
      entry.meta.name === 'sidebar.right.pane.tab' ||
      entry.meta.name === 'sidebar.right.pane.tab.title',
  );
  assert.equal(paneSlots.length, 2, 'both right-pane slots must be registered');
  for (const entry of paneSlots) {
    assert.equal(entry.meta.key, 'agent-mesh-chat', 'slot key must match the tab type id');
  }
});
