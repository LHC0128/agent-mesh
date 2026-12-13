/**
 * Diagnostics only: endpoint self-check, SSE connection state and raw JSON.
 * Every interactive surface (adapters, sessions, diff/merge, approvals, skills, swarm) lives in
 * the DSH client panel (ui/client.js); this page exists to look at what the backend really sends.
 */
const els = {
  globalError: document.getElementById('global-error'),
  sseStatus: document.getElementById('sse-status'),
  sseEvents: document.getElementById('sse-events'),
  checkAllBtn: document.getElementById('check-all-btn'),
  checkResults: document.getElementById('check-results'),
  checkSummary: document.getElementById('check-summary'),
  json: {
    state: document.getElementById('json-state'),
    swarms: document.getElementById('json-swarms'),
  },
  buildBanner: document.getElementById('build-banner'),
};

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function setPill(el, tone, label) {
  const dot = document.createElement('span');
  dot.className = `dot ${tone}`;
  el.className = `pill ${tone}`;
  el.replaceChildren(dot, document.createTextNode(label));
}

function showError(text) {
  els.globalError.hidden = !text;
  els.globalError.textContent = text;
}

els.globalError.addEventListener('click', () => showError(''));

function formatStamp(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '未知';
  return new Date(ms).toLocaleString('zh-CN', { hour12: false });
}

/**
 * The host imports dist once and never replaces running code, so this banner is the only surface
 * that can say "the process is still on the old build" without restarting anything.
 */
function renderBuild(build) {
  if (!build || typeof build !== 'object') {
    els.buildBanner.hidden = true;
    return;
  }
  els.buildBanner.hidden = false;
  els.buildBanner.className = 'status-banner build-banner';
  if (build.status === 'stale') {
    els.buildBanner.classList.add('err');
    els.buildBanner.textContent =
      '运行中代码已过期：磁盘于 ' + formatStamp(build.diskNewestMtimeMs) + ' 构建，进程加载的是 ' +
      formatStamp(build.loadedNewestMtimeMs) + ' 的版本 —— 重启 DeepSeek Harness，' +
      '或在插件页把 Agent Mesh 那一行关掉再打开。';
    return;
  }
  if (build.status === 'current') {
    els.buildBanner.classList.add('ok');
    els.buildBanner.textContent =
      '运行中代码 = 磁盘代码（构建于 ' + formatStamp(build.diskNewestMtimeMs) + '）。';
    return;
  }
  els.buildBanner.classList.add('warn');
  els.buildBanner.textContent =
    '无法判断构建新旧：dist 不可读（进程加载于 ' + (build.loadedAt || '未知') + '）。';
}

const CHECKS = [
  {
    id: 'state',
    label: 'GET /agent-mesh/api/state?lite=1',
    run: () => apiJson('/agent-mesh/api/state?lite=1'),
  },
  {
    id: 'swarms',
    label: 'GET /agent-mesh/api/swarms',
    run: () => apiJson('/agent-mesh/api/swarms'),
  },
];

const results = new Map();

function renderResults() {
  els.checkResults.replaceChildren(
    ...CHECKS.map((check) => {
      const row = document.createElement('div');
      row.className = 'row-between';
      const label = document.createElement('span');
      label.className = 'meta-text';
      label.textContent = check.label;
      const pill = document.createElement('span');
      const result = results.get(check.id);
      setPill(pill, result?.tone || 'muted', result?.text || '未检查');
      row.append(label, pill);
      return row;
    }),
  );
  const failed = CHECKS.filter((check) => results.get(check.id)?.tone === 'err').length;
  const checked = CHECKS.filter((check) => results.has(check.id)).length;
  els.checkSummary.textContent =
    checked === 0 ? '' : failed > 0 ? `${failed} 项失败` : `全部通过（${checked} 项）`;
}

async function runCheck(check) {
  const startedAt = performance.now();
  try {
    const data = await check.run();
    const ms = Math.round(performance.now() - startedAt);
    if (data && data.skipped) {
      results.set(check.id, { tone: 'muted', text: `跳过 · ${data.skipped}` });
      els.json[check.id].textContent = '';
    } else {
      results.set(check.id, { tone: 'ok', text: `200 · ${ms}ms` });
      els.json[check.id].textContent = JSON.stringify(data, null, 2);
      if (check.id === 'state') renderBuild(data.build);
    }
  } catch (error) {
    results.set(check.id, {
      tone: 'err',
      text: error instanceof Error ? error.message : String(error),
    });
    showError(`${check.label} 失败`);
  }
  renderResults();
}

async function runAll() {
  showError('');
  // Sequential on purpose: the board check needs the board file the state check reports.
  for (const check of CHECKS) {
    await runCheck(check);
  }
}

function connectSse() {
  const es = new EventSource('/agent-mesh/api/events');
  let count = 0;
  es.onopen = () => setPill(els.sseStatus, 'ok', 'SSE 已连接');
  es.onerror = () => setPill(els.sseStatus, 'warn', 'SSE 重连中');
  es.onmessage = (msg) => {
    count += 1;
    let type = '无法解析';
    try {
      type = JSON.parse(msg.data).type || '(无 type)';
    } catch {
      // keep the placeholder: the raw frame is what the operator wants to see next
    }
    els.sseEvents.textContent = `事件 ${count} · 最近 ${type}`;
  };
}

els.checkAllBtn.addEventListener('click', () => void runAll());
for (const button of document.querySelectorAll('[data-check]')) {
  button.addEventListener('click', () => {
    const check = CHECKS.find((item) => item.id === button.dataset.check);
    if (check) void runCheck(check);
  });
}

renderResults();
void runAll();
connectSse();
