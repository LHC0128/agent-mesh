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
    board: document.getElementById('json-board'),
  },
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

const cache = { boardFile: '' };

async function pickBoardFile() {
  if (cache.boardFile) return cache.boardFile;
  const data = await apiJson('/agent-mesh/api/state?lite=1');
  cache.boardFile = (data.sessions || []).find((view) => view.boardFile)?.boardFile || '';
  return cache.boardFile;
}

const CHECKS = [
  {
    id: 'state',
    label: 'GET /agent-mesh/api/state?lite=1',
    run: async () => {
      const data = await apiJson('/agent-mesh/api/state?lite=1');
      cache.boardFile = (data.sessions || []).find((view) => view.boardFile)?.boardFile || '';
      return data;
    },
  },
  {
    id: 'swarms',
    label: 'GET /agent-mesh/api/swarms',
    run: () => apiJson('/agent-mesh/api/swarms'),
  },
  {
    id: 'board',
    label: 'GET /agent-mesh/api/board',
    run: async () => {
      const file = await pickBoardFile();
      if (!file) return { skipped: '没有会话挂载协作看板' };
      return apiJson(`/agent-mesh/api/board?file=${encodeURIComponent(file)}`);
    },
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
