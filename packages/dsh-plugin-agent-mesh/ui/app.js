const state = {
  adapters: [],
  settings: null,
  sessions: [],
  pendingApprovals: [],
  selectedSessionId: null,
  eventsBySession: new Map(),
};

const viewMode = new URLSearchParams(location.search).get('mode') || 'board';

const els = {
  sseStatus: document.getElementById('sse-status'),
  refreshBtn: document.getElementById('refresh-btn'),
  consoleTabBtn: document.getElementById('console-tab-btn'),
  boardSessionsCard: document.getElementById('board-sessions-card'),
  boardSessionsSummary: document.getElementById('board-sessions-summary'),
  jumpConsoleBtn: document.getElementById('jump-console-btn'),
  tabs: Array.from(document.querySelectorAll('.tab')),
  tabPanels: {
    config: document.getElementById('tab-config'),
    console: document.getElementById('tab-console'),
    skills: document.getElementById('tab-skills'),
  },
  adaptersGrid: document.getElementById('adapters-grid'),
  probeOutput: document.getElementById('probe-output'),
  approvalsSection: document.getElementById('approvals-section'),
  approvalsList: document.getElementById('approvals-list'),
  configForm: document.getElementById('config-form'),
  cfgPolicy: document.getElementById('cfg-policy'),
  cfgWorkspace: document.getElementById('cfg-workspace'),
  cfgCwd: document.getElementById('cfg-cwd'),
  cfgCollab: document.getElementById('cfg-collab'),
  configSaveStatus: document.getElementById('config-save-status'),
  quickAskForm: document.getElementById('quick-ask-form'),
  askAdapter: document.getElementById('ask-adapter'),
  askCwd: document.getElementById('ask-cwd'),
  askPrompt: document.getElementById('ask-prompt'),
  askSubmitBtn: document.getElementById('ask-submit-btn'),
  askStatus: document.getElementById('ask-status'),
  spawnForm: document.getElementById('spawn-form'),
  spawnAdapter: document.getElementById('spawn-adapter'),
  spawnCwd: document.getElementById('spawn-cwd'),
  spawnWorkspace: document.getElementById('spawn-workspace'),
  spawnPolicy: document.getElementById('spawn-policy'),
  spawnLabel: document.getElementById('spawn-label'),
  spawnBoard: document.getElementById('spawn-board'),
  spawnCollab: document.getElementById('spawn-collab'),
  sessionsList: document.getElementById('sessions-list'),
  selectedSessionBadge: document.getElementById('selected-session-badge'),
  streamLog: document.getElementById('stream-log'),
  sendForm: document.getElementById('send-form'),
  sendPrompt: document.getElementById('send-prompt'),
  sendBtn: document.getElementById('send-btn'),
  cancelBtn: document.getElementById('cancel-btn'),
  boardPanel: document.getElementById('board-panel'),
  refreshBoardBtn: document.getElementById('refresh-board-btn'),
  boardOutput: document.getElementById('board-output'),
  loadDiffBtn: document.getElementById('load-diff-btn'),
  mergeStrategy: document.getElementById('merge-strategy'),
  mergeMessage: document.getElementById('merge-message'),
  dryMergeBtn: document.getElementById('dry-merge-btn'),
  realMergeBtn: document.getElementById('real-merge-btn'),
  mergeStatus: document.getElementById('merge-status'),
  diffOutput: document.getElementById('diff-output'),
  skillsScope: document.getElementById('skills-scope'),
  skillsProjectDir: document.getElementById('skills-project-dir'),
  skillsPrune: document.getElementById('skills-prune'),
  skillsRefreshBtn: document.getElementById('skills-refresh-btn'),
  skillsDryBtn: document.getElementById('skills-dry-btn'),
  skillsSyncBtn: document.getElementById('skills-sync-btn'),
  skillsSummary: document.getElementById('skills-summary'),
};

function switchTab(tabName) {
  for (const btn of els.tabs) {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const [name, panel] of Object.entries(els.tabPanels)) {
    panel.hidden = name !== tabName;
  }
}

for (const btn of els.tabs) {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
}

if (viewMode === 'settings') {
  if (els.consoleTabBtn) els.consoleTabBtn.hidden = true;
  if (els.boardSessionsCard) els.boardSessionsCard.hidden = true;
} else if (els.jumpConsoleBtn) {
  els.jumpConsoleBtn.addEventListener('click', () => switchTab('console'));
}

window.addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.data?.source !== 'dsh-agent-mesh') return;
  if (event.data.type === 'theme') {
    document.body.classList.toggle('dark', Boolean(event.data.dark));
  }
});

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

function appendSessionLog(sessionId, kind, text) {
  const list = state.eventsBySession.get(sessionId) || [];
  list.push({ kind, text, at: new Date().toLocaleTimeString() });
  if (list.length > 300) list.splice(0, list.length - 300);
  state.eventsBySession.set(sessionId, list);
  if (state.selectedSessionId === sessionId) {
    renderStreamLog();
  }
}

function renderSettings() {
  const s = state.settings;
  if (!s) return;
  els.cfgPolicy.value = s.defaultPermissionPolicy || 'ask_user';
  els.cfgWorkspace.value = s.defaultWorkspaceMode || 'worktree';
  els.cfgCwd.value = s.defaultCwd || '';
  els.cfgCollab.checked = Boolean(s.defaultEnableCollabBoard);

  if (!els.askCwd.value && s.defaultCwd) els.askCwd.value = s.defaultCwd;
  if (!els.spawnCwd.value && s.defaultCwd) els.spawnCwd.value = s.defaultCwd;
  els.spawnPolicy.value = s.defaultPermissionPolicy || 'ask_user';
  els.spawnWorkspace.value = s.defaultWorkspaceMode || 'worktree';
}

function populateAdapterSelect(selectEl) {
  const prevChoice = selectEl.value;
  selectEl.innerHTML = '';
  for (const adapter of state.adapters) {
    if (!adapter.found || !adapter.enabled) continue;
    const opt = document.createElement('option');
    opt.value = adapter.id;
    opt.textContent = `${adapter.id} (${adapter.title})`;
    selectEl.append(opt);
  }
  if (prevChoice && Array.from(selectEl.options).some((o) => o.value === prevChoice)) {
    selectEl.value = prevChoice;
  } else if (Array.from(selectEl.options).some((o) => o.value === 'qoder')) {
    selectEl.value = 'qoder';
  }
}

function renderAdapters() {
  els.adaptersGrid.innerHTML = '';
  populateAdapterSelect(els.spawnAdapter);
  populateAdapterSelect(els.askAdapter);

  for (const adapter of state.adapters) {
    const card = document.createElement('div');
    card.className = 'adapter-card';

    const top = document.createElement('div');
    top.className = 'row-between';
    const title = document.createElement('strong');
    title.textContent = adapter.title;
    const pill = document.createElement('span');
    pill.className = `pill ${!adapter.enabled ? 'warn' : adapter.found ? 'ok' : 'muted'}`;
    pill.textContent = !adapter.enabled ? '已禁用' : adapter.found ? 'ACP v1 就绪' : '未发现';
    top.append(title, pill);

    const proto = document.createElement('div');
    proto.className = 'meta-text';
    proto.textContent = `协议: ${adapter.protocol || 'ACP v1 (JSON-RPC over stdio)'} · ID: ${adapter.id}`;

    const cmd = document.createElement('div');
    cmd.className = 'meta-text';
    cmd.textContent = `命令: ${adapter.command} ${(adapter.args || []).join(' ')}`.trim();

    const overrideRow = document.createElement('div');
    overrideRow.className = 'inline-form';
    const enableLabel = document.createElement('label');
    enableLabel.className = 'checkbox-row';
    const enableBox = document.createElement('input');
    enableBox.type = 'checkbox';
    enableBox.checked = adapter.enabled !== false;
    enableLabel.append(enableBox, document.createTextNode('启用'));

    const cmdInput = document.createElement('input');
    cmdInput.type = 'text';
    cmdInput.placeholder = '可选：覆盖可执行文件路径';
    cmdInput.value = adapter.overriddenCommand || '';

    const saveAdapterBtn = document.createElement('button');
    saveAdapterBtn.type = 'button';
    saveAdapterBtn.className = 'btn tiny secondary';
    saveAdapterBtn.textContent = '应用';
    saveAdapterBtn.addEventListener('click', () =>
      saveAdapterConfig(adapter.id, enableBox.checked, cmdInput.value.trim()),
    );

    const probeBtn = document.createElement('button');
    probeBtn.type = 'button';
    probeBtn.className = 'btn tiny primary';
    probeBtn.textContent = '只读 Probe';
    probeBtn.disabled = !adapter.found || !adapter.enabled;
    probeBtn.addEventListener('click', () => runProbe(adapter.id));

    overrideRow.append(enableLabel, saveAdapterBtn, probeBtn);
    card.append(top, proto, cmd, cmdInput, overrideRow);
    els.adaptersGrid.append(card);
  }
}

async function saveAdapterConfig(adapterId, enabled, command) {
  const current = state.settings || {};
  const nextAdapters = { ...(current.adapters || {}) };
  nextAdapters[adapterId] = {
    enabled,
    ...(command ? { command } : {}),
  };
  try {
    const res = await apiJson('/agent-mesh/api/config', {
      method: 'POST',
      body: JSON.stringify({ adapters: nextAdapters }),
    });
    state.settings = res.settings;
    state.adapters = res.adapters;
    els.configSaveStatus.textContent = `已保存 ${adapterId} 配置`;
    renderAdapters();
    renderSettings();
  } catch (error) {
    els.configSaveStatus.textContent = `保存失败: ${error.message}`;
  }
}

function renderApprovals() {
  els.approvalsList.innerHTML = '';
  els.approvalsSection.hidden = state.pendingApprovals.length === 0;
  for (const ap of state.pendingApprovals) {
    const item = document.createElement('div');
    item.className = 'approval-item';

    const header = document.createElement('div');
    header.className = 'row-between';
    const title = document.createElement('strong');
    title.textContent = `${ap.adapterId}: ${ap.title}`;
    const tag = document.createElement('span');
    tag.className = 'pill warn';
    tag.textContent = ap.kind || 'permission';
    header.append(title, tag);

    const meta = document.createElement('div');
    meta.className = 'meta-text';
    meta.textContent = `session=${ap.sessionId} · approval=${ap.id}`;

    const btns = document.createElement('div');
    btns.className = 'toolbar';
    for (const opt of ap.options || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn tiny ${String(opt.kind).startsWith('allow') ? 'primary' : 'secondary'}`;
      btn.textContent = opt.name || opt.optionId;
      btn.addEventListener('click', () =>
        decideApproval(ap.id, { outcome: 'selected', optionId: opt.optionId }),
      );
      btns.append(btn);
    }
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn tiny danger';
    cancelBtn.textContent = '取消';
    cancelBtn.addEventListener('click', () => decideApproval(ap.id, { outcome: 'cancelled' }));
    btns.append(cancelBtn);

    item.append(header, meta, btns);
    els.approvalsList.append(item);
  }
}

function renderSessions() {
  els.sessionsList.innerHTML = '';
  if (state.sessions.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'meta-text';
    empty.textContent = '暂无活跃 ACP 会话。';
    els.sessionsList.append(empty);
  }

  for (const view of state.sessions) {
    const s = view.session;
    const item = document.createElement('div');
    item.className = `session-item ${state.selectedSessionId === s.id ? 'selected' : ''}`;
    item.addEventListener('click', () => selectSession(s.id));

    const top = document.createElement('div');
    top.className = 'row-between';
    const name = document.createElement('strong');
    name.textContent = `${s.adapterId} · ${s.id.slice(0, 8)}`;
    const statusPill = document.createElement('span');
    statusPill.className = `pill ${
      s.status === 'running' ? 'warn' : s.status === 'error' ? 'err' : s.status === 'closed' ? 'muted' : 'ok'
    }`;
    statusPill.textContent = s.status;
    top.append(name, statusPill);

    const meta = document.createElement('div');
    meta.className = 'meta-text';
    meta.textContent = view.worktree
      ? `branch: ${view.worktree.branch} | cwd: ${s.cwd}`
      : `inherit | cwd: ${s.cwd}`;

    const actions = document.createElement('div');
    actions.className = 'toolbar';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn tiny secondary';
    closeBtn.textContent = view.worktree ? '关闭并清理 Worktree' : '关闭会话';
    closeBtn.disabled = s.status === 'closed';
    closeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await closeSession(s.id, Boolean(view.worktree));
    });
    actions.append(closeBtn);

    item.append(top, meta, actions);
    els.sessionsList.append(item);
  }

  updateSelectedControls();
  renderBoardSessions();
}

function renderBoardSessions() {
  if (viewMode === 'settings' || !els.boardSessionsCard || !els.boardSessionsSummary) return;
  const activeSessions = state.sessions.filter((v) => v.session?.status !== 'closed');
  els.boardSessionsCard.hidden = false;
  els.boardSessionsSummary.innerHTML = '';

  if (activeSessions.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'meta-text';
    empty.textContent = '当前没有运行中的外部 Agent 会话。可在对话输入框上方直接切换 Qoder / Antigravity 开聊，或在「会话流 & Diff 合并」中发起 Worktree 任务。';
    els.boardSessionsSummary.append(empty);
    return;
  }

  for (const view of activeSessions) {
    const s = view.session;
    const card = document.createElement('div');
    card.className = 'adapter-card';
    const top = document.createElement('div');
    top.className = 'row-between';
    const title = document.createElement('strong');
    title.textContent = `${s.adapterId} · ${s.id.slice(0, 8)}`;
    const pill = document.createElement('span');
    pill.className = `pill ${s.status === 'running' ? 'warn' : 'ok'}`;
    pill.textContent = s.status;
    top.append(title, pill);

    const meta = document.createElement('div');
    meta.className = 'meta-text';
    meta.textContent = view.worktree ? `Worktree: ${view.worktree.branch}` : `目录: ${s.cwd}`;

    const btnRow = document.createElement('div');
    btnRow.className = 'toolbar';
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn tiny secondary';
    openBtn.textContent = '打开控制台';
    openBtn.addEventListener('click', () => {
      selectSession(s.id);
      switchTab('console');
    });
    btnRow.append(openBtn);
    card.append(top, meta, btnRow);
    els.boardSessionsSummary.append(card);
  }
}

function getSelectedView() {
  return state.sessions.find((item) => item.session?.id === state.selectedSessionId) || null;
}

function updateSelectedControls() {
  const view = getSelectedView();
  const open = Boolean(view && view.session.status !== 'closed');
  const running = Boolean(view && view.session.status === 'running');
  const hasWorktree = Boolean(view && view.worktree);

  els.selectedSessionBadge.textContent = view
    ? `${view.session.adapterId} (${view.session.id.slice(0, 8)})`
    : '未选择会话';
  els.sendBtn.disabled = !open || running;
  els.cancelBtn.disabled = !running;
  els.loadDiffBtn.disabled = !view;
  els.dryMergeBtn.disabled = !hasWorktree;
  els.realMergeBtn.disabled = !hasWorktree;
  els.boardPanel.hidden = !view?.boardFile;
}

function renderStreamLog() {
  els.streamLog.innerHTML = '';
  if (!state.selectedSessionId) return;
  const lines = state.eventsBySession.get(state.selectedSessionId) || [];
  for (const entry of lines) {
    const div = document.createElement('div');
    div.className = `log-line ${entry.kind}`;
    div.textContent = `[${entry.at}] ${entry.text}`;
    els.streamLog.append(div);
  }
  els.streamLog.scrollTop = els.streamLog.scrollHeight;
}

function selectSession(sessionId) {
  state.selectedSessionId = sessionId;
  renderSessions();
  renderStreamLog();
  const view = getSelectedView();
  if (view?.boardFile) void refreshBoard();
}

async function refreshState() {
  const data = await apiJson('/agent-mesh/api/state');
  state.adapters = data.adapters || [];
  state.settings = data.settings || state.settings;
  state.sessions = data.sessions || [];
  state.pendingApprovals = data.pendingApprovals || [];
  if (!state.selectedSessionId && state.sessions.length > 0) {
    state.selectedSessionId = state.sessions[0].session.id;
  }
  renderSettings();
  renderAdapters();
  renderApprovals();
  renderSessions();
  renderStreamLog();
}

async function runProbe(adapterId) {
  els.probeOutput.hidden = false;
  els.probeOutput.textContent = `正在通过 ACP v1 只读握手探测 ${adapterId}...`;
  try {
    const report = await apiJson(`/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`, {
      method: 'POST',
      body: JSON.stringify({ cwd: els.cfgCwd.value.trim() || undefined }),
    });
    els.probeOutput.textContent = JSON.stringify(report, null, 2);
  } catch (error) {
    els.probeOutput.textContent = `Probe 失败: ${error.message}`;
  }
}

async function decideApproval(approvalId, payload) {
  try {
    await apiJson(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await refreshState();
  } catch (error) {
    alert(`审批提交失败: ${error.message}`);
  }
}

async function closeSession(sessionId, removeWorktree) {
  try {
    await apiJson(`/agent-mesh/api/sessions/${encodeURIComponent(sessionId)}/close`, {
      method: 'POST',
      body: JSON.stringify({ removeWorktree, deleteBranch: removeWorktree, force: true }),
    });
    await refreshState();
  } catch (error) {
    alert(`关闭会话失败: ${error.message}`);
  }
}

async function refreshBoard() {
  const view = getSelectedView();
  if (!view?.boardFile) return;
  try {
    const data = await apiJson(`/agent-mesh/api/board?file=${encodeURIComponent(view.boardFile)}`);
    els.boardOutput.textContent = JSON.stringify(data, null, 2);
  } catch (error) {
    els.boardOutput.textContent = `读取看板失败: ${error.message}`;
  }
}

async function loadDiff() {
  const view = getSelectedView();
  if (!view) return;
  els.diffOutput.textContent = '加载 Git Diff 中...';
  try {
    const diff = await apiJson(
      `/agent-mesh/api/sessions/${encodeURIComponent(view.session.id)}/diff`,
    );
    const header = [
      `branch=${diff.branch || '(detached)'} clean=${diff.clean}`,
      `changed=${(diff.changedFiles || []).join(', ') || '无'}`,
      `untracked=${(diff.untrackedFiles || []).join(', ') || '无'}`,
    ].join('\n');
    els.diffOutput.textContent = `${header}\n\n${diff.diffText || '(无差异内容)'}`;
  } catch (error) {
    els.diffOutput.textContent = `Diff 加载失败: ${error.message}`;
  }
}

async function runMerge(dryRun) {
  const view = getSelectedView();
  if (!view) return;
  els.mergeStatus.hidden = false;
  els.mergeStatus.textContent = dryRun ? '执行 Dry-Run 合并预检...' : '执行真实合并中...';
  try {
    const res = await apiJson(
      `/agent-mesh/api/sessions/${encodeURIComponent(view.session.id)}/merge`,
      {
        method: 'POST',
        body: JSON.stringify({
          strategy: els.mergeStrategy.value,
          dryRun,
          commitMessage: els.mergeMessage.value.trim() || undefined,
        }),
      },
    );
    els.mergeStatus.textContent = JSON.stringify(res);
    await loadDiff();
  } catch (error) {
    els.mergeStatus.textContent = `合并失败: ${error.message}`;
  }
}

function renderSkillsReport(report, actionResult) {
  els.skillsSummary.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'meta-text';
  head.textContent = `源目录: ${report.sourceDir} (存在=${report.sourceExists}) · 发现技能: ${report.skills.map((s) => s.name).join(', ') || '无'}`;
  els.skillsSummary.append(head);

  if (actionResult) {
    const banner = document.createElement('pre');
    banner.className = 'code-box';
    banner.textContent = actionResult.actions
      .map((a) => `[${a.targetId}] ${a.skillName}: ${a.action}${a.reason ? ` (${a.reason})` : ''}`)
      .join('\n') || '无可执行动作。';
    els.skillsSummary.append(banner);
  }

  for (const t of report.targets || []) {
    const box = document.createElement('div');
    box.className = 'skill-target';
    const top = document.createElement('div');
    top.className = 'row-between';
    const title = document.createElement('strong');
    title.textContent = `${t.target.label} (${t.target.targetDir})`;
    const counts = document.createElement('span');
    counts.className = 'pill muted';
    counts.textContent = `linked=${t.counts.linked} missing=${t.counts.missing} conflict=${t.counts.conflict} dangling=${t.counts.dangling}`;
    top.append(title, counts);
    box.append(top);

    const nonLinked = (t.entries || []).filter((e) => e.state !== 'linked');
    if (nonLinked.length > 0) {
      const detail = document.createElement('div');
      detail.className = 'meta-text';
      detail.textContent = nonLinked
        .map((e) => `${e.name}:${e.state}${e.reason ? `(${e.reason})` : ''}`)
        .join(' | ');
      box.append(detail);
    }
    els.skillsSummary.append(box);
  }
}

async function refreshSkills() {
  const params = new URLSearchParams({ scope: els.skillsScope.value });
  const proj = els.skillsProjectDir.value.trim();
  if (proj) params.set('projectDir', proj);
  const report = await apiJson(`/agent-mesh/api/skills/status?${params.toString()}`);
  renderSkillsReport(report);
}

async function runSkillsSync(dryRun) {
  const res = await apiJson('/agent-mesh/api/skills/sync', {
    method: 'POST',
    body: JSON.stringify({
      scope: els.skillsScope.value,
      projectDir: els.skillsProjectDir.value.trim() || undefined,
      dryRun,
      prune: els.skillsPrune.checked,
    }),
  });
  renderSkillsReport(res.inspectionAfter, res);
}

els.configForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.configSaveStatus.textContent = '保存中...';
  try {
    const res = await apiJson('/agent-mesh/api/config', {
      method: 'POST',
      body: JSON.stringify({
        defaultPermissionPolicy: els.cfgPolicy.value,
        defaultWorkspaceMode: els.cfgWorkspace.value,
        defaultCwd: els.cfgCwd.value.trim(),
        defaultEnableCollabBoard: els.cfgCollab.checked,
      }),
    });
    state.settings = res.settings;
    state.adapters = res.adapters;
    els.configSaveStatus.textContent = '配置已保存并即时生效';
    renderSettings();
    renderAdapters();
  } catch (error) {
    els.configSaveStatus.textContent = `保存失败: ${error.message}`;
  }
});

els.quickAskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const adapterId = els.askAdapter.value;
  const prompt = els.askPrompt.value.trim();
  if (!adapterId || !prompt) return;

  els.askSubmitBtn.disabled = true;
  els.askStatus.textContent = `正在通过 ACP 发送消息给 ${adapterId}...`;
  try {
    const res = await apiJson('/agent-mesh/api/ask', {
      method: 'POST',
      body: JSON.stringify({
        adapterId,
        prompt,
        cwd: els.askCwd.value.trim() || undefined,
      }),
    });
    state.selectedSessionId = res.sessionId;
    appendSessionLog(res.sessionId, 'info', `> ${prompt}`);
    appendSessionLog(res.sessionId, 'info', res.turn?.text || `[完成 stopReason=${res.turn?.stopReason}]`);
    els.askStatus.textContent = `已完成（session=${res.sessionId.slice(0, 8)}, reused=${res.reused}）`;
    els.askPrompt.value = '';
    await refreshState();
  } catch (error) {
    els.askStatus.textContent = `发送失败: ${error.message}`;
  } finally {
    els.askSubmitBtn.disabled = false;
  }
});

els.spawnForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const view = await apiJson('/agent-mesh/api/sessions', {
      method: 'POST',
      body: JSON.stringify({
        adapterId: els.spawnAdapter.value,
        cwd: els.spawnCwd.value.trim(),
        workspaceMode: els.spawnWorkspace.value,
        permissionPolicy: els.spawnPolicy.value,
        label: els.spawnLabel.value.trim() || undefined,
        boardFile: els.spawnBoard.value.trim() || undefined,
        enableCollabBoard: els.spawnCollab.checked,
      }),
    });
    state.selectedSessionId = view.session.id;
    appendSessionLog(view.session.id, 'info', `会话已启动 (${view.workspaceMode})`);
    await refreshState();
  } catch (error) {
    alert(`启动会话失败: ${error.message}`);
  }
});

els.sendForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const view = getSelectedView();
  const prompt = els.sendPrompt.value.trim();
  if (!view || !prompt) return;
  els.sendPrompt.value = '';
  appendSessionLog(view.session.id, 'info', `> ${prompt}`);
  try {
    const turn = await apiJson(
      `/agent-mesh/api/sessions/${encodeURIComponent(view.session.id)}/send`,
      {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      },
    );
    appendSessionLog(view.session.id, 'info', `[完成 stopReason=${turn.stopReason}]`);
    if (view.boardFile) void refreshBoard();
    await refreshState();
  } catch (error) {
    appendSessionLog(view.session.id, 'error', `发送失败: ${error.message}`);
  }
});

els.cancelBtn.addEventListener('click', async () => {
  const view = getSelectedView();
  if (!view) return;
  await apiJson(`/agent-mesh/api/sessions/${encodeURIComponent(view.session.id)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
});

els.refreshBtn.addEventListener('click', () => {
  void refreshState();
  void refreshSkills();
});
els.refreshBoardBtn.addEventListener('click', () => void refreshBoard());
els.loadDiffBtn.addEventListener('click', () => void loadDiff());
els.dryMergeBtn.addEventListener('click', () => void runMerge(true));
els.realMergeBtn.addEventListener('click', () => void runMerge(false));
els.skillsRefreshBtn.addEventListener('click', () => void refreshSkills());
els.skillsDryBtn.addEventListener('click', () => void runSkillsSync(true));
els.skillsSyncBtn.addEventListener('click', () => void runSkillsSync(false));

function connectSse() {
  const es = new EventSource('/agent-mesh/api/events');
  es.onopen = () => {
    els.sseStatus.textContent = 'SSE 实时已连接';
    els.sseStatus.className = 'pill ok';
  };
  es.onerror = () => {
    els.sseStatus.textContent = 'SSE 重连中';
    els.sseStatus.className = 'pill warn';
  };
  es.onmessage = (msg) => {
    try {
      const ev = JSON.parse(msg.data);
      if (ev.type === 'snapshot') {
        state.adapters = ev.adapters || [];
        state.settings = ev.settings || state.settings;
        state.sessions = ev.sessions || [];
        state.pendingApprovals = ev.pendingApprovals || [];
        renderSettings();
        renderAdapters();
        renderApprovals();
        renderSessions();
        return;
      }
      if (ev.type === 'turn_event') {
        const te = ev.event;
        if (te.type === 'thought_delta') appendSessionLog(ev.sessionId, 'thought', `[思考] ${te.text}`);
        else if (te.type === 'text_delta') appendSessionLog(ev.sessionId, 'info', te.text);
        else if (te.type === 'tool_call') appendSessionLog(ev.sessionId, 'tool', `[工具] ${te.title} (${te.status || 'pending'})`);
        else if (te.type === 'tool_update') appendSessionLog(ev.sessionId, 'tool', `[工具更新] ${te.toolCallId} -> ${te.status || ''}`);
        else if (te.type === 'permission_requested') appendSessionLog(ev.sessionId, 'tool', `[权限请求] ${te.title}`);
        else if (te.type === 'permission_decided') appendSessionLog(ev.sessionId, 'tool', `[权限结果] ${te.outcome}`);
        return;
      }
      if (ev.type === 'approval_requested') {
        state.pendingApprovals.push(ev.approval);
        renderApprovals();
        return;
      }
      if (ev.type === 'approval_resolved') {
        state.pendingApprovals = state.pendingApprovals.filter((a) => a.id !== ev.approvalId);
        renderApprovals();
        return;
      }
      if (ev.type === 'config_updated') {
        state.settings = ev.settings;
        void refreshState();
        return;
      }
      if (ev.type === 'session_spawned' || ev.type === 'session_status' || ev.type === 'session_closed' || ev.type === 'session_merged') {
        void refreshState();
      }
    } catch {
      // Ignore malformed SSE payload.
    }
  };
}

void refreshState();
void refreshSkills();
connectSse();
