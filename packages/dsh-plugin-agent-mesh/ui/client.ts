window.__ModuleLoader__!.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: (require) => {
    const module: { exports: AmPluginExports } = { exports: {} };
    const React = require('react') as ReactModule;
    const h = React.createElement;
    const memoComponent: AmMemoComponent = (fn) =>
      typeof React.memo === 'function' ? React.memo(fn) : fn;

    const NS = 'agentMesh';

    const zh = {
      nav: 'Agent Mesh',
      panel: 'Agent 协同',
      newSession: '新建会话',
    };
    const en = {
      nav: 'Agent Mesh',
      panel: 'Agent Mesh',
      newSession: 'New Session',
    };

    /** The single request path: JSON in, JSON out, failures thrown. */
    async function apiJson<T = unknown>(url: string, options: AmHttpOptions = {}): Promise<T> {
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

    const SERVER_ERROR_HINTS: Array<[RegExp, string]> = [
      [/failed to fetch|networkerror|load failed/i, '连不上本地服务'],
      [/missing required/i, '请求缺少必填内容'],
      [/not found/i, '目标不存在或已关闭'],
      [/unknown agent mesh endpoint/i, '接口不存在'],
      [/request body must be/i, '请求格式不正确'],
      [/too large/i, '内容超过大小上限'],
      [/untrusted host/i, '来源不被信任'],
    ];

    /** Server messages name protocol fields, so the UI only ever shows plain language. */
    function describeError(error: unknown, fallback: string): string {
      const raw = error instanceof Error ? error.message : String(error ?? '');
      const http = /^HTTP (\d+)$/.exec(raw);
      if (http) return `${fallback}（HTTP ${http[1]}）`;
      for (const [pattern, text] of SERVER_ERROR_HINTS) {
        if (pattern.test(raw)) return `${fallback}：${text}`;
      }
      console.warn('[agent-mesh] request failed:', raw);
      return fallback;
    }

    const STATUS_TONES: Record<string, string> = {
      idle: 'ok',
      running: 'warn',
      error: 'err',
      closed: 'muted',
      active: 'ok',
      needs_attention: 'warn',
      stopped: 'muted',
      ready: 'ok',
      disabled: 'warn',
      missing: 'warn',
      paused: 'warn',
      spawning: 'warn',
      queued: 'warn',
      working: 'warn',
      waiting: 'muted',
      failed: 'err',
      killed: 'muted',
    };
    const STATUS_LABELS: Record<string, string> = {
      idle: '空闲',
      running: '运行中',
      error: '出错',
      closed: '已关闭',
      active: '进行中',
      needs_attention: '需要关注',
      stopped: '已停止',
      ready: '本机就绪',
      disabled: '已停用',
      missing: '未检测到 CLI',
      paused: '已暂停',
      spawning: '启动中',
      queued: '排队中',
      working: '工作中',
      waiting: '待命',
      failed: '失败',
      killed: '已终止',
    };

    /** The only status badge in the client: one tone map, one label map. */
    interface StatusPillProps {
      status?: string;
      tone?: string;
      label?: string;
      title?: string;
      dotOnly?: boolean;
    }

    function StatusPill(props: StatusPillProps) {
      const tone = props.tone || STATUS_TONES[props.status || ''] || 'muted';
      const label = props.label || STATUS_LABELS[props.status || ''] || String(props.status || '');
      return h(
        'span',
        { className: `am-pill ${tone}`, title: props.title || label },
        h('span', { className: `am-dot ${tone}` }),
        props.dotOnly ? null : label,
      );
    }

    const SSE_DOWN_TEXT = '实时连接已断开，正在自动重连…';

    /** The one place a failed request becomes visible. */
    function ErrorRow() {
      const lastError = useMeshStore((s) => s.lastError);
      if (!lastError) return null;
      return h(
        'div',
        { className: 'am-error-inline', role: 'alert' },
        lastError,
        h(
          'button',
          { type: 'button', className: 'am-chip-x', title: '关闭', onClick: () => store.setError('') },
          '×',
        ),
      );
    }

    const sessionUrl = (sessionId: string, suffix: string) =>
      `/agent-mesh/api/sessions/${encodeURIComponent(sessionId)}${suffix}`;

    async function loadSessionDiff(sessionId: string): Promise<string> {
      const data = await apiJson<AmSessionDiff>(sessionUrl(sessionId, '/diff'));
      return `branch: ${data.branch || '(detached)'}\n${data.diffText || '(暂无代码变更)'}`;
    }

    async function mergeSession(
      sessionId: string,
      options: { dryRun?: boolean; strategy?: string; commitMessage?: string } = {},
    ): Promise<AmMergeResult> {
      const { dryRun = false, strategy = 'merge', commitMessage } = options;
      return apiJson(sessionUrl(sessionId, '/merge'), {
        method: 'POST',
        body: JSON.stringify({
          strategy,
          dryRun,
          ...(commitMessage ? { commitMessage } : {}),
        }),
      });
    }

    async function closeAcpSession(
      sessionId: string,
      options: { worktree?: boolean } = {},
    ): Promise<unknown> {
      const removeWorktree = Boolean(options.worktree);
      return apiJson(sessionUrl(sessionId, '/close'), {
        method: 'POST',
        body: JSON.stringify({ removeWorktree, deleteBranch: removeWorktree, force: true }),
      });
    }

    function describeMerge(result: AmMergeResult | null | undefined, dryRun: boolean): string {
      if (result?.ok) {
        return dryRun ? '预检通过：可以合并' : `已合并到 ${result.targetBranch || '目标分支'}`;
      }
      const conflicts = (result?.conflictedFiles || []).length;
      return `${dryRun ? '预检未通过' : '合并失败'}${
        conflicts ? `：${conflicts} 个文件冲突` : ''
      }${result?.message ? `（${result.message}）` : ''}`;
    }

    async function cancelSession(sessionId: string): Promise<unknown> {
      return apiJson(sessionUrl(sessionId, '/cancel'), {
        method: 'POST',
        body: JSON.stringify({}),
      });
    }

    async function setSessionModel(
      sessionId: string,
      modelId: string,
    ): Promise<AmSessionCommandResponse> {
      return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/model'), {
        method: 'POST',
        body: JSON.stringify({ modelId }),
      });
    }

    async function setSessionMode(
      sessionId: string,
      modeId: string,
    ): Promise<AmSessionCommandResponse> {
      return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/mode'), {
        method: 'POST',
        body: JSON.stringify({ modeId }),
      });
    }

    async function setSessionConfigOption(
      sessionId: string,
      configId: string,
      value: unknown,
    ): Promise<AmSessionCommandResponse> {
      return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/config-option'), {
        method: 'POST',
        body: JSON.stringify({ configId, value }),
      });
    }

    async function setSessionPermissionPolicy(
      sessionId: string,
      permissionPolicy: AcpPermissionPolicy,
    ): Promise<AmSessionCommandResponse> {
      return apiJson<AmSessionCommandResponse>(sessionUrl(sessionId, '/permission-policy'), {
        method: 'POST',
        body: JSON.stringify({ permissionPolicy }),
      });
    }

    async function decideApproval(
      approvalId: string,
      payload: AmPermissionResolution | AmDict,
    ): Promise<unknown> {
      return apiJson(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }

    async function saveSettings(settings: AmSettingsPayload): Promise<AmConfigUpdateResponse> {
      return apiJson('/agent-mesh/api/config', {
        method: 'POST',
        body: JSON.stringify(settings),
      });
    }

    async function runSkillSync(options: AmSkillSyncOptions): Promise<AmSkillSyncResult> {
      return apiJson('/agent-mesh/api/skills/sync', {
        method: 'POST',
        body: JSON.stringify(options),
      });
    }

    async function deleteBinding(dshSessionId: string): Promise<unknown> {
      return apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
        method: 'DELETE',
      });
    }

    // Official provider marks on a 24 grid (same artwork as CrossNode's ui-provider-mark).
    const DEEPSEEK_MARK =
      'M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z';
    const ANTIGRAVITY_MARK =
      'M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z';
    const QODER_WEDGE =
      'M23.376 14.458v-4.056c0-2.304-1.003-4.154-2.748-5.075L11.612.574l-.046.086-.045.086c1.68.886 2.644 2.673 2.644 4.902v4.056a7.928 7.928 0 01-.014.454l-.005.061c-.005.081-.01.164-.018.245a4.897 4.897 0 01-.011.1l-.01.076c-.008.068-.015.135-.025.203l-.018.113-.01.058a9.99 9.99 0 01-.098.513l-.007.03a7.209 7.209 0 01-.074.294l-.024.086c-.027.099-.056.197-.087.296l-.027.085a9.592 9.592 0 01-.111.323l-.033.085-.018.046c-.032.082-.064.166-.098.248-.019.048-.04.096-.061.145l-.007.017a6 6 0 01-.084.187c-.024.056-.05.11-.077.165-.03.061-.058.122-.089.182a9.423 9.423 0 01-.176.332c-.03.056-.062.111-.094.167-.031.053-.062.108-.095.16-.033.055-.066.11-.101.164-.033.053-.065.104-.1.155-.034.055-.07.107-.111.169l-.099.144a15.193 15.193 0 01-.34.457c-.04.05-.08.102-.121.151l-.107.128-.007.008a6.987 6.987 0 01-.262.298l-.149.16-.116.12a9.562 9.562 0 01-.204.198l-.03.03-.072.069a9.05 9.05 0 01-.263.235l-.025.022-.029.026-.042.035a11.7 11.7 0 01-.22.18l-.07.055-.018.013a8.904 8.904 0 01-.194.146c-.029.02-.057.042-.086.063a7.7 7.7 0 01-.22.152l-.057.04a8.865 8.865 0 01-.293.185l-.062.037a10.424 10.424 0 01-.307.173l-.037.02-.196.103-.108.052-.012.006a6.196 6.196 0 01-.315.143c-.065.028-.13.054-.196.08l-.035.014-.086.034c-.07.026-.143.05-.215.075l-.039.014-.064.023a8.056 8.056 0 01-.323.097l-.63.173a7.285 7.285 0 01-.33.08l-.07.015c-.053.012-.104.023-.157.032l-.065.011-.085.015a2.332 2.332 0 01-.194.027l-.085.01a4.715 4.715 0 01-.16.018l-.034.003a4.861 4.861 0 01-.246.016h-.033a2.714 2.714 0 01-.155.005h-.106a3.384 3.384 0 01-.225-.007H4.86l-.15-.012-.066-.006a5.586 5.586 0 01-.187-.02l-.04-.005a5.14 5.14 0 01-.219-.035l-.054-.01a6.943 6.943 0 01-.347-.082l-.03-.008-.038-.01a5.034 5.034 0 01-.269-.086l-.063-.023a4.216 4.216 0 01-.188-.073l-.071-.031-.016-.007a4.959 4.959 0 01-.16-.074l-.026-.013a.164.164 0 00-.014-.007l-.671-.351.486.486h.016l8.995 4.742.093.048.03.014.02.01c.056.026.111.052.169.076l.016.008.073.032.195.076.022.008a.718.718 0 01.03.012l.014.004a4.693 4.693 0 00.323.1l.027.007c.073.02.147.038.22.055l.018.004.027.006.066.013.088.016c.075.014.15.026.226.038l.042.004c.064.009.128.016.193.022l.126.012.06.003.05.002.098.005c.046.002.094.002.14.003h.12c.05 0 .1-.002.161-.005h.033l.07-.004a6.17 6.17 0 00.184-.014l.033-.003a.753.753 0 00.058-.005l.108-.012.081-.01.08-.01.129-.021.082-.014.071-.012c.054-.01.107-.021.16-.033l.066-.013.059-.013c.096-.022.192-.046.287-.073l.63-.172a7.354 7.354 0 00.397-.122l.04-.015c.075-.025.149-.051.222-.078.032-.011.062-.024.093-.037l.03-.012c.067-.027.135-.054.2-.082l.128-.056.195-.09.021-.01.102-.05c.068-.034.135-.069.202-.105l.037-.02.073-.038c.08-.044.16-.092.24-.139l.026-.015a8.086 8.086 0 00.322-.2l.065-.045 1.98.902a1.748 1.748 0 002.472-1.59v-7.33l.004.004z';
    const QODER_RING =
      'M11.617.576a3.904 3.904 0 00-.093-.047c-.016-.009-.033-.016-.05-.024a5.854 5.854 0 00-.166-.077l-.09-.04a4.094 4.094 0 00-.194-.074c-.017-.006-.035-.015-.053-.02l-.013-.005a5.18 5.18 0 00-.277-.088l-.07-.019a4.034 4.034 0 00-.219-.053c-.015-.003-.03-.008-.044-.012L10.253.1l-.057-.011a5.177 5.177 0 00-.225-.036L9.928.047a5.972 5.972 0 00-.191-.022L9.669.02a1.33 1.33 0 00-.058-.005L9.515.009a4.058 4.058 0 00-.111-.005C9.354 0 9.304 0 9.254 0h-.109c-.052 0-.106.004-.16.004L8.884.01A5.32 5.32 0 008.7.022l-.083.006h-.008c-.05.005-.1.013-.15.019l-.12.014c-.056.008-.112.018-.169.028-.037.006-.074.011-.11.018a7.054 7.054 0 00-.572.133l-.63.172c-.111.031-.22.064-.33.1-.037.011-.072.025-.108.037a12.91 12.91 0 00-.345.126c-.067.027-.133.054-.2.083l-.128.055a11.916 11.916 0 00-.318.15 7.376 7.376 0 00-.311.163c-.082.045-.16.092-.24.14a9.424 9.424 0 00-.35.218l-.016.01-.06.04a9.242 9.242 0 00-.51.37 12.54 12.54 0 00-.315.254l-.043.034-.01.007-.045.041c-.09.078-.18.158-.268.24l-.106.101c-.07.067-.139.135-.207.204l-.056.054-.063.067-.153.164-.12.133-.148.17c-.024.03-.049.057-.073.086l-.043.053a5.96 5.96 0 00-.123.155l-.118.151c-.04.053-.08.106-.118.16l-.075.101-.038.056-.107.155-.11.164a9.91 9.91 0 00-.168.265c-.012.02-.023.043-.037.063a12.43 12.43 0 00-.192.335l-.09.168c-.019.034-.04.07-.057.105-.011.022-.02.043-.032.065l-.092.188-.08.167a19.15 19.15 0 00-.083.192c-.017.038-.035.076-.05.115-.008.016-.014.034-.021.051-.035.083-.067.167-.1.253l-.051.134c-.04.11-.077.22-.113.33l-.02.057c0 .002 0 .005-.002.007l-.008.026c-.032.1-.06.2-.09.301l-.023.089c-.027.1-.052.2-.075.301l-.007.03a7.63 7.63 0 00-.057.267l-.008.048c-.015.074-.026.148-.038.223L.082 8.4c-.011.078-.02.156-.029.234-.006.051-.013.103-.017.154a6.57 6.57 0 00-.02.26c-.003.044-.007.086-.009.13-.004.128-.007.257-.007.386v4.056c0 1.478.42 2.741 1.138 3.692A4.75 4.75 0 002.73 18.67l9.015 4.753c-1.656-.874-2.728-2.685-2.73-5.051v-4.056c0-.13.004-.26.01-.39.002-.043.006-.085.01-.128.005-.088.01-.174.019-.261l.017-.155c.01-.077.018-.155.029-.234l.026-.164c.013-.074.025-.15.039-.223.02-.105.04-.21.064-.313l.008-.031c.023-.1.048-.201.075-.301l.023-.088c.028-.1.058-.202.09-.302l.008-.025.021-.063c.036-.11.073-.22.113-.33l.052-.134c.031-.085.065-.169.1-.253.022-.056.047-.111.07-.166a13.856 13.856 0 01.164-.358c.03-.063.06-.126.092-.188l.088-.172a9.22 9.22 0 01.187-.338l.096-.164c.034-.057.069-.112.104-.168l.1-.159a10.49 10.49 0 01.567-.786l.123-.155.116-.139c.05-.057.098-.115.148-.171a14.092 14.092 0 01.272-.297 9.706 9.706 0 01.432-.425c.088-.083.177-.163.268-.241l.054-.048a10.08 10.08 0 01.553-.435l.092-.068c.075-.053.15-.105.226-.156.019-.013.038-.028.06-.04a9.18 9.18 0 01.362-.227c.08-.047.16-.094.241-.139l.11-.058a7.643 7.643 0 01.521-.256l.126-.056a7.509 7.509 0 01.546-.208l.107-.037c.11-.036.22-.069.33-.1l.63-.172c.095-.026.191-.05.287-.072l.097-.02c.062-.014.125-.029.187-.04l.114-.018c.055-.01.11-.02.166-.028.04-.006.08-.01.12-.014.053-.007.105-.014.157-.019l.083-.006c.061-.005.123-.01.184-.013.034-.003.067-.003.101-.004l.16-.006h.11a3.187 3.187 0 01.261.008l.153.01.067.007c.064.006.128.013.192.022l.043.005a5.232 5.232 0 01.281.047l.141.03c.073.016.146.035.218.053l.07.019c.094.026.187.055.278.087l.067.025a4.326 4.326 0 01.449.19l.143.072L11.617.576z';
    const blob = (d: string, fill: string, blur: number): string =>
      `<g filter="url(#b${blur})"><path d="${d}" fill="${fill}"/></g>`;
    // The Antigravity colours are blurred blobs clipped to the arch; as a standalone image their
    // filter and mask ids cannot collide with other marks on the page.
    const ANTIGRAVITY_COLOURS =
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs>' +
          [1.117, 5.4, 4.591, 4.363, 3.954, 3.531, 3.159, 2.669, 3.303]
            .map(
              (blur) =>
                `<filter id="b${blur}" x="-100%" y="-100%" width="300%" height="300%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${blur}"/></filter>`,
            )
            .join('') +
          `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="1" width="24" height="23"><path d="${ANTIGRAVITY_MARK}" fill="#fff"/></mask></defs><g mask="url(#m)">` +
          blob(
            'M-1.018-3.992c-.408 3.591 2.686 6.89 6.91 7.37 4.225.48 7.98-2.043 8.387-5.633.408-3.59-2.686-6.89-6.91-7.37-4.225-.479-7.98 2.043-8.387 5.633z',
            '#FFE432',
            1.117,
          ) +
          blob(
            'M15.269 7.747c1.058 4.557 5.691 7.374 10.348 6.293 4.657-1.082 7.575-5.653 6.516-10.21-1.058-4.556-5.691-7.374-10.348-6.292-4.657 1.082-7.575 5.653-6.516 10.21z',
            '#FC413D',
            5.4,
          ) +
          blob(
            'M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z',
            '#00B95C',
            4.591,
          ) +
          blob(
            'M-7.608 14.703c3.352 3.424 9.126 3.208 12.896-.483 3.77-3.69 4.108-9.459.756-12.883C2.69-2.087-3.083-1.871-6.853 1.82c-3.77 3.69-4.108 9.458-.755 12.883z',
            '#00B95C',
            4.591,
          ) +
          blob(
            'M9.932 27.617c1.04 4.482 5.384 7.303 9.7 6.3 4.316-1.002 6.971-5.448 5.93-9.93-1.04-4.483-5.384-7.304-9.7-6.301-4.316 1.002-6.971 5.448-5.93 9.93z',
            '#3186FF',
            4.363,
          ) +
          blob(
            'M2.572-8.185C.392-3.329 2.778 2.472 7.9 4.771c5.122 2.3 11.042.227 13.222-4.63 2.18-4.855-.205-10.656-5.327-12.955-5.122-2.3-11.042-.227-13.222 4.63z',
            '#FBBC04',
            3.954,
          ) +
          blob(
            'M-3.267 38.686c-5.277-2.072 3.742-19.117 5.984-24.83 2.243-5.712 8.34-8.664 13.616-6.592 5.278 2.071 11.533 13.482 9.29 19.195-2.242 5.713-23.613 14.298-28.89 12.227z',
            '#3186FF',
            3.531,
          ) +
          blob(
            'M28.71 17.471c-1.413 1.649-5.1.808-8.236-1.878-3.135-2.687-4.531-6.201-3.118-7.85 1.412-1.649 5.1-.808 8.235 1.878s4.532 6.2 3.119 7.85z',
            '#749BFF',
            3.159,
          ) +
          blob(
            'M18.163 9.077c5.81 3.93 12.502 4.19 14.946.577 2.443-3.612-.287-9.727-6.098-13.658-5.81-3.931-12.502-4.19-14.946-.577-2.443 3.612.287 9.727 6.098 13.658z',
            '#FC413D',
            2.669,
          ) +
          blob(
            'M-.915 2.684c-1.44 3.473-.97 6.967 1.05 7.804 2.02.837 4.824-1.3 6.264-4.772 1.44-3.473.97-6.967-1.05-7.804-2.02-.837-4.824 1.3-6.264 4.772z',
            '#FFEE48',
            3.303,
          ) +
          '</g></svg>',
      );

    const MARKS: Record<string, AmProviderMark> = {
      dsh: { d: DEEPSEEK_MARK, fill: '#4D6BFE' },
      qoder: {
        paths: [
          { d: QODER_WEDGE, fill: '#2ADB5C' },
          { d: QODER_RING, fill: 'currentColor' },
        ],
      },
      antigravity: { image: ANTIGRAVITY_COLOURS },
    };

    const CSS = `
:root,.am-root{--am-radius-xs:6px;--am-radius-sm:8px;--am-radius-md:12px;--am-radius-lg:16px;--am-radius-pill:999px;--am-text-xs:11px;--am-text-sm:12px;--am-text-md:13px;--am-text-lg:14px;--am-text-xl:16px;--am-space-1:4px;--am-space-2:6px;--am-space-3:8px;--am-space-4:10px;--am-space-5:12px;--am-space-6:16px}
.am-root{font-family:var(--dsw-font-family-sans,inherit);color:var(--dsw-alias-label-primary,#111827)}
.am-root button,.am-root select,.am-root textarea,.am-root input,.am-inline-tools,.am-inline-tools button,.am-menu,.am-menu button,.am-cfg-card,.am-cfg-card button{font-family:inherit}
.am-inline-tools{display:inline-flex;align-items:center;gap:2px;font-family:var(--dsw-font-family-sans,inherit)}
.am-logo{display:block;flex:none}
.am-logo-fallback{display:inline-flex;align-items:center;justify-content:center;border-radius:var(--am-radius-pill);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.16));color:var(--dsw-alias-label-secondary,#4b5563);font-weight:600;flex:none}

/* takeover: one transcript + one composer, replacing the resident composer */
.am-mesh{display:flex;flex-direction:column;gap:var(--am-space-4);width:min(calc(var(--dsh-chat-content-width,720px) + 32px),100%);margin:0 auto;height:calc(var(--dsh-conversation-viewport-height,70vh) - 20px);min-height:320px}
[data-conversation-content]:has(.am-mesh) [data-slot="conversation.session"]{display:none}
.am-mesh-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);padding:0 var(--am-space-1);min-height:26px}
.am-mesh-id{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-id .am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-mesh-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:var(--am-space-4);padding:2px 4px 6px}
.am-empty{margin:auto;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);text-align:center}

.am-msg{font-size:var(--am-text-md);line-height:1.6;word-break:break-word}
.am-msg.user{align-self:flex-end;max-width:82%;padding:8px 13px;border-radius:var(--am-radius-lg);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,#111827);white-space:pre-wrap}
.am-msg.assistant{max-width:100%;color:var(--dsw-alias-label-primary,#111827);display:flex;gap:var(--am-space-3);align-items:flex-start}
.am-msg.error{font-size:var(--am-text-sm);color:#dc2626;padding:2px 4px}
.am-md p{margin:0 0 8px}
.am-md p:last-child{margin-bottom:0}
.am-md code{padding:1px 5px;border-radius:var(--am-radius-xs);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));font:12px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}
.am-md pre{margin:0 0 8px;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1));overflow:auto}
.am-md pre code{padding:0;background:transparent;font-size:var(--am-text-sm);line-height:1.5}
.am-md a{color:inherit;text-decoration:underline}
.am-think{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-think-toggle{border:0;background:transparent;padding:0;color:inherit;font-weight:500;font-size:var(--am-text-sm);cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-1)}
.am-think-body{margin-top:4px;padding:var(--am-space-2) var(--am-space-4);border-left:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));white-space:pre-wrap;font-size:var(--am-text-sm)}
.am-tool{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;padding:1px 2px}
.am-tool[data-status="failed"],.am-tool[data-status="error"]{color:#dc2626}

.am-composer,.am-composer *,.am-status-row{box-sizing:border-box}
.am-page,.am-page *,.am-board,.am-board *{box-sizing:border-box}
.am-composer{position:relative;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:28px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));padding:8px 0 0;display:flex;flex-direction:column;gap:12px;box-shadow:0 2px 12px rgba(0,0,0,.04)}
.am-composer > .am-attach-row,.am-composer > .am-queue,.am-composer > .am-error-inline{padding:0 14px}
.am-textarea{width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-lg);line-height:24px;resize:none;outline:none;min-height:36px;max-height:var(--dsh-composer-text-max-height,336px);padding:4px 14px 0;overflow-y:auto}
.am-bar{display:flex;align-items:center;gap:var(--am-space-3);flex-wrap:nowrap;padding:0 var(--am-space-5) var(--am-space-3);min-height:42px}
.am-bar > .am-ctrl-group{flex-wrap:nowrap;min-width:0;flex:1 1 auto}
.am-bar > .am-ctrl-group:last-child{flex:none;margin-left:auto}
.am-status-row{display:flex;align-items:center;justify-content:center;gap:var(--am-space-5);min-height:24px;padding:0 var(--am-space-6) var(--am-space-1);margin-top:-4px}
.am-ctrl-group{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-1)}
.am-ghost-select{height:26px;max-width:144px;min-width:0;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;outline:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-ghost-select:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-ghost-input{height:26px;width:150px;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);outline:none}
.am-ghost-input::placeholder{color:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-send-circle{width:30px;height:30px;border-radius:var(--am-radius-pill);border:0;background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;font-size:var(--am-text-lg)}
.am-send-circle:disabled{opacity:.3;cursor:not-allowed}

.am-btn{height:28px;padding:0 11px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none}
.am-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-btn:disabled{opacity:.45;cursor:not-allowed}
.am-btn[data-on="true"]{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));border-color:var(--dsw-alias-label-secondary,#4b5563);color:var(--dsw-alias-label-primary,#111827)}
.am-btn.primary{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-btn.primary:hover:not(:disabled){opacity:.88;background:var(--dsw-alias-label-primary,#111827)}
.am-btn.tiny{height:24px;padding:0 var(--am-space-3);font-size:var(--am-text-sm);border-radius:var(--am-radius-xs)}
.am-btn.danger{color:#dc2626;border-color:rgba(220,38,38,.35)}
.am-tool-btn{height:26px;padding:0 8px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none;transition:background .12s,color .12s}
.am-tool-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn[data-on="true"]{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn:disabled{opacity:.45;cursor:not-allowed}
.am-tool-btn.icon-only{width:26px;padding:0;justify-content:center}
.am-cfg-trigger-effort{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-cfg-card{position:absolute;left:0;bottom:calc(100% + 8px);z-index:42;min-width:252px;width:max-content;max-width:320px;padding:6px;border-radius:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 10px 30px rgba(0,0,0,.14);display:flex;flex-direction:column;gap:2px}
.am-cfg-card[data-open="down"]{bottom:auto;top:calc(100% + 8px)}
.am-cfg-row{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:36px;padding:6px 10px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-md);font-weight:500;cursor:pointer;text-align:left;white-space:nowrap}
.am-cfg-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-cfg-val{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400;font-size:var(--am-text-sm);max-width:168px;overflow:hidden;text-overflow:ellipsis}
.am-cfg-subhead{display:flex;align-items:center;gap:6px;padding:3px 4px 6px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));margin-bottom:2px;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-cfg-back{display:inline-flex;align-items:center;gap:3px;border:0;background:transparent;padding:2px 6px;border-radius:var(--am-radius-xs);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);cursor:pointer}
.am-cfg-back:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-cfg-list{display:flex;flex-direction:column;gap:1px;max-height:240px;overflow-y:auto}
.am-cfg-group{padding:6px 10px 2px;font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-cfg-opt{display:flex;align-items:flex-start;gap:8px;width:100%;padding:7px 10px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);cursor:pointer;text-align:left}
.am-cfg-opt:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-cfg-opt[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))}
.am-cfg-opt-icon{margin-top:2px;color:var(--dsw-alias-label-secondary,#4b5563);flex:none}
.am-cfg-opt-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.am-cfg-opt-title{font-weight:500;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-cfg-opt-desc{font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);line-height:1.35;white-space:normal}
.am-dot{width:7px;height:7px;border-radius:var(--am-radius-pill);display:inline-block;flex:none;background:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-dot.ok{background:#22c55e}
.am-dot.warn{background:#f59e0b}
.am-dot.err{background:#dc2626}
.am-notice{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-empty-card{width:100%;padding:28px 20px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-1,transparent);text-align:center;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);word-break:break-all;overflow-wrap:anywhere}

/* single agent switcher (composer tool row) */
.am-switch-wrap{position:relative;display:inline-flex;flex:none}
.am-switch{height:26px;padding:0 var(--am-space-3);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-2);white-space:nowrap;flex:none}
.am-switch:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-switch-caret{font-size:var(--am-text-xs);opacity:.6}
.am-menu{position:absolute;left:0;bottom:calc(100% + 6px);z-index:40;min-width:200px;width:max-content;max-width:280px;padding:var(--am-space-2);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:2px}
.am-menu[data-open="down"]{bottom:auto;top:calc(100% + 6px)}
.am-menu-item{display:flex;align-items:center;gap:var(--am-space-3);width:100%;height:34px;padding:0 10px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;text-align:left;white-space:nowrap;transition:background .1s}
.am-menu-item:hover{background:rgba(128,128,128,.11)}
.am-menu-item[data-active="true"]{background:rgba(77,107,254,.12);box-shadow:inset 2px 0 0 #4D6BFE}
.am-menu-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-menu-check{margin-left:auto;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);flex:none}
.am-menu-danger{color:#dc2626}
.am-menu-item .am-menu-hint,.am-pop-item .am-menu-hint{margin-left:auto;font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-menu-sep{height:0.5px;margin:4px 2px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.18))}
.am-check{display:flex;align-items:center;gap:var(--am-space-2);padding:5px 8px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;user-select:none;white-space:nowrap}

.am-approval-row{border:0.5px solid rgba(245,158,11,.55);border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);background:rgba(245,158,11,.06);display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;font-size:var(--am-text-sm)}
.am-diff-box{margin:0;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04));font:11.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;max-height:220px;overflow:auto;white-space:pre-wrap}

/* board / settings */
.am-page{width:100%;max-width:780px;min-width:0;padding:8px 0 36px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-board{width:100%;max-width:1080px;min-width:0;margin:0 auto;padding:24px 28px 48px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-page > *,.am-board > *{width:100%;min-width:0}
.am-head-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-4);width:100%;min-width:0}
.am-head-row > div:first-child{min-width:0;flex:1 1 220px}
.am-h1{margin:0;font-size:var(--am-text-xl);font-weight:600;line-height:26px}
.am-sub{margin:4px 0 0;font-size:var(--am-text-md);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-tabs{display:flex;flex-wrap:wrap;gap:22px;width:100%;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));margin-top:2px}
.am-tab{position:relative;border:0;background:transparent;padding:7px 1px 9px;font-weight:500;font-size:var(--am-text-md);line-height:20px;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer;white-space:nowrap}
.am-tab:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-tab[data-active=true]{color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-tab[data-active=true]::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:var(--am-radius-xs) var(--am-radius-xs) 0 0;background:var(--dsw-alias-label-primary,#111827)}
.am-group-title{margin:0 0 8px;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-list{width:100%;min-width:0;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-md);overflow:hidden;background:var(--dsw-alias-bg-layer-1,transparent)}
.am-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-4);padding:12px 14px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-row:first-child{border-top:0}
.am-row-main{display:flex;align-items:center;gap:var(--am-space-4);min-width:0;flex:1 1 200px}
.am-row-text{min-width:0;flex:1 1 180px}
.am-row-title{display:flex;align-items:center;gap:var(--am-space-2);font-size:var(--am-text-md);font-weight:500;color:var(--dsw-alias-label-primary,#111827)}
.am-row-hint{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-row-actions{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-3);flex:none}
.am-row > .am-select,.am-row > .am-input{width:220px;max-width:100%;flex:none}
.am-switch-toggle{position:relative;width:32px;height:18px;border-radius:var(--am-radius-pill);border:0;background:var(--dsw-alias-border-l2,rgba(128,128,128,.35));cursor:pointer;padding:2px;transition:background .15s;flex:none}
.am-switch-toggle[data-on=true]{background:var(--dsw-alias-label-primary,#111827)}
.am-switch-knob{display:block;width:14px;height:14px;border-radius:var(--am-radius-pill);background:var(--dsw-alias-bg-base,#fff);transition:transform .15s}
.am-switch-toggle[data-on=true] .am-switch-knob{transform:translateX(14px)}
.am-footer-bar{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:var(--am-space-3);width:100%}

/* agent gallery & profile drawer */
.am-roster{display:flex;flex-direction:column;gap:14px;width:100%;min-width:0}
.am-agent-toolbar{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;width:100%}
.am-agent-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(228px,1fr));gap:12px;width:100%;min-width:0}
.am-agent-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border-radius:var(--am-radius-lg);border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-base,#fff);cursor:pointer;transition:border-color .15s,box-shadow .15s,transform .15s,opacity .15s}
.am-agent-card:hover{border-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.48));box-shadow:0 4px 14px rgba(0,0,0,.05)}
.am-agent-card[data-selected="true"]{border-color:#4D6BFE;box-shadow:0 0 0 2px rgba(77,107,254,.15)}
.am-agent-card[data-disabled="true"]{opacity:.68}
.am-agent-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.am-agent-card-id{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 auto}
.am-agent-avatar{width:40px;height:40px;border-radius:var(--am-radius-pill);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));box-shadow:0 2px 6px rgba(0,0,0,.05);display:inline-flex;align-items:center;justify-content:center;flex:none}
.am-agent-card-title{font-size:var(--am-text-md);font-weight:600;color:var(--dsw-alias-label-primary,#111827);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-agent-card-sub{display:flex;align-items:center;gap:6px;margin-top:3px;min-width:0}
.am-agent-summary{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);padding:6px 9px;border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-agent-caps{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.am-agent-card-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto;padding-top:4px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14))}
.am-agent-more-btn{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:4px 2px;font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer}
.am-agent-more-btn:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-profile{width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-lg);padding:18px;display:flex;flex-direction:column;gap:16px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 4px 18px rgba(0,0,0,.04)}
.am-profile-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-5);flex-wrap:wrap}
.am-profile-id{display:flex;align-items:center;gap:12px;min-width:0;flex:1 1 auto}
.am-profile-id > div{min-width:0}
.am-profile-name{margin:0;font-size:var(--am-text-xl);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-profile-meta{display:flex;align-items:center;gap:var(--am-space-3);flex-wrap:wrap;margin-top:3px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-profile-section{display:flex;flex-direction:column;gap:12px}
.am-profile .am-mono{padding:8px 10px;border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.07));font-size:var(--am-text-xs);line-height:1.45;min-width:0}
.am-adv-box{border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));padding-top:10px;display:flex;flex-direction:column;gap:10px}
.am-adv-toggle{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:2px 0;font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer;align-self:flex-start}
.am-adv-toggle:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-adv-row{display:flex;align-items:center;gap:8px;width:100%}
.am-adv-row .am-input{flex:1 1 auto}
.am-save-badge{font-size:var(--am-text-xs);color:#15803d;font-weight:500}
.am-pill{display:inline-flex;align-items:center;gap:var(--am-space-1);padding:2px 8px;border-radius:var(--am-radius-pill);font-size:var(--am-text-xs);font-weight:500;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-pill.ok{color:#15803d;border-color:rgba(21,128,61,.35)}
.am-pill.warn{color:#b45309;border-color:rgba(180,83,9,.35)}
.am-pill.err{color:#b91c1c;border-color:rgba(185,28,28,.35)}
.am-defaults{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--am-space-4);width:100%}
@media (max-width:560px){.am-defaults{grid-template-columns:1fr}}
.am-field{display:flex;flex-direction:column;gap:var(--am-space-1);min-width:0;width:100%;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-input,.am-select{height:30px;padding:0 9px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);outline:none;min-width:0}
.am-field > .am-input,.am-field > .am-select{width:100%;max-width:100%}
.am-input:disabled,.am-select:disabled{opacity:.6;cursor:not-allowed}
.am-input:focus,.am-select:focus{border-color:var(--dsw-alias-label-primary,#111827)}
.am-kv{display:grid;grid-template-columns:110px minmax(0,1fr);gap:var(--am-space-2) var(--am-space-5);font-size:var(--am-text-sm)}
.am-kv dt{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-kv dd{margin:0;color:var(--dsw-alias-label-secondary,#4b5563);word-break:break-all}
.am-row-logo{display:inline-flex;align-items:center;justify-content:center;margin-right:5px;flex:none;vertical-align:middle}

/* pixel mascot: which agent is answering */
.am-mascot{display:inline-block;flex:none;background-repeat:no-repeat;background-size:100% 100%;image-rendering:pixelated}
.am-composer-top{position:absolute;left:12px;top:-12px;display:inline-flex;align-items:center;gap:var(--am-space-2);height:24px;padding:0 9px 0 3px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-xs);font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);max-width:72%}
.am-composer-top .am-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.am-msg.assistant .am-msg-body{flex:1;min-width:0}
.am-msg.user .am-attach-row{justify-content:flex-end;margin-top:6px}

/* attachments, mention/command menus, queue */
.am-attach-row{display:flex;flex-wrap:wrap;gap:var(--am-space-2)}
.am-chip{display:inline-flex;align-items:center;gap:var(--am-space-2);max-width:230px;height:24px;padding:0 5px 0 8px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-chip img{width:16px;height:16px;border-radius:var(--am-radius-xs);object-fit:cover;flex:none}
.am-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-chip-x{border:0;background:transparent;color:inherit;cursor:pointer;font-size:var(--am-text-sm);line-height:1;padding:0 2px}
.am-drop{outline:1.5px dashed var(--dsw-alias-label-tertiary,#9ca3af);outline-offset:3px}
.am-pop{position:absolute;left:8px;right:8px;bottom:calc(100% + 6px);z-index:46;max-height:230px;overflow-y:auto;padding:5px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:1px}
.am-pop-item{display:flex;align-items:center;gap:var(--am-space-3);width:100%;padding:var(--am-space-2) var(--am-space-3);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;text-align:left;transition:background .1s}
.am-pop-item:hover{background:rgba(128,128,128,.11)}
.am-pop-item[data-active="true"]{background:rgba(77,107,254,.12);box-shadow:inset 2px 0 0 #4D6BFE}
.am-editor{position:relative;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;cursor:text}
.am-editor[data-empty="true"]::before{content:attr(data-placeholder);color:var(--dsw-alias-label-tertiary,#9ca3af);pointer-events:none;position:absolute;left:14px;right:14px;top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-mention-pill{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px 0 6px;margin:0 2px;border-radius:var(--am-radius-pill);border:1px solid rgba(77,107,254,.30);background:rgba(77,107,254,.10);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-md);font-weight:500;line-height:20px;vertical-align:-2px;user-select:none;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,box-shadow .12s}
.am-mention-pill:hover{background:rgba(77,107,254,.16);border-color:rgba(77,107,254,.46)}
.am-mention-pill[data-open="true"]{border-color:#4D6BFE;box-shadow:0 0 0 2px rgba(77,107,254,.18)}
.am-mention-pill[data-adapter="qoder"]{border-color:rgba(42,219,92,.36);background:rgba(42,219,92,.10)}
.am-mention-pill[data-adapter="qoder"]:hover{background:rgba(42,219,92,.17);border-color:rgba(42,219,92,.52)}
.am-mention-pill[data-adapter="qoder"][data-open="true"]{border-color:#22c55e;box-shadow:0 0 0 2px rgba(42,219,92,.20)}
.am-mention-pill[data-adapter="antigravity"]{border-color:rgba(49,134,255,.34);background:rgba(49,134,255,.10)}
.am-mention-pill[data-adapter="antigravity"]:hover{background:rgba(49,134,255,.16);border-color:rgba(49,134,255,.50)}
.am-mention-pill[data-adapter="antigravity"][data-open="true"]{border-color:#3186FF;box-shadow:0 0 0 2px rgba(49,134,255,.20)}
.am-mention-pill[data-kind="member"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));cursor:default}
.am-mention-pill.in-msg{height:20px;padding:0 6px 0 5px;font-size:var(--am-text-sm);line-height:18px;vertical-align:-2px;cursor:default}
.am-mention-meta{font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);max-width:110px;overflow:hidden;text-overflow:ellipsis}
.am-mention-caret{font-size:10px;opacity:.65;margin-left:1px}
.am-pop-empty{padding:var(--am-space-2) var(--am-space-3);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-queue{display:flex;flex-direction:column;gap:var(--am-space-1)}
.am-queue-row{display:flex;align-items:center;gap:var(--am-space-3);padding:5px 8px;border-radius:var(--am-radius-md);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-queue-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* plan, notices, tool details, usage meter */
.am-plan{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:5px}
.am-plan-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-3);width:100%;border:0;background:transparent;padding:0;font-weight:600;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;text-align:left}
.am-plan-item{display:flex;align-items:flex-start;gap:var(--am-space-2);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-plan-item[data-status="completed"]{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-notice-row{display:flex;align-items:flex-start;gap:var(--am-space-3);padding:6px 9px;border-radius:var(--am-radius-md);font-size:var(--am-text-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));color:var(--dsw-alias-label-secondary,#4b5563)}
.am-notice-row[data-severity="error"]{border-color:rgba(220,38,38,.45);color:#b91c1c}
.am-notice-row[data-severity="warning"]{border-color:rgba(245,158,11,.5);color:#b45309}
.am-notice-body{flex:1;min-width:0}
.am-tool-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0}
.am-tool-toggle{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:0 2px;text-decoration:underline}
.am-tool-detail{width:100%;margin:2px 0 0 14px;padding:var(--am-space-2) var(--am-space-3);border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1));font-size:var(--am-text-xs);white-space:pre-wrap;max-height:190px;overflow:auto}
.am-meter{display:inline-flex;align-items:center;gap:var(--am-space-2);font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-meter-bar{width:54px;height:4px;border-radius:var(--am-radius-xs);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.22));overflow:hidden;flex:none}
.am-meter-fill{height:100%;background:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-pane{height:100%;min-height:0;width:100%}
.am-error-inline{font-size:var(--am-text-sm);color:#b91c1c}
.am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}

/* swarm */
.am-swarm{display:flex;flex-direction:column;gap:16px;width:100%;min-width:0}
.am-swarm-start{display:flex;flex-direction:column;gap:12px;width:100%;min-width:0;padding:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-lg);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-swarm-goal{height:auto;min-height:60px;padding:8px 9px;line-height:1.5;resize:vertical}
.am-chip-toggle{height:26px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-sm);font-weight:500;cursor:pointer;white-space:nowrap}
.am-chip-toggle[data-on=true]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-swarm-card{display:flex;flex-direction:column;gap:12px;width:100%;min-width:0;padding:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-lg);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-swarm-head{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--am-space-5);flex-wrap:wrap}
.am-swarm-members{display:flex;flex-direction:column;gap:8px}
.am-member{padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-member-head{display:flex;align-items:flex-start;gap:var(--am-space-4)}
.am-line{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-line[data-kind=blocked]{color:#b45309}
.am-line[data-kind=waiting]{color:var(--dsw-alias-label-secondary,#4b5563)}
.am-topo{width:100%;max-height:360px;min-height:116px;color:var(--dsw-alias-label-tertiary,#6b7280);display:block;overflow:visible}
.am-topo-node{transition:opacity .15s,transform .15s}
.am-topo-node[data-clickable="true"]{cursor:pointer}
.am-topo-avatar-bg{fill:var(--dsw-alias-bg-base,#ffffff);stroke:rgba(156,163,175,.55);stroke-width:1.8;transition:stroke .15s,stroke-width .15s}
.am-topo-node:hover .am-topo-avatar-bg{stroke-width:2.2}
.am-topo-node[data-state=waiting] .am-topo-avatar-bg{stroke:rgba(34,197,94,.72)}
.am-topo-node[data-state=working] .am-topo-avatar-bg{stroke:#f59e0b;stroke-width:2.2}
.am-topo-node[data-state=spawning] .am-topo-avatar-bg{stroke:rgba(245,158,11,.78)}
.am-topo-node[data-state=queued] .am-topo-avatar-bg{stroke:rgba(107,114,128,.55)}
.am-topo-node[data-state=failed] .am-topo-avatar-bg{stroke:#dc2626;stroke-width:2.2}
.am-topo-node[data-state=killed]{opacity:.52}
.am-topo-node[data-state=killed] .am-topo-avatar-bg{stroke:rgba(156,163,175,.45)}
.am-topo-node[data-selected="true"] .am-topo-avatar-bg{stroke-width:2.6}
.am-topo-mascot{image-rendering:pixelated}
.am-topo-name{fill:var(--dsw-alias-label-primary,#111827);font-size:12.5px;font-weight:600}
.am-topo-status{fill:var(--dsw-alias-label-tertiary,#6b7280);font-size:11.5px;font-weight:400}
.am-topo-edge{fill:none;stroke:rgba(128,128,128,.42);stroke-width:1.4;stroke-linecap:round}
.am-topo-edge.peer{stroke-dasharray:3 3;stroke:rgba(128,128,128,.35)}
.am-topo-edge.paused{stroke:#dc2626;stroke-dasharray:4 3}
.am-topo-spawn{fill:none;stroke:rgba(128,128,128,.34);stroke-width:1.4;stroke-linecap:round;stroke-dasharray:4 3}
.am-topo-overview{display:flex;flex-direction:column;gap:10px;padding:11px 12px;border-radius:var(--am-radius-lg);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-topo-section{display:flex;flex-direction:column;gap:4px;min-width:0}
.am-topo-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.am-topo-label{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280);letter-spacing:.02em}
.am-topo-goal-text{font-size:var(--am-text-sm);color:var(--dsw-alias-label-primary,#111827);line-height:1.5;white-space:pre-wrap;word-break:break-word}
.am-topo-goal-text[data-clamped="true"]{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.am-topo-charter-text{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);line-height:1.45;white-space:pre-wrap;word-break:break-word;padding:6px 8px;border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.07));border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chips{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.am-topo-chip{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 7px;border-radius:var(--am-radius-pill);font-size:11px;font-weight:500;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.09));color:var(--dsw-alias-label-secondary,#4b5563);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chip[data-tone="warn"]{background:rgba(245,158,11,.12);color:#b45309;border-color:rgba(245,158,11,.32)}
.am-topo-chip[data-tone="danger"]{background:rgba(220,38,38,.10);color:#dc2626;border-color:rgba(220,38,38,.30)}
.am-topo-chip[data-tone="ok"]{background:rgba(34,197,94,.11);color:#15803d;border-color:rgba(34,197,94,.28)}
.am-topo-roster{display:flex;flex-direction:column;gap:5px;padding-top:8px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item{display:flex;align-items:flex-start;gap:8px;width:100%;padding:6px 8px;border-radius:var(--am-radius-sm);border:0.5px solid transparent;background:transparent;text-align:left;cursor:pointer;transition:background .12s,border-color .12s}
.am-topo-roster-item:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item[data-selected="true"]{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.10));border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-topo-roster-dot{width:7px;height:7px;border-radius:50%;margin-top:5px;flex:none}
.am-topo-roster-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.am-topo-roster-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:var(--am-text-xs)}
.am-topo-roster-name{font-weight:600;color:var(--dsw-alias-label-primary,#111827)}
.am-topo-roster-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:11px}
.am-topo-roster-scope{font-size:11.5px;color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-swarm-board{display:flex;flex-direction:column;gap:8px}
.am-post{padding:10px 12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 1px 3px rgba(0,0,0,.03);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:7px}
.am-post[data-kind="result"]{border-left:2.5px solid rgba(34,197,94,.65)}
.am-post[data-kind="question"]{border-left:2.5px solid rgba(245,158,11,.7)}
.am-post[data-kind="blocker"]{border-left:2.5px solid rgba(220,38,38,.7)}
.am-post[data-kind="brief"],.am-post[data-kind="directive"]{border-left:2.5px solid rgba(77,107,254,.55)}
.am-post[data-urgent=true]{border-color:rgba(220,38,38,.5);background:rgba(220,38,38,.04)}
.am-post-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-post-seq{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-post-meta-right{margin-left:auto;display:inline-flex;align-items:center;gap:5px;flex:none}
.am-board-pill{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px 0 5px;border-radius:var(--am-radius-pill);border:1px solid rgba(128,128,128,.24);background:rgba(128,128,128,.08);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;line-height:1;white-space:nowrap;transition:background .12s,border-color .12s}
button.am-board-pill{cursor:pointer}
button.am-board-pill:hover{filter:brightness(.96)}
.am-board-pill[data-adapter="dsh"]{border-color:rgba(77,107,254,.30);background:rgba(77,107,254,.10)}
.am-board-pill[data-adapter="qoder"]{border-color:rgba(42,219,92,.36);background:rgba(42,219,92,.11)}
.am-board-pill[data-adapter="antigravity"]{border-color:rgba(49,134,255,.32);background:rgba(49,134,255,.10)}
.am-board-pill[data-adapter="claude"]{border-color:rgba(201,106,75,.34);background:rgba(201,106,75,.10)}
.am-board-pill[data-adapter="codex"]{border-color:rgba(132,102,246,.34);background:rgba(132,102,246,.10)}
.am-board-pill[data-role="host"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1));padding:0 8px}
.am-board-pill[data-role="all"]{border-color:rgba(99,102,241,.3);background:rgba(99,102,241,.09);padding:0 8px}
.am-post-kind{display:inline-flex;align-items:center;height:19px;padding:0 6px;border-radius:var(--am-radius-xs);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.10));color:var(--dsw-alias-label-secondary,#4b5563);font-size:10.5px;font-weight:500;white-space:nowrap}
.am-post-kind[data-kind="result"]{background:rgba(34,197,94,.12);color:#15803d}
.am-post-kind[data-kind="question"]{background:rgba(245,158,11,.13);color:#b45309}
.am-post-kind[data-kind="blocker"]{background:rgba(220,38,38,.12);color:#b91c1c}
.am-post-kind[data-kind="brief"],.am-post-kind[data-kind="directive"]{background:rgba(77,107,254,.11);color:#3b56d9}
.am-arrow{opacity:.55;font-size:11px}
.am-post-body{white-space:pre-wrap;word-break:break-word;line-height:1.55;color:var(--dsw-alias-label-primary,#111827)}
.am-restores{padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid rgba(245,158,11,.5);background:rgba(245,158,11,.06);font-size:var(--am-text-sm);color:#b45309;display:flex;flex-direction:column;gap:2px}

/* swarm composer bar, @Agent slot capsules & popover */
.am-swarm-strip{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-3);padding:7px 11px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));font-size:var(--am-text-sm)}
.am-swarm-strip-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0;flex-wrap:wrap}
.am-swarm-bar{display:flex;flex-direction:column;gap:6px;padding:6px 14px 4px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-swarm-bar-top{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-2);flex-wrap:wrap;font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-slot-row{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2)}
.am-slot-chip{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 6px 0 7px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;max-width:100%}
.am-slot-chip[data-open="true"]{border-color:var(--dsw-alias-label-primary,#111827)}
.am-slot-btn{display:inline-flex;align-items:center;gap:5px;border:0;background:transparent;padding:0;color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.am-slot-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-slot-pop{position:absolute;left:12px;right:12px;bottom:calc(100% + 6px);z-index:45;padding:12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 14px 36px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:10px}
.am-slot-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--am-text-sm);font-weight:600}
.am-slot-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%}
.am-effort-pills{display:flex;flex-wrap:wrap;gap:4px}
.am-pop-section{padding:4px 8px 2px;font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280)}

/* right-side swarm dock */
.am-dock{display:flex;flex-direction:column;height:100%;min-height:0;width:100%;padding:10px 12px 12px;gap:10px;box-sizing:border-box}
.am-dock *{box-sizing:border-box}
.am-dock-modebar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none}
.am-seg{display:inline-flex;padding:2px;border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));gap:2px}
.am-seg-btn{height:24px;padding:0 10px;border:0;border-radius:var(--am-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap}
.am-seg-btn[data-active="true"]{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);box-shadow:0 1px 2px rgba(0,0,0,.08)}
.am-dock-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;flex:none}
.am-dock-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px}
.am-dock-tabs{display:flex;gap:14px;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));flex:none}
.am-dock-tabs .am-tab{padding:5px 1px 7px;font-size:var(--am-text-sm)}
.am-tree-row{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,transparent)}
.am-tree-row[data-depth="1"]{margin-left:14px;border-left:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35))}
.am-tree-row[data-depth="2"]{margin-left:28px;border-left:2px solid rgba(59,130,246,.45)}
.am-tree-row[data-selected="true"]{border-color:var(--dsw-alias-label-primary,#111827)}
.am-tree-row[data-clickable="true"]{cursor:pointer;transition:background .12s,border-color .12s}
.am-tree-row[data-clickable="true"]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.06));border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.36))}
.am-tree-row-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.am-tree-row-actions{display:inline-flex;align-items:center;gap:4px;flex:none}
.am-member-strip{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;flex:none}
.am-member-pill{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap;flex:none}
.am-member-pill[data-active="true"]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#fff)}
.am-board-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:none}
.am-tag{display:inline-flex;align-items:center;padding:1px 6px;border-radius:var(--am-radius-xs);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));color:var(--dsw-alias-label-secondary,#4b5563);font-size:10.5px;font-weight:500;white-space:nowrap}
.am-code-wrap{position:relative;margin:0 0 8px}
.am-code-wrap pre{margin:0}
.am-code-copy{position:absolute;top:6px;right:6px;height:22px;padding:0 7px;border-radius:var(--am-radius-xs);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);cursor:pointer;opacity:.75;transition:opacity .12s}
.am-code-copy:hover{opacity:1;color:var(--dsw-alias-label-primary,#111827)}
.am-scroll-wrap{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
.am-scroll-bottom{position:absolute;right:12px;bottom:10px;z-index:10;height:26px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.12)}
.am-typing{display:inline-flex;align-items:center;gap:6px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);padding:2px 0}
.am-typing-pulse{width:6px;height:6px;border-radius:var(--am-radius-pill);background:currentColor;animation:am-pulse 1.1s ease-in-out infinite}
@keyframes am-pulse{0%,100%{opacity:.25;transform:scale(.85)}50%{opacity:1;transform:scale(1.15)}}
`;

    const RIGHT_TAB_ID = 'agent-mesh-chat';

    let appCtx: AmHostContext | null = null;
    let injectedSessionsSvc: AmSessionsService | null = null;
    let injectedWorkspacesSvc: AmWorkspacesService | null = null;
    let injectedUiWorkspaceSvc: AmUiWorkspaceService | null = null;
    let injectedLayoutSvc: AmLayoutService | null = null;
    let takeoverDispose: (() => void) | null | undefined = null;
    let takeoverSignature = '';
    let warnedMissingStatus = false;

    function getSessionsService(ctx?: AmHostContext | null): AmSessionsService | null {
      return (
        ctx?.get?.('sessions') ||
        ctx?.sessions ||
        injectedSessionsSvc ||
        appCtx?.get?.('sessions') ||
        appCtx?.sessions ||
        null
      ) as AmSessionsService | null;
    }

    function getWorkspacesService(ctx?: AmHostContext | null): AmWorkspacesService | null {
      return (
        ctx?.get?.('workspaces') ||
        ctx?.workspaces ||
        injectedWorkspacesSvc ||
        appCtx?.get?.('workspaces') ||
        appCtx?.workspaces ||
        null
      ) as AmWorkspacesService | null;
    }

    function getUiWorkspaceService(ctx?: AmHostContext | null): AmUiWorkspaceService | null {
      return (
        ctx?.get?.('uiWorkspace') ||
        ctx?.uiWorkspace ||
        injectedUiWorkspaceSvc ||
        appCtx?.get?.('uiWorkspace') ||
        appCtx?.uiWorkspace ||
        null
      ) as AmUiWorkspaceService | null;
    }

    function getLayoutService(ctx?: AmHostContext | null): AmLayoutService | null {
      return (
        ctx?.get?.('layout') ||
        ctx?.layout ||
        injectedLayoutSvc ||
        appCtx?.get?.('layout') ||
        appCtx?.layout ||
        null
      ) as AmLayoutService | null;
    }

    interface AgentLogoProps {
      adapterId: string;
      size?: number;
    }

    function AgentLogo(props: AgentLogoProps) {
      const id = props.adapterId === 'dsh-native' ? 'dsh' : props.adapterId;
      const size = props.size || 16;
      const mark = MARKS[id];
      if (!mark) {
        return h(
          'span',
          { className: 'am-logo-fallback', style: { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.6)) } },
          String(id || '?').slice(0, 1).toUpperCase(),
        );
      }
      return h(
        'svg',
        { className: 'am-logo', width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false' },
        mark.image
          ? h('image', { href: mark.image, width: 24, height: 24 })
          : mark.paths
            ? mark.paths.map((part, index) => h('path', { key: index, d: part.d, fill: part.fill }))
            : h('path', { d: mark.d, fill: mark.fill }),
      );
    }

    // Pixel mascots (sprites ported from CrossNode).
    const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const mix = (a: string, b: string, t: number): string => {
      const to = rgb(b);
      return (
        '#' +
        rgb(a)
          .map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0'))
          .join('')
      );
    };
    const band = (t: number, steps = 4): number =>
      Math.round(Math.max(0, Math.min(1, t)) * (steps - 1)) / (steps - 1);
    const grad = (stops: Array<[number, string]>, t: number): string => {
      for (let i = 1; i < stops.length; i++) {
        if (t <= stops[i][0]) {
          return mix(
            stops[i - 1][1],
            stops[i][1],
            (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]),
          );
        }
      }
      return stops[stops.length - 1][1];
    };
    const rect =
      (x0: number, y0: number, x1: number, y1: number) =>
      (x: number, y: number): boolean =>
        x > x0 && x < x1 + 1 && y > y0 && y < y1 + 1;
    const any =
      (...masks: Array<(x: number, y: number) => boolean>) =>
      (x: number, y: number): boolean =>
        masks.some((m) => m(x, y));

    function paint(n: number, draw: (ctx: AmPaintContext) => void): AmGrid {
      const grid: AmGrid = Array.from({ length: n }, () => Array(n).fill(null));
      const set = (x: number, y: number, colour: string | null): void => {
        if (x >= 0 && y >= 0 && x < n && y < n) grid[y][x] = colour;
      };
      draw({
        shape(mask, fill, line) {
          const inside = (x: number, y: number): boolean =>
            x >= 0 && y >= 0 && x < n && y < n && mask(x + 0.5, y + 0.5);
          for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
              if (!inside(x, y)) continue;
              const edge =
                !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
              set(x, y, edge && line ? line : typeof fill === 'function' ? fill(x, y) : fill);
            }
          }
        },
        px(colour, points) {
          for (const [x, y] of points) set(x, y, colour);
        },
        block(colour, x, y, w, h) {
          for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, colour);
        },
      });
      return grid;
    }

    /** A square grid from mask rows ('#' = filled), centred vertically. */
    function fromMask(rows: string[], colour: (x: number, y: number) => string): AmGrid {
      const n = rows[0].length;
      const top = Math.floor((n - rows.length) / 2);
      return Array.from({ length: n }, (_, y) =>
        [...(rows[y - top] ?? '.'.repeat(n))].map((ch, x) => (ch === '#' ? colour(x, y) : null)),
      );
    }

    const SPRITES: Record<string, AmSpriteFactory> = {
      // Clawd (Claude)
      claude: () =>
        paint(20, (s) => {
          s.shape(
            (x, y) =>
              any(rect(3, 5, 16, 13), rect(1, 9, 2, 10), rect(17, 9, 18, 10))(x, y) &&
              !(y < 6 && (x < 4 || x > 16)),
            (_x, y) => (y >= 13 ? '#c96a4b' : y < 6 ? '#e58d6f' : '#d97757'),
          );
          s.shape(
            any(rect(4, 14, 5, 15), rect(7, 14, 8, 15), rect(11, 14, 12, 15), rect(14, 14, 15, 15)),
            '#c96a4b',
          );
          s.block('#3b2a24', 6, 8, 2, 2);
          s.block('#3b2a24', 12, 8, 2, 2);
          s.px('#fff4ee', [
            [6, 8],
            [12, 8],
          ]);
          s.block('#f0a08c', 4, 11, 2, 1);
          s.block('#f0a08c', 14, 11, 2, 1);
        }),
      // Codex cloud
      codex: () =>
        paint(20, (s) => {
          const cloud = (x: number, y: number): boolean =>
            Math.hypot(x - 10, y - 10) <=
            8 + 1.6 * Math.abs(Math.cos(4 * Math.atan2(y - 10, x - 10))) ** 0.45;
          s.shape(cloud, (x, y) => mix('#a8c6ff', '#8466f6', band((x + y - 4) / 30, 5)), '#6a56e2');
          s.px('#ffffff', [
            [5, 7], [6, 7], [6, 8], [7, 8], [7, 9], [8, 9], [7, 10], [8, 10], [6, 11], [7, 11],
            [5, 12], [6, 12],
          ]);
          s.block('#ffffff', 10, 12, 5, 1);
        }),
      // Antigravity arch
      antigravity: () =>
        fromMask(
          [
            '................................', '..............####..............', '............########............', '...........##########...........', '...........##########...........',
            '..........############..........', '..........############..........', '.........##############.........', '.........##############.........', '.........##############.........',
            '.........##############.........', '........################........', '........################........', '........################........', '.......##################.......',
            '.......##################.......', '.......########..########.......', '......#######......#######......', '......######........######......', '......#####..........#####......',
            '.....#####............#####.....', '.....#####............#####.....', '.....####..............####.....', '....####................####....', '...#####................#####...',
            '...####..................####...', '..####....................####..', '.####......................####.', '..##........................##..', '................................',
          ],
          (x, y) => {
            const left: Array<[number, string]> = [
              [2, '#ff5a3a'],
              [7, '#fbbc04'],
              [12.5, '#34a853'],
              [18, '#1a9be0'],
              [23, '#3b82f6'],
            ];
            const right: Array<[number, string]> = [
              [2, '#ff5a3a'],
              [7, '#ef4444'],
              [12.5, '#c84aa6'],
              [18, '#8b5cf6'],
              [23, '#3b82f6'],
            ];
            const t = Math.min(1, Math.max(0, (x + 0.5 - 11) / 10));
            return mix(grad(left, y + 0.5), grad(right, y + 0.5), t * t * (3 - 2 * t));
          },
        ),
      // DeepSeek whale
      dsh: () =>
        fromMask(
          [
            '................................', '.............####....##.........', '......##########.....###......#.', '.....############....####..####.', '....##############...##########.',
            '...################...########..', '..##################...######...', '..###################..#####....', '..##...###############.###......', '..##......#######..#######......',
            '..##.......#######..######......', '..##.........#####...#####......', '..##.........######..####.......', '..###.........###########.......', '..###..........##########.......',
            '...###..........########........', '...####.........#######.........', '....###....###...######.........', '.....####...###...#####.........', '......###########..######.......',
            '.......############.............', '.........########...............', '................................',
          ],
          () => '#4d6bfe',
        ),
      // MiniMax M
      minimax: () =>
        fromMask(
          [
            '....................',
            '....................',
            '.....###....###.....',
            '....#####..#####....',
            '....##.##..##.##....',
            '....##.##..##.##....',
            '..####.##..##.####..',
            '.#####.##..##.#####.',
            '.##.##.##..##.##.##.',
            '.##.##.##..##.##.##.',
            '.##.##.##..##.##.##.',
            '.##.##.##..##.##.##.',
            '.##.##.##..##.##.##.',
            '.###...##..##...###.',
            '..##...######...##..',
            '.......######.......',
            '........####........',
            '....................',
            '....................',
            '....................',
          ],
          (x, y) => {
            const base = mix('#eb2c6b', '#fb5a45', band((x - 1) / 17, 6));
            return y <= 3 ? mix(base, '#ff9bb3', 0.22) : base;
          },
        ),
      // Qoder duck
      qoder: () =>
        paint(20, (s) => {
          const duck = (x: number, y: number): boolean =>
            Math.hypot(x - 12.5, y - 7.5) <= 4 ||
            Math.hypot((x - 9) / 7.5, (y - 13.5) / 4.5) <= 1 ||
            (x >= 1.5 && x <= 3.6 && y >= 10 && y <= 12.6);
          s.shape(duck, (_x, y) => (y < 6 ? '#ffe566' : y > 15 ? '#f7b500' : '#ffd034'), '#c98a00');
          s.shape((x, y) => Math.hypot((x - 8) / 3.6, (y - 13.6) / 2.1) <= 1, '#f2a900');
          s.block('#ff8a1f', 16, 7, 3, 2);
          s.block('#2b2118', 13, 6, 2, 2);
          s.px('#ffffff', [[13, 6]]);
        }),
    };

    const mascotUrls = new Map<string, string>();

    function pixelMascotUrl(adapterId: string): string | null {
      const sprite = SPRITES[adapterId];
      if (!sprite || typeof document === 'undefined') return null;
      const cached = mascotUrls.get(adapterId);
      if (cached) return cached;
      const grid = sprite();
      const n = grid.length;
      const k = Math.ceil(320 / n);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = n * k;
      const context = canvas.getContext('2d');
      if (!context) return null;
      grid.forEach((row, y) =>
        row.forEach((colour, x) => {
          if (!colour) return;
          context.fillStyle = colour;
          context.fillRect(x * k, y * k, k, k);
        }),
      );
      const url = canvas.toDataURL('image/png');
      mascotUrls.set(adapterId, url);
      return url;
    }

    interface AgentFaceProps {
      adapterId: string;
      size?: number;
      className?: string;
      title?: string;
    }

    function AgentFace(props: AgentFaceProps) {
      const url = pixelMascotUrl(props.adapterId);
      const size = props.size || 20;
      if (!url) return h(AgentLogo, { adapterId: props.adapterId, size });
      return h('span', {
        className: `am-mascot${props.className ? ` ${props.className}` : ''}`,
        title: props.title || displayAdapterName(props.adapterId),
        style: { width: size, height: size, backgroundImage: `url(${url})` },
      });
    }

    function AgentMeshNavIcon(props: { size?: number }) {
      const size = (props && props.size) || 16;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('circle', { cx: 8, cy: 3.2, r: 1.6 }),
        h('circle', { cx: 3.5, cy: 12.2, r: 1.6 }),
        h('circle', { cx: 12.5, cy: 12.2, r: 1.6 }),
        h('path', { d: 'M7 4.7L4.4 10.6M9 4.7l2.6 5.9M5.2 12.2h5.6' }),
      );
    }

    function displayAdapterName(id: string, title?: string): string {
      if (id === 'qoder') return 'Qoder CLI';
      if (id === 'antigravity') return 'Antigravity';
      if (id === 'dsh') return 'DeepSeek Harness';
      if (id === 'codex') return 'Codex';
      if (id === 'claude') return 'Claude Code';
      return title || id;
    }

    const MODE_LABELS: Record<string, string> = {
      default: '默认',
      auto: '自动',
      plan: '计划模式',
      'accept-edits': '接受编辑',
      acceptedits: '接受编辑',
      dontask: '不询问',
      yolo: '完全访问权限',
      bypass: '完全访问权限',
      'bypass-permissions': '完全访问权限',
      bypasspermissions: '完全访问权限',
      'full-access': '完全访问权限',
      full_access: '完全访问权限',
      'read-only': '只读',
      readonly: '只读',
      architect: '架构',
      ask: '每次询问',
    };
    const PERMISSION_POLICY_OPTIONS: AmPermissionPolicyOption[] = [
      {
        id: 'auto_allow',
        label: '完全访问权限',
        shortLabel: '完全访问',
        desc: '自动放行工具读写文件与执行命令',
      },
      {
        id: 'ask_user',
        label: '人工审批',
        shortLabel: '每次询问',
        desc: '工具执行前弹出审批确认',
      },
      {
        id: 'read_only',
        label: '仅允许只读',
        shortLabel: '仅只读',
        desc: '仅允许读取与检索，拦截修改操作',
      },
      {
        id: 'deny_all',
        label: '全部拒绝',
        shortLabel: '全部拒绝',
        desc: '拒绝全部工具执行请求',
      },
    ];
    const EFFORT_LABELS: Record<string, string> = {
      off: '关闭',
      none: '关闭',
      minimal: '最低',
      low: '低',
      medium: '中',
      high: '高',
      max: '最高',
      xhigh: '极高',
    };

    function localizeOption(map: Record<string, string>, id: unknown, fallback?: string | null): string {
      const key = String(id || '');
      return map[key] || map[key.toLowerCase()] || fallback || key;
    }

    /** The swarm only has read_only / workspace_full: unknown ACP policies must stay read-only. */
    /** Host metadata is Record<string, unknown>; policy fields must be narrowed, never trusted. */
    function asPermissionPolicy(value: unknown): AcpPermissionPolicy | undefined {
      return value === 'auto_allow' || value === 'read_only' || value === 'deny_all' || value === 'ask_user'
        ? value
        : undefined;
    }

    function swarmPermissionFromPolicy(policy?: AcpPermissionPolicy | null): AmSwarmPermission {
      return policy === 'read_only' || policy === 'deny_all' ? 'read_only' : 'workspace_full';
    }

    /** Handles both flat ACP config options and grouped `{ group, name, options }` lists. */
    function flattenConfigOptions(rawOptions: unknown): AmCapOption[] {
      if (!Array.isArray(rawOptions)) return [];
      const out: AmCapOption[] = [];
      for (const entry of rawOptions) {
        if (!entry || typeof entry !== 'object') continue;
        if (Array.isArray(entry.options)) {
          const groupLabel = entry.name || entry.group || '';
          for (const child of entry.options) {
            if (!child || typeof child !== 'object' || child.value === undefined) continue;
            out.push({
              id: String(child.value),
              label: child.name || String(child.value),
              ...(groupLabel ? { group: groupLabel } : {}),
              ...(child.description ? { description: child.description } : {}),
            });
          }
          continue;
        }
        if (entry.value === undefined) continue;
        out.push({
          id: String(entry.value),
          label: entry.name || String(entry.value),
          ...(entry.description ? { description: entry.description } : {}),
        });
      }
      return out;
    }

    function renderSelectOptions(options: AmCapOption[]): AmNode[] {
      const hasGroups = options.some((opt) => opt.group);
      if (!hasGroups) {
        return options.map((opt) =>
          h('option', { key: opt.id, value: opt.id, title: opt.description || undefined }, opt.label),
        );
      }
      const groups: Array<[string, AmCapOption[]]> = [];
      const byGroup = new Map<string, AmCapOption[]>();
      for (const opt of options) {
        const key = opt.group || '';
        if (!byGroup.has(key)) {
          const bucket: AmCapOption[] = [];
          byGroup.set(key, bucket);
          groups.push([key, bucket]);
        }
        byGroup.get(key)!.push(opt);
      }
      return groups.map(([groupLabel, items]) =>
        groupLabel
          ? h(
              'optgroup',
              { key: groupLabel, label: groupLabel },
              ...items.map((opt) =>
                h('option', { key: opt.id, value: opt.id, title: opt.description || undefined }, opt.label),
              ),
            )
          : items.map((opt) =>
              h('option', { key: opt.id, value: opt.id, title: opt.description || undefined }, opt.label),
            ),
      );
    }

    function extractCaps(
      adapter: AdapterDetailView | null | undefined,
      liveSession: ManagedAcpSession | null | undefined,
    ): AmCaps {
      const caps = liveSession
        ? {
            models: liveSession.models,
            modes: liveSession.modes,
            configOptions: liveSession.configOptions,
          }
        : adapter?.capabilities;

      if (!caps) return { models: null, efforts: null, modes: null };

      let models: AmModelCaps | null = null;
      const modelCfg = (caps.configOptions || []).find(
        (o) => o.category === 'model' || o.id === 'model',
      );
      const modelCfgOptions = modelCfg ? flattenConfigOptions(modelCfg.options) : [];
      if (modelCfg && modelCfgOptions.length > 0) {
        models = {
          source: 'config',
          configId: modelCfg.id,
          currentId: String(modelCfg.currentValue || ''),
          options: modelCfgOptions,
        };
      } else if (caps.models?.availableModels?.length) {
        models = {
          source: 'models',
          currentId: caps.models.currentModelId || '',
          options: caps.models.availableModels.map((m) => ({
            id: m.modelId,
            label: m.name || m.modelId,
            ...(m.description ? { description: m.description } : {}),
          })),
        };
      }

      let efforts: AmEffortCaps | null = null;
      const effortCfg = (caps.configOptions || []).find(
        (o) => o.category === 'thought_level' || /reason|thought|effort/i.test(String(o.id || '')),
      );
      const effortCfgOptions = effortCfg ? flattenConfigOptions(effortCfg.options) : [];
      if (effortCfg && effortCfgOptions.length > 0) {
        efforts = {
          configId: effortCfg.id,
          label: effortCfg.name || '思考强度',
          currentId: String(effortCfg.currentValue || ''),
          options: effortCfgOptions,
        };
      }

      let modes: AmModeCaps | null = null;
      if (caps.modes?.availableModes?.length) {
        modes = {
          currentId: caps.modes.currentModeId || '',
          options: caps.modes.availableModes.map((m) => ({
            id: m.id,
            label: m.name || m.id,
            ...(m.description ? { description: m.description } : {}),
          })),
        };
      }

      return { models, efforts, modes };
    }

    const store: MeshStore = {
      adapters: [],
      settings: null,
      sessions: [],
      pendingApprovals: [],
      bindings: {},
      targetBySession: new Map(),
      workspaceModeByKey: new Map(),
      boundSessionByPair: new Map(),
      messagesByPair: new Map(),
      selectedModelByPair: new Map(),
      selectedEffortByPair: new Map(),
      selectedModeByPair: new Map(),
      selectedPermissionByPair: new Map(),
      busyPairs: new Set(),
      diffByPair: new Map(),
      probingIds: new Set(),
      autoProbedOnce: new Set(),
      prewarmedAt: new Map(),
      nudgedIds: new Set(),
      seenInList: new Set(),
      recentlyCreatedDshIds: new Map(),
      closingSessionIds: new Set(),
      closingSwarmIds: new Set(),
      deletingBindingIds: new Set(),
      clearingBindingIds: new Set(),
      sessionsLoaded: false,
      commandsByPair: new Map(),
      usageByPair: new Map(),
      tokenTotalsByPair: new Map(),
      planByPair: new Map(),
      noticesByPair: new Map(),
      queueByPair: new Map(),
      statsByPair: new Map(),
      splitSessionId: null,
      rightPaneMode: 'chat',
      rightSwarmId: null,
      rightSwarmTab: 'graph',
      rightInspectMember: null,
      swarmDraftBySession: new Map(),
      sessionFeedBySessionId: new Map(),
      hydratedFeedSessions: new Set(),
      swarms: [],
      swarmWarnings: new Map(),
      activityBySession: new Map(),
      listeners: new Set(),
      refCount: 0,
      es: null,
      lastError: '',
      sseState: 'connecting',
      notifyTimer: null,
      notifyRaf: null,

      notify() {
        for (const fn of this.listeners) {
          try {
            fn();
          } catch (error) {
            // Set without notifying: the broken subscriber would fail again on the next render.
            this.lastError = describeError(error, '界面更新失败');
            console.error('[agent-mesh] store listener failed:', error);
          }
        }
      },

      /** Coalesces SSE-driven updates to animation-frame cadence (60fps) for smooth streaming. */
      scheduleNotify() {
        if (this.notifyRaf || this.notifyTimer) return;
        if (typeof requestAnimationFrame === 'function') {
          this.notifyRaf = requestAnimationFrame(() => {
            this.notifyRaf = null;
            this.notify();
          });
          return;
        }
        this.notifyTimer = setTimeout(() => {
          this.notifyTimer = null;
          this.notify();
        }, 16);
      },

      prewarmAgent(adapterId, cwd) {
        if (!adapterId) return;
        const effectiveCwd = cwd || this.settings?.defaultCwd || '';
        if (!effectiveCwd) return;
        const adapter = this.adapters.find((a) => a.id === adapterId);
        if (adapter && (!adapter.found || !adapter.enabled)) return;
        const key = `${adapterId}:${effectiveCwd}`;
        const last = this.prewarmedAt.get(key) || 0;
        if (Date.now() - last < 15_000) return;
        this.prewarmedAt.set(key, Date.now());
        void apiJson('/agent-mesh/api/prewarm', {
          method: 'POST',
          body: JSON.stringify({ adapterId, cwd: effectiveCwd }),
        }).catch(() => {});
      },

      setError(text) {
        if (this.lastError === text) return;
        this.lastError = text;
        this.notify();
      },

      reportError(error, fallback) {
        this.setError(describeError(error, fallback));
      },

      /** Patches one session in place; false when the session is not in the current snapshot. */
      patchSession(sessionId: string | undefined, patch: Partial<ManagedAcpSession>) {
        let hit = false;
        this.sessions = this.sessions.map((view) => {
          if (view.session?.id !== sessionId) return view;
          hit = true;
          return { ...view, session: { ...view.session, ...patch } };
        });
        return hit;
      },

      /** Replaces (or appends) one session view; the lifecycle events already carry it. */
      mergeSessionView(view) {
        if (!view?.session?.id) return false;
        const index = this.sessions.findIndex((item) => item.session?.id === view.session.id);
        if (index < 0) {
          this.sessions = [...this.sessions, view];
          return true;
        }
        const next = this.sessions.slice();
        next[index] = view;
        this.sessions = next;
        return true;
      },

      /** The mesh session bound to a DSH session, preferring the adapter it currently targets. */
      coordinatorDefault(dshSessionId) {
        if (!dshSessionId) return '';
        const target = this.targetBySession.get(dshSessionId);
        if (target) {
          const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
          if (bound) return bound;
        }
        for (const [pair, sessionId] of this.boundSessionByPair.entries()) {
          if (pair.startsWith(`${dshSessionId}:`)) return sessionId;
        }
        return '';
      },

      /** The newest prompt the user sent through Agent Mesh in this DSH session. */
      lastUserPrompt(dshSessionId) {
        if (!dshSessionId) return '';
        const target = this.targetBySession.get(dshSessionId);
        const pairs = [...this.messagesByPair.keys()].filter((pair) =>
          pair.startsWith(`${dshSessionId}:`),
        );
        const preferred = target ? `${dshSessionId}:${target}` : '';
        if (preferred && pairs.includes(preferred)) {
          pairs.splice(pairs.indexOf(preferred), 1);
          pairs.unshift(preferred);
        }
        for (const pair of pairs) {
          const hit = (this.messagesByPair.get(pair) || [])
            .filter((message) => message.role === 'user' && message.text)
            .pop();
          if (hit) return hit.text;
        }
        return '';
      },

      /** Swarm start failures are written for the user; the sanitised hint would hide the reason. */
      reportServerError(error, fallback) {
        const raw = error instanceof Error ? error.message : String(error ?? '');
        this.setError(raw ? `${fallback}：${raw}` : fallback);
      },

      subscribe(fn) {
        this.listeners.add(fn);
        this.retain();
        return () => {
          this.listeners.delete(fn);
          this.release();
        };
      },

      retain() {
        this.refCount += 1;
        if (this.refCount === 1) {
          if (typeof EventSource !== 'undefined') {
            this.connectSse();
          } else {
            void this.refreshState();
          }
        }
      },

      release() {
        this.refCount = Math.max(0, this.refCount - 1);
        if (this.refCount === 0 && this.es) {
          this.es.close();
          this.es = null;
        }
        if (this.refCount === 0 && this.notifyTimer) {
          clearTimeout(this.notifyTimer);
          this.notifyTimer = null;
        }
        if (this.refCount === 0 && this.notifyRaf && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this.notifyRaf);
          this.notifyRaf = null;
        }
      },

      applySnapshot(data) {
        if (Array.isArray(data.adapters)) this.adapters = data.adapters;
        if (data.settings) this.settings = data.settings;
        if (Array.isArray(data.sessions)) {
          this.sessions = data.sessions;
          this.sessionsLoaded = true;
        }
        if (Array.isArray(data.pendingApprovals)) this.pendingApprovals = data.pendingApprovals;
        if (data.bindings) {
          this.bindings = data.bindings;
          for (const id of [...this.targetBySession.keys()]) {
            if (!this.bindings[id]) this.targetBySession.delete(id);
          }
          for (const [dshId, b] of Object.entries(this.bindings)) {
            if (b.adapterId) this.targetBySession.set(dshId, b.adapterId);
            const pair = `${dshId}:${b.adapterId}`;
            if (b.acpSessionId && !this.boundSessionByPair.has(pair)) {
              const live = this.sessions.find(
                (v) => v.session?.id === b.acpSessionId && v.session.status !== 'closed',
              );
              if (live) this.boundSessionByPair.set(pair, b.acpSessionId);
            }
            if (Array.isArray(b.messages) && b.messages.length > 0 && !this.messagesByPair.has(pair)) {
              this.messagesByPair.set(pair, b.messages);
            }
            if (b.modelId && !this.selectedModelByPair.has(pair)) {
              this.selectedModelByPair.set(pair, b.modelId);
            }
            if (b.reasoningEffort && !this.selectedEffortByPair.has(pair)) {
              this.selectedEffortByPair.set(pair, b.reasoningEffort);
            }
            if (b.modeId && !this.selectedModeByPair.has(pair)) {
              this.selectedModeByPair.set(pair, b.modeId);
            }
            if (b.permissionPolicy && !this.selectedPermissionByPair.has(pair)) {
              this.selectedPermissionByPair.set(pair, b.permissionPolicy);
            }
          }
        }
        syncTakeover();
        keepRowsVisible();
        pruneDeadBindings();
        this.syncSessionDerived();
        this.notify();
      },

      syncSessionDerived() {
        for (const view of this.sessions) {
          const session = view.session;
          if (!session || session.status === 'closed') continue;
          const pair = this.findPairByBoundSession(session.id);
          if (!pair) continue;
          if (Array.isArray(session.availableCommands)) {
            this.commandsByPair.set(pair, session.availableCommands);
          }
          if (session.usage) this.usageByPair.set(pair, session.usage);
          if (Array.isArray(session.plan)) this.planByPair.set(pair, session.plan);
        }
      },

      enqueue(pair, item) {
        const list = this.queueByPair.get(pair) || [];
        this.queueByPair.set(pair, [...list, item]);
        this.notify();
      },

      dequeue(pair, id) {
        const list = this.queueByPair.get(pair) || [];
        this.queueByPair.set(pair, list.filter((item) => item.id !== id));
        this.notify();
      },

      dismissNotice(pair, id) {
        const list = this.noticesByPair.get(pair) || [];
        this.noticesByPair.set(
          pair,
          list.filter((item) => item.id !== id),
        );
        this.notify();
      },

      bumpStats(pair, patch) {
        const prev = this.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
        this.statsByPair.set(pair, { ...prev, ...patch });
        this.notify();
      },

      async refreshState() {
        try {
          this.applySnapshot(await apiJson<AmStateSnapshot>('/agent-mesh/api/state?lite=1'));
        } catch (error) {
          this.reportError(error, '读取状态失败');
        }
      },

      /** One request for every swarm; the detail is inlined, so there is no per-swarm follow-up. */
      async refreshSwarms() {
        try {
          const data = await apiJson<AmSwarmsResponse>('/agent-mesh/api/swarms');
          this.swarms = data.swarms || [];
          this.notify();
        } catch (error) {
          this.reportError(error, '读取协同失败');
        }
      },

      async startSwarm(input) {
        const detail = await apiJson<SwarmDetailView>('/agent-mesh/api/swarms', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        this.upsertSwarm(detail);
        this.notify();
        return detail;
      },

      async swarmAction(swarmId, suffix, payload) {
        return apiJson<AmSwarmActionResponse>(`/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}${suffix}`, {
          method: 'POST',
          body: JSON.stringify(payload ?? {}),
        });
      },

      async spawnSwarmMember(swarmId, payload) {
        const result = await apiJson<AmSwarmSpawnResult>(
          `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
        );
        if (this.sseState !== 'open') await this.refreshSwarms();
        return result;
      },

      getSwarmDraft(sessionId) {
        return (
          this.swarmDraftBySession.get(sessionId) || {
            active: false,
            permissionCeiling: 'workspace_full',
            slots: [],
          }
        );
      },

      setSwarmDraft(sessionId, patch) {
        if (!sessionId) return;
        const prev = this.getSwarmDraft(sessionId);
        this.swarmDraftBySession.set(sessionId, { ...prev, ...patch });
        this.notify();
      },

      addSwarmSlot(sessionId, adapterId, options = {}) {
        if (!sessionId || !adapterId) return null;
        const prev = this.getSwarmDraft(sessionId);
        if (options.reuseExisting) {
          const existing = prev.slots.find((slot) => slot.adapterId === adapterId);
          if (existing) {
            this.ensureProbed(adapterId);
            return existing;
          }
        }
        // Fail-closed defaults: a member is never allowed to be more permissive than the swarm
        // ceiling or the workspace-wide policy, and an empty model/effort/workspace means
        // "跟随全局" (the backend resolves it to the adapter override, then the global setting).
        const ceiling = prev.permissionCeiling || 'workspace_full';
        const globalPermission = swarmPermissionFromPolicy(this.settings?.defaultPermissionPolicy);
        const permission =
          ceiling === 'read_only' || globalPermission === 'read_only' ? 'read_only' : 'workspace_full';
        const slot: AmSwarmDraftSlot = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          adapterId,
          name: '',
          model: '',
          reasoningEffort: '',
          permission,
          workspaceMode: permission === 'read_only' ? 'inherit' : '',
        };
        this.swarmDraftBySession.set(sessionId, {
          ...prev,
          active: true,
          slots: [...prev.slots, slot],
        });
        this.ensureProbed(adapterId);
        this.notify();
        return slot;
      },

      updateSwarmSlot(sessionId, slotId, patch) {
        if (!sessionId) return;
        const prev = this.getSwarmDraft(sessionId);
        this.swarmDraftBySession.set(sessionId, {
          ...prev,
          slots: prev.slots.map((slot) => (slot.id === slotId ? { ...slot, ...patch } : slot)),
        });
        this.notify();
      },

      removeSwarmSlot(sessionId, slotId) {
        if (!sessionId) return;
        const prev = this.getSwarmDraft(sessionId);
        this.swarmDraftBySession.set(sessionId, {
          ...prev,
          slots: prev.slots.filter((slot) => slot.id !== slotId),
        });
        this.notify();
      },

      findSwarmForSession(dshSessionId) {
        if (!dshSessionId) return null;
        const candidateIds = new Set<string>();
        const target = this.targetBySession.get(dshSessionId);
        if (target) {
          const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
          if (bound) candidateIds.add(bound);
        }
        for (const [pair, sid] of this.boundSessionByPair.entries()) {
          if (pair.startsWith(`${dshSessionId}:`)) candidateIds.add(sid);
        }
        if (candidateIds.size === 0) return null;
        return (
          this.swarms.find(
            (entry) =>
              candidateIds.has(entry.coordinatorSessionId as string) ||
              (entry.members || []).some((m) => m.sessionId && candidateIds.has(m.sessionId)),
          ) || null
        );
      },

      setRightPaneState(patch) {
        if (patch.mode) this.rightPaneMode = patch.mode;
        if (patch.dshSessionId !== undefined) this.splitSessionId = patch.dshSessionId;
        if (patch.swarmId !== undefined) this.rightSwarmId = patch.swarmId;
        if (patch.tab) this.rightSwarmTab = patch.tab;
        if (patch.memberName !== undefined) this.rightInspectMember = patch.memberName;
        this.notify();
      },

      appendSessionFeed(sessionId, te) {
        if (!sessionId || !te) return;
        const list = this.sessionFeedBySessionId.get(sessionId) || [];
        const pushItem = (item: AmFeedInput): void => {
          const last = list[list.length - 1];
          if (
            last &&
            (item.role === 'assistant' || item.role === 'thought') &&
            last.role === item.role &&
            last.streaming
          ) {
            const updated = [...list.slice(0, -1), { ...last, text: last.text + item.text }];
            this.sessionFeedBySessionId.set(sessionId, updated);
          } else {
            const next = [
              ...list,
              { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...item },
            ];
            if (next.length > 120) next.splice(0, next.length - 120);
            this.sessionFeedBySessionId.set(sessionId, next);
          }
          this.scheduleNotify();
        };

        if (te.type === 'thought_delta') {
          pushItem({ role: 'thought', text: te.text, streaming: true });
        } else if (te.type === 'text_delta') {
          pushItem({ role: 'assistant', text: te.text, streaming: true });
        } else if (te.type === 'tool_call') {
          pushItem({
            role: 'tool',
            text: te.title || te.kind || '工具调用',
            toolCallId: te.toolCallId,
            status: te.status,
            kind: te.kind,
            ...(te.content ? { content: te.content } : {}),
          });
        } else if (te.type === 'tool_update') {
          const idx = list.findIndex((m) => m.role === 'tool' && m.toolCallId === te.toolCallId);
          if (idx >= 0) {
            const next = [...list];
            next[idx] = {
              ...next[idx],
              ...(te.title ? { text: te.title } : {}),
              ...(te.status ? { status: te.status } : {}),
              ...(te.content ? { content: te.content } : {}),
            };
            this.sessionFeedBySessionId.set(sessionId, next);
            this.scheduleNotify();
          }
        } else if (te.type === 'permission_requested') {
          pushItem({ role: 'tool', text: `等待授权：${te.title}`, status: 'pending' });
        }
      },

      async loadSessionHistory(sessionId) {
        if (!sessionId || this.hydratedFeedSessions.has(sessionId)) return;
        this.hydratedFeedSessions.add(sessionId);
        try {
          const view = await apiJson<MeshSessionView>(sessionUrl(sessionId, ''));
          const events = view?.session?.recentEvents;
          if (
            Array.isArray(events) &&
            events.length > 0 &&
            (this.sessionFeedBySessionId.get(sessionId)?.length || 0) === 0
          ) {
            for (const te of events) {
              this.trackActivity(sessionId, te);
              this.appendSessionFeed(sessionId, te);
            }
          }
          if (view?.session?.plan && Array.isArray(view.session.plan)) {
            const prev = this.activityBySession.get(sessionId) || {};
            this.activityBySession.set(sessionId, { ...prev, plan: view.session.plan });
          }
          this.notify();
        } catch {
          this.hydratedFeedSessions.delete(sessionId);
        }
      },

      upsertSwarm(detail) {
        if (!detail?.swarm?.id) return;
        const index = this.swarms.findIndex((entry) => entry.swarm.id === detail.swarm.id);
        if (index < 0) {
          this.swarms = [...this.swarms, detail];
          return;
        }
        const next = this.swarms.slice();
        next[index] = detail;
        this.swarms = next;
      },

      patchSwarm(swarmId, patch) {
        const index = this.swarms.findIndex((entry) => entry.swarm.id === swarmId);
        if (index < 0) return false;
        const next = this.swarms.slice();
        next[index] = { ...next[index], ...patch };
        this.swarms = next;
        return true;
      },

      patchSwarmMember(swarmId, member) {
        const entry = this.swarms.find((item) => item.swarm.id === swarmId);
        if (!entry || !member?.name) return false;
        const index = entry.members.findIndex((item) => item.name === member.name);
        const members =
          index < 0
            ? [...entry.members, member]
            : entry.members.map((item, position) => (position === index ? member : item));
        return this.patchSwarm(swarmId, { members });
      },

      /** Merges a swarm event into the snapshot; false when the swarm is unknown. */
      applySwarmEvent(ev) {
        const swarmId = ev.swarmId;
        const entry = this.swarms.find((item) => item.swarm.id === swarmId);
        if (ev.type === 'swarm_started') {
          this.upsertSwarm({
            swarm: ev.swarm,
            members: ev.members || [],
            budget: ev.budget,
            edges: entry?.edges || [],
            board: entry?.board || [],
            pendingRestores: entry?.pendingRestores || [],
            coordinatorSessionId: ev.coordinatorSessionId,
            filePath: entry?.filePath || '',
          });
          this.scheduleNotify();
          return true;
        }
        if (!entry) return false;

        if (ev.type === 'swarm_member_state') {
          if (!this.patchSwarmMember(swarmId, ev.member)) return false;
        } else if (ev.type === 'swarm_board_posted') {
          const seen = new Set(entry.board.map((post) => post.seq));
          const added = [ev.message, ...(ev.breakerMessages || [])].filter(
            (post) => post && !seen.has(post.seq),
          );
          this.patchSwarm(swarmId, {
            board: [...entry.board, ...added],
            swarm: { ...entry.swarm, boardHeadSeq: ev.boardHeadSeq ?? entry.swarm.boardHeadSeq },
          });
        } else if (ev.type === 'swarm_budget') {
          this.patchSwarm(swarmId, {
            budget: ev.budget,
            swarm: { ...entry.swarm, status: ev.status, attentionReason: ev.attentionReason },
          });
        } else if (ev.type === 'swarm_restores') {
          this.patchSwarm(swarmId, { pendingRestores: ev.pendingRestores || [] });
        } else if (ev.type === 'swarm_warning') {
          const list = this.swarmWarnings.get(swarmId) || [];
          this.swarmWarnings.set(swarmId, [...list, ev.message].slice(-3));
        } else if (ev.type === 'swarm_shutdown') {
          this.swarms = this.swarms.filter((item) => item.swarm.id !== swarmId);
          this.swarmWarnings.delete(swarmId);
        }
        this.scheduleNotify();
        return true;
      },

      async refreshSkills(scope = 'global', projectDir = '') {
        try {
          const params = new URLSearchParams({ scope });
          if (projectDir) params.set('projectDir', projectDir);
          this.skillsReport = await apiJson<AmSkillSyncInspectionReport>(
            `/agent-mesh/api/skills/status?${params.toString()}`,
          );
          this.notify();
        } catch (error) {
          this.reportError(error, '读取 Skill 状态失败');
        }
      },

      async probeAdapter(adapterId, cwd = '') {
        if (this.probingIds.has(adapterId)) return null;
        this.probingIds.add(adapterId);
        this.notify();
        try {
          const report = await apiJson<AmProbeReport>(
            `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`,
            {
              method: 'POST',
              body: JSON.stringify(cwd ? { cwd } : {}),
            },
          );
          await this.refreshState();
          return report;
        } catch (error) {
          this.reportError(error, '探测失败');
          return null;
        } finally {
          this.probingIds.delete(adapterId);
          this.notify();
        }
      },

      ensureProbed(adapterId) {
        if (!adapterId) return;
        const adapter = this.adapters.find((a) => a.id === adapterId);
        if (!adapter || !adapter.found || !adapter.enabled) return;
        if (adapter.capabilities || this.autoProbedOnce.has(adapterId)) return;
        this.autoProbedOnce.add(adapterId);
        void this.probeAdapter(adapterId);
      },

      connectSse() {
        if (typeof EventSource === 'undefined' || this.es) return;
        const es = new EventSource('/agent-mesh/api/events?lite=1');
        this.es = es;
        this.sseState = 'connecting';
        es.onopen = () => {
          this.sseState = 'open';
          if (this.lastError === SSE_DOWN_TEXT) this.setError('');
          this.scheduleNotify();
        };
        es.onerror = () => {
          this.sseState = 'error';
          this.setError(SSE_DOWN_TEXT);
        };
        es.onmessage = (msg) => {
          let ev: AmServerEvent;
          try {
            ev = JSON.parse(msg.data) as AmServerEvent;
          } catch (error) {
            this.reportError(error, '收到无法解析的实时事件');
            return;
          }
          try {
            if (ev.type === 'snapshot') {
              const hasInlineSwarms =
                Array.isArray(ev.swarms) &&
                (ev.swarms.length === 0 || Array.isArray(ev.swarms[0]?.board));
              if (hasInlineSwarms) {
                this.swarms = ev.swarms as SwarmDetailView[];
              }
              this.applySnapshot(ev as AmStateSnapshot);
              if (!hasInlineSwarms) void this.refreshSwarms();
              return;
            }
            if (ev.type === 'capabilities_updated' && ev.adapterId && ev.capabilities) {
              this.adapters = this.adapters.map((a) =>
                a.id === ev.adapterId ? { ...a, capabilities: ev.capabilities } : a,
              );
              this.scheduleNotify();
              return;
            }
            if (ev.type === 'bindings_updated') {
              this.applySnapshot({ bindings: ev.bindings || {} });
              return;
            }
            if (ev.type === 'approval_requested') {
              if (!this.pendingApprovals.some((a) => a.id === ev.approval!.id)) {
                this.pendingApprovals = [...this.pendingApprovals, ev.approval!];
                this.scheduleNotify();
              }
              return;
            }
            if (ev.type === 'approval_resolved') {
              this.pendingApprovals = this.pendingApprovals.filter(
                (a) => a.id !== ev.approvalId,
              );
              this.scheduleNotify();
              return;
            }
            if (ev.type === 'turn_event') {
              this.appendTurnEvent(ev.sessionId as string, ev.event as AmTurnEvent);
              return;
            }
            if (typeof ev.type === 'string' && ev.type.startsWith('swarm_')) {
              if (!this.applySwarmEvent(ev as unknown as AmSwarmEvent)) void this.refreshSwarms();
              return;
            }
            if (
              ev.type === 'session_status' ||
              ev.type === 'session_closed' ||
              ev.type === 'session_spawned'
            ) {
              if (ev.view && this.mergeSessionView(ev.view)) {
                if (ev.type === 'session_closed') {
                  this.activityBySession.delete(ev.view.session.id);
                  this.clearBoundSession(ev.view.session.id);
                }
                this.syncSessionDerived();
                this.scheduleNotify();
                return;
              }
              if (ev.type === 'session_spawned') {
                void this.refreshState();
                return;
              }
              const status = ev.type === 'session_closed' ? 'closed' : ev.status;
              if (ev.type === 'session_closed' && ev.sessionId) {
                this.activityBySession.delete(ev.sessionId);
                this.clearBoundSession(ev.sessionId);
              }
              if (this.patchSession(ev.sessionId, { status })) this.scheduleNotify();
              else void this.refreshState();
              return;
            }
            if (ev.type === 'config_updated' && ev.settings) {
              this.settings = ev.settings;
              this.scheduleNotify();
              return;
            }
            if (ev.type === 'session_merged' || ev.type === 'config_updated') {
              void this.refreshState();
            }
          } catch (error) {
            this.reportError(error, '处理实时事件失败');
          }
        };
      },

      findPairByBoundSession(acpSessionId) {
        for (const [pair, sid] of this.boundSessionByPair.entries()) {
          if (sid === acpSessionId) return pair;
        }
        return null;
      },

      clearBoundSession(acpSessionId) {
        if (!acpSessionId) return;
        for (const [pair, sid] of [...this.boundSessionByPair.entries()]) {
          if (sid === acpSessionId) this.boundSessionByPair.delete(pair);
        }
      },

      findDshSessionByAcpSession(acpSessionId) {
        if (!acpSessionId) return '';
        for (const [dshId, binding] of Object.entries(this.bindings)) {
          if (binding?.acpSessionId === acpSessionId) return dshId;
        }
        const pair = this.findPairByBoundSession(acpSessionId);
        if (pair) {
          const splitAt = pair.lastIndexOf(':');
          if (splitAt > 0) return pair.slice(0, splitAt);
        }
        return '';
      },

      appendMessage(pair, item) {
        const list = this.messagesByPair.get(pair) || [];
        const last = list[list.length - 1];
        if (
          last &&
          (item.role === 'assistant' || item.role === 'thought') &&
          last.role === item.role &&
          last.streaming
        ) {
          const updated = [...list.slice(0, -1), { ...last, text: last.text + item.text }];
          this.messagesByPair.set(pair, updated);
        } else {
          const next = [
            ...list,
            { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...item },
          ];
          if (next.length > 150) next.splice(0, next.length - 150);
          this.messagesByPair.set(pair, next);
        }
        this.scheduleNotify();
      },

      /** Latest tool call and plan per session, including sessions no DSH conversation is bound to. */
      trackActivity(sessionId, te) {
        if (!sessionId || !te) return;
        const prev = this.activityBySession.get(sessionId) || {};
        let next: AmSessionActivity | null = null;
        if (te.type === 'tool_call' || te.type === 'tool_update') {
          next = {
            ...prev,
            lastTool: {
              id: te.toolCallId,
              title: te.title || prev.lastTool?.title || '',
              status: te.status || prev.lastTool?.status || '',
            },
          };
        } else if (te.type === 'plan') {
          next = { ...prev, plan: te.entries || [] };
        } else if (te.type === 'plan_cleared') {
          next = { ...prev, plan: null };
        }
        if (!next) return;
        this.activityBySession.set(sessionId, next);
        this.scheduleNotify();
      },

      appendTurnEvent(acpSessionId, te) {
        this.trackActivity(acpSessionId, te);
        this.appendSessionFeed(acpSessionId, te);
        const pair = this.findPairByBoundSession(acpSessionId);
        if (!pair || !te) return;
        if (te.type === 'thought_delta') {
          this.appendMessage(pair, { role: 'thought', text: te.text, streaming: true });
        } else if (te.type === 'text_delta') {
          this.appendMessage(pair, { role: 'assistant', text: te.text, streaming: true });
        } else if (te.type === 'tool_call') {
          this.appendMessage(pair, {
            role: 'tool',
            text: te.title as string,
            toolCallId: te.toolCallId,
            status: te.status,
            kind: te.kind,
            ...(te.content ? { content: te.content } : {}),
          });
        } else if (te.type === 'tool_update') {
          const list = this.messagesByPair.get(pair) || [];
          const index = list.findIndex((m) => m.role === 'tool' && m.toolCallId === te.toolCallId);
          if (index >= 0) {
            const next = [...list];
            next[index] = {
              ...next[index],
              ...(te.title ? { text: te.title } : {}),
              ...(te.status ? { status: te.status } : {}),
              ...(te.content ? { content: te.content } : {}),
            };
            this.messagesByPair.set(pair, next);
            this.scheduleNotify();
          }
        } else if (te.type === 'permission_requested') {
          this.appendMessage(pair, { role: 'tool', text: `等待授权：${te.title}`, status: 'pending' });
        } else if (te.type === 'commands_update') {
          this.commandsByPair.set(pair, te.commands || []);
          this.scheduleNotify();
        } else if (te.type === 'usage') {
          this.usageByPair.set(pair, {
            used: te.used,
            size: te.size,
            cost: te.cost ?? null,
            updatedAt: new Date().toISOString(),
          });
          this.scheduleNotify();
        } else if (te.type === 'plan') {
          this.planByPair.set(pair, te.entries || []);
          this.scheduleNotify();
        } else if (te.type === 'plan_cleared') {
          this.planByPair.delete(pair);
          this.scheduleNotify();
        } else if (te.type === 'notice') {
          const list = this.noticesByPair.get(pair) || [];
          this.noticesByPair.set(pair, [
            ...list,
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              severity: te.severity,
              title: te.title,
              description: te.description,
            },
          ]);
          this.scheduleNotify();
        } else if (te.type === 'config_update') {
          void this.refreshState();
        }
      },

      targetFor(sessionId) {
        return this.targetBySession.get(sessionId) || 'dsh';
      },

      isExternal(sessionId) {
        return this.targetBySession.has(sessionId);
      },

      externalIds() {
        const ids = [];
        for (const [id, adapterId] of this.targetBySession.entries()) {
          if (adapterId) ids.push(id);
        }
        return ids;
      },

      messageCount(sessionId) {
        let total = 0;
        for (const [pair, list] of this.messagesByPair.entries()) {
          if (pair.startsWith(`${sessionId}:`)) total += list.length;
        }
        return total;
      },

      getWorkspaceMode(key) {
        return (
          this.workspaceModeByKey.get(key) ||
          this.bindings[key]?.workspaceMode ||
          this.settings?.defaultWorkspaceMode ||
          'inherit'
        );
      },

      setWorkspaceMode(key, mode) {
        this.workspaceModeByKey.set(key, mode);
        this.notify();
      },

      async setTarget(sessionId, adapterId, options = {}) {
        if (!sessionId || sessionId === '__hero__') return;
        if (adapterId === 'dsh' && !options.takeover) {
          const binding = this.bindings[sessionId];
          const boundIds = collectAcpSessionsForDsh(sessionId);
          this.targetBySession.delete(sessionId);
          clearBoundPairsForDsh(sessionId);
          syncTakeover();
          this.notify();
          for (const acpId of boundIds) {
            const view = this.sessions.find((v) => v.session?.id === acpId);
            if (!this.sessionsLoaded || (view && view.session?.status !== 'closed')) {
              await closeAcpSessionSafe(acpId, {
                worktree: Boolean(view?.worktree) || binding?.workspaceMode === 'worktree',
              }).catch((error) => this.reportError(error, '关闭会话失败'));
            }
          }
          try {
            await deleteBinding(sessionId);
          } catch (error) {
            this.reportError(error, '解除绑定失败');
          }
          if (this.sseState !== 'open') await this.refreshState();
          return;
        }
        markDshSessionTouched(sessionId);
        const cwd = resolveSessionCwd(appCtx, sessionId);
        this.targetBySession.set(sessionId, adapterId);
        syncTakeover();
        this.notify();
        this.prewarmAgent(adapterId, cwd);
        await persistBinding(sessionId, adapterId, {
          title: displayAdapterName(adapterId),
          cwd,
          workspaceMode: this.getWorkspaceMode(sessionId),
        });
        if (this.messageCount(sessionId) === 0) {
          await renameDshSession(sessionId, displayAdapterName(adapterId));
        }
        if (this.sseState !== 'open') await this.refreshState();
      },
    };

    function shallowEqual(a: unknown, b: unknown): boolean {
      if (Object.is(a, b)) return true;
      if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i += 1) {
          if (!Object.is(a[i], b[i])) return false;
        }
        return true;
      }
      return false;
    }

    function useMeshStore<T = MeshStore>(selector?: (state: MeshStore) => T): T {
      const [, setTick] = React.useState(0);
      const selRef = React.useRef<((state: MeshStore) => T) | null>(null);
      const prevRef = React.useRef<unknown>(null);
      selRef.current = selector || null;
      const current = typeof selector === 'function' ? selector(store) : (store as unknown as T);
      prevRef.current = current;
      React.useEffect(
        () =>
          store.subscribe(() => {
            if (typeof selRef.current === 'function') {
              const next = selRef.current(store);
              if (shallowEqual(prevRef.current, next)) return;
              prevRef.current = next;
            }
            setTick((n) => n + 1);
          }),
        [],
      );
      return current;
    }

    function resolveSessionCwd(ctx: AmHostContext | null, sessionId?: string): string {
      try {
        const sessionsSvc = ctx?.get?.('sessions');
        const snap = sessionsSvc?.list?.getSnapshot?.();
        const targetId = sessionId || snap?.current;
        if (targetId && snap?.byId?.[targetId]?.cwd) {
          return snap.byId[targetId].cwd;
        }
        const wsSvc = ctx?.get?.('workspaces');
        const wsSnap = wsSvc?.list?.getSnapshot?.();
        if (targetId && Array.isArray(wsSnap?.items)) {
          const hit = wsSnap.items.find(
            (w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(targetId),
          );
          if (hit?.path) return hit.path;
        }
        if (Array.isArray(wsSnap?.items) && wsSnap.items[0]?.path) {
          return wsSnap.items[0].path;
        }
      } catch (error) {
        console.warn('[agent-mesh] could not resolve session cwd:', error);
      }
      return store.settings?.defaultCwd || '';
    }

    const NEW_DSH_SESSION_GRACE_MS = 10_000;

    function markDshSessionTouched(dshSessionId?: string): void {
      if (!dshSessionId || dshSessionId === '__hero__') return;
      store.recentlyCreatedDshIds.set(dshSessionId, Date.now());
    }

    function isRecentlyCreatedDshSession(dshSessionId: string): boolean {
      const ts = store.recentlyCreatedDshIds.get(dshSessionId);
      if (!ts) return false;
      if (Date.now() - ts > NEW_DSH_SESSION_GRACE_MS) {
        store.recentlyCreatedDshIds.delete(dshSessionId);
        return false;
      }
      return true;
    }

    function getArchivedDshSessionIds(): Set<string> {
      try {
        const ids = getWorkspacesService()?.list?.getSnapshot?.()?.archivedSessionIds;
        if (Array.isArray(ids) && ids.length > 0) return new Set(ids);
      } catch (error) {
        console.warn('[agent-mesh] could not read archived sessions:', error);
      }
      return new Set<string>();
    }

    function isDshSessionArchived(
      dshSessionId: string | undefined,
      listSnap?: AmSessionsSnapshot | null,
      archivedIds?: Set<string>,
    ): boolean {
      if (!dshSessionId) return false;
      const set = archivedIds || getArchivedDshSessionIds();
      if (set.has(dshSessionId)) return true;
      const row = listSnap?.byId?.[dshSessionId];
      return Boolean(row && (row.archived || row.archivedAt));
    }

    function isDshSessionOpenable(
      dshSessionId: string | undefined,
      listSnap?: AmSessionsSnapshot | null,
      archivedIds?: Set<string>,
    ): boolean {
      if (!dshSessionId || dshSessionId === '__hero__') return false;
      const snap = listSnap || getSessionsService()?.list?.getSnapshot?.();
      if (isDshSessionArchived(dshSessionId, snap, archivedIds)) return false;
      if (snap && snap.phase === 'ready') {
        return Boolean(snap.byId?.[dshSessionId]);
      }
      return true;
    }

    function collectAcpSessionsForDsh(dshSessionId: string): string[] {
      const ids = new Set<string>();
      const binding = store.bindings[dshSessionId];
      if (binding?.acpSessionId) ids.add(binding.acpSessionId);
      const prefix = `${dshSessionId}:`;
      for (const [pair, acpId] of store.boundSessionByPair.entries()) {
        if (pair.startsWith(prefix) && acpId) ids.add(acpId);
      }
      return [...ids];
    }

    function clearBoundPairsForDsh(dshSessionId: string): void {
      const prefix = `${dshSessionId}:`;
      for (const pair of [...store.boundSessionByPair.keys()]) {
        if (pair.startsWith(prefix)) store.boundSessionByPair.delete(pair);
      }
    }

    async function clearBindingAcpSession(
      dshSessionId: string,
      binding: SessionBindingRecord,
    ): Promise<void> {
      if (!dshSessionId || !binding?.adapterId || !binding.acpSessionId) return;
      if (store.clearingBindingIds.has(dshSessionId)) return;
      store.clearingBindingIds.add(dshSessionId);
      try {
        await apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
          method: 'POST',
          body: JSON.stringify({
            adapterId: binding.adapterId,
            acpSessionId: '',
          }),
        });
        if (store.bindings[dshSessionId]) {
          const next = { ...store.bindings[dshSessionId] };
          delete next.acpSessionId;
          store.bindings = { ...store.bindings, [dshSessionId]: next };
        }
      } catch (error) {
        store.reportError(error, '更新已归档会话绑定失败');
      } finally {
        store.clearingBindingIds.delete(dshSessionId);
      }
    }

    async function closeAcpSessionSafe(
      acpSessionId: string,
      options: { worktree?: boolean } = {},
    ): Promise<void> {
      if (!acpSessionId || store.closingSessionIds.has(acpSessionId)) return;
      store.closingSessionIds.add(acpSessionId);
      try {
        const dependentSwarms = store.swarms.filter(
          (entry) => entry?.coordinatorSessionId === acpSessionId && entry?.swarm?.id,
        );
        for (const entry of dependentSwarms) {
          const swarmId = entry.swarm.id;
          if (store.closingSwarmIds.has(swarmId)) continue;
          store.closingSwarmIds.add(swarmId);
          try {
            await store.swarmAction(swarmId, '/shutdown', {});
            store.swarms = store.swarms.filter((item) => item.swarm.id !== swarmId);
          } catch (error) {
            console.warn('[agent-mesh] shutdown dependent swarm failed:', error);
          } finally {
            store.closingSwarmIds.delete(swarmId);
          }
        }
        await closeAcpSession(acpSessionId, options);
        store.clearBoundSession(acpSessionId);
        store.activityBySession.delete(acpSessionId);
        store.patchSession(acpSessionId, { status: 'closed' });
        store.notify();
      } finally {
        store.closingSessionIds.delete(acpSessionId);
      }
    }

    function pruneDeadBindings(): void {
      const sessions = getSessionsService();
      const snap = sessions?.list?.getSnapshot?.();
      const archivedIds = getArchivedDshSessionIds();
      const ready = Boolean(snap && snap.phase === 'ready');
      if (!ready && archivedIds.size === 0) return;

      const byId: Record<string, AmSessionListRow> = snap?.byId || {};
      const candidateIds = new Set([
        ...store.externalIds(),
        ...Object.keys(store.bindings || {}),
      ]);
      let changed = false;

      for (const id of candidateIds) {
        if (!id || id === '__hero__') continue;
        const binding = store.bindings[id];
        const acpIds = collectAcpSessionsForDsh(id);

        // 1. Archived DSH session: keep binding metadata for unarchive, but shut down live ACP processes & swarms.
        if (isDshSessionArchived(id, snap, archivedIds)) {
          store.nudgedIds.delete(id);
          const liveIds = acpIds.filter((acpId) => {
            if (!store.sessionsLoaded) return true;
            const view = store.sessions.find((v) => v.session?.id === acpId);
            return Boolean(view && view.session?.status !== 'closed');
          });
          if (liveIds.length > 0 || binding?.acpSessionId) {
            clearBoundPairsForDsh(id);
            changed = true;
            for (const acpId of liveIds) {
              void closeAcpSessionSafe(acpId, { worktree: false }).catch((error) =>
                store.reportError(error, '清理已归档会话失败'),
              );
            }
            if (binding?.acpSessionId) {
              void clearBindingAcpSession(id, binding);
            }
          }
          continue;
        }

        if (!ready) continue;

        if (byId[id]) {
          store.seenInList.add(id);
          store.recentlyCreatedDshIds.delete(id);
          continue;
        }

        // 2. Deleted DSH session: absent from ready list (skip brand-new sessions still registering with DSH).
        if (!store.seenInList.has(id) && isRecentlyCreatedDshSession(id)) continue;

        store.seenInList.delete(id);
        store.recentlyCreatedDshIds.delete(id);
        store.nudgedIds.delete(id);
        store.targetBySession.delete(id);
        clearBoundPairsForDsh(id);
        changed = true;

        for (const acpId of acpIds) {
          const view = store.sessions.find((v) => v.session?.id === acpId);
          if (!store.sessionsLoaded || (view && view.session?.status !== 'closed')) {
            void closeAcpSessionSafe(acpId, {
              worktree: Boolean(view?.worktree) || binding?.workspaceMode === 'worktree',
            }).catch((error) => store.reportError(error, '清理已删除会话失败'));
          }
        }
        if (binding && !store.deletingBindingIds.has(id)) {
          store.deletingBindingIds.add(id);
          void deleteBinding(id)
            .catch((error) => store.reportError(error, '解除绑定失败'))
            .finally(() => store.deletingBindingIds.delete(id));
        }
      }

      if (changed) {
        syncTakeover();
        store.scheduleNotify();
      }
    }

    function keepRowsVisible(): void {
      const sessions = getSessionsService();
      if (!sessions?.handleSessionStatus) {
        if (!warnedMissingStatus) {
          warnedMissingStatus = true;
          console.warn('[agent-mesh] sessions.handleSessionStatus unavailable; bound rows stay hidden');
        }
        return;
      }
      const snap = sessions.list?.getSnapshot?.();
      const byId: Record<string, AmSessionListRow> = snap?.byId || {};
      const archivedIds = getArchivedDshSessionIds();
      for (const id of store.externalIds()) {
        if (store.nudgedIds.has(id)) continue;
        if (isDshSessionArchived(id, snap, archivedIds)) continue;
        const row = byId[id];
        if (!row) continue;
        store.nudgedIds.add(id);
        try {
          // Engagement (not a running turn): mark the row as a real conversation, then clear running.
          sessions.handleSessionStatus(id, true);
          sessions.handleSessionStatus(id, false);
        } catch (error) {
          console.warn('[agent-mesh] could not mark bound session row:', error);
        }
        const bindingTitle = store.bindings[id]?.title;
        if (bindingTitle && !row.title) void renameDshSession(id, bindingTitle);
      }
    }

    /** Re-elect the composer takeover whenever the set of externally bound sessions changes. */
    function syncTakeover(): void {
      const ids = store.externalIds();
      const signature = ids.slice().sort().join('|');
      if (signature === takeoverSignature) return;
      takeoverSignature = signature;
      takeoverDispose?.();
      takeoverDispose = null;
      if (ids.length === 0 || !appCtx?.slots?.register) return;
      takeoverDispose = appCtx.slots.register(
        {
          name: 'conversation.composer',
          select: (owner) =>
            owner && owner.sessionId && store.isExternal(owner.sessionId)
              ? { sessionId: owner.sessionId }
              : null,
        },
        MeshConversation,
      );
    }

    async function renameDshSession(sessionId: string, title: string): Promise<void> {
      const sessions = appCtx?.get?.('sessions');
      if (!sessions || !title) return;
      try {
        if (sessions.using) {
          await sessions.using(sessionId, { source: 'agent-mesh' }, (reference) =>
            reference.binding.session.rename!(title),
          );
          return;
        }
        const binding = sessions.binding?.(sessionId);
        await binding?.session?.rename?.(title);
      } catch (error) {
        console.warn('[agent-mesh] rename failed:', error);
      }
    }

    function openDshSession(
      sessionId: string,
      options: { adapterId?: string; acpSessionId?: string } = {},
    ): boolean {
      if (!sessionId) return false;
      try {
        if (options.adapterId) {
          store.targetBySession.set(sessionId, options.adapterId);
          if (options.acpSessionId) {
            store.boundSessionByPair.set(`${sessionId}:${options.adapterId}`, options.acpSessionId);
          }
          syncTakeover();
          store.notify();
        }
        const uiWorkspace = getUiWorkspaceService();
        const layout = getLayoutService();
        let opened = false;
        if (typeof uiWorkspace?.openSession === 'function') {
          uiWorkspace.openSession(sessionId);
          opened = true;
        } else {
          const sessions = getSessionsService();
          if (typeof sessions?.openSession === 'function') {
            sessions.openSession(sessionId);
            opened = true;
          } else if (typeof sessions?.select === 'function') {
            sessions.select(sessionId);
            opened = true;
          }
        }
        if (typeof layout?.selectPanel === 'function') {
          layout.selectPanel(null);
        }
        if (!opened) {
          store.setError('无法打开关联对话：未检测到 DSH 工作区导航服务。');
          return false;
        }
        if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') {
          requestAnimationFrame(() => {
            const input = document.querySelector<HTMLElement>('.am-mesh .am-editor, .am-mesh .am-textarea');
            input?.focus?.();
          });
        }
        return true;
      } catch (error) {
        console.warn('[agent-mesh] open session failed:', error);
        store.reportError(error, '打开关联对话失败');
        return false;
      }
    }

    async function createDshSession(cwd?: string): Promise<string | null> {
      const sessions = appCtx?.get?.('sessions');
      if (!sessions?.create) return null;
      const workspaces = appCtx?.get?.('workspaces')?.list?.getSnapshot?.();
      const match = Array.isArray(workspaces?.items)
        ? workspaces.items.find((w) => w.path && cwd && w.path.toLowerCase() === cwd.toLowerCase())
        : undefined;
      const created = match?.workspaceId
        ? await sessions.create({ workspaceId: match.workspaceId })
        : await sessions.create(cwd ? { cwd } : {});
      if (typeof created === 'string' && created) markDshSessionTouched(created);
      return created as string | null;
    }

    async function persistBinding(
      dshSessionId: string,
      adapterId: string,
      extra?: AmBindingExtra,
    ): Promise<void> {
      if (!dshSessionId || dshSessionId === '__hero__') return;
      const pair = `${dshSessionId}:${adapterId}`;
      const msgs = (store.messagesByPair.get(pair) || []).map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
      }));
      try {
        await apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
          method: 'POST',
          body: JSON.stringify({
            adapterId,
            messages: msgs,
            ...extra,
          }),
        });
      } catch (error) {
        store.reportError(error, '保存会话绑定失败');
      }
    }

    async function startConversation(options: AmStartConversationOptions): Promise<string | null> {
      const { adapterId, baseSessionId, workspaceMode, workspaceId } = options;
      let cwd = options.cwd || '';
      let sessionId: string | null = null;
      try {
        if (workspaceId) {
          const items = appCtx?.get?.('workspaces')?.list?.getSnapshot?.()?.items || [];
          const workspace = items.find((w) => w.workspaceId === workspaceId);
          cwd = workspace?.path || cwd;
          sessionId = (await appCtx!.get!('sessions')!.create!({ workspaceId })) as string | null;
        } else {
          cwd = resolveSessionCwd(appCtx, baseSessionId);
          sessionId = await createDshSession(cwd);
        }
      } catch (error) {
        console.warn('[agent-mesh] create session failed:', error);
      }
      if (!sessionId) return null;
      const mode = workspaceMode || store.settings?.defaultWorkspaceMode || 'inherit';
      store.workspaceModeByKey.set(sessionId, mode);
      store.targetBySession.set(sessionId, adapterId);
      syncTakeover();
      store.notify();
      openDshSession(sessionId);
      if (mode === 'inherit') store.prewarmAgent(adapterId, cwd);
      await persistBinding(sessionId, adapterId, {
        title: displayAdapterName(adapterId),
        cwd,
        workspaceMode: mode,
      });
      await renameDshSession(sessionId, displayAdapterName(adapterId));
      if (store.sseState !== 'open') await store.refreshState();
      return sessionId;
    }

    async function sendToExternalAgent(opts: AmSendOptions): Promise<boolean> {
      const { sessionKey, adapterId, prompt, cwd, content, attachments } = opts;
      const pair = `${sessionKey}:${adapterId}`;
      const rawBoundSessionId = store.boundSessionByPair.get(pair);
      const rawBoundView = rawBoundSessionId
        ? store.sessions.find((v) => v.session?.id === rawBoundSessionId)
        : null;
      const boundSessionId =
        rawBoundSessionId && rawBoundView?.session?.status === 'closed'
          ? undefined
          : rawBoundSessionId;
      const wsMode = store.getWorkspaceMode(sessionKey);
      const adapter = store.adapters.find((a) => a.id === adapterId);
      const modelId = store.selectedModelByPair.get(pair) || adapter?.defaultModelId;
      const reasoningEffort =
        store.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort;
      const modeId = store.selectedModeByPair.get(pair) || adapter?.defaultModeId;
      const permissionPolicy =
        store.selectedPermissionByPair.get(pair) ||
        adapter?.permissionPolicy ||
        store.settings?.defaultPermissionPolicy;

      if (store.busyPairs.has(pair)) return false;
      store.busyPairs.add(pair);
      store.appendMessage(pair, {
        role: 'user',
        text: prompt,
        ...(attachments && attachments.length ? { attachments } : {}),
      });

      const firstTitle = prompt.replace(/\s+/g, ' ').trim().slice(0, 28) || displayAdapterName(adapterId);
      const startedAt = Date.now();
      let replyChars = 0;

      try {
        const data = await apiJson<AmAskResponse>('/agent-mesh/api/ask', {
          method: 'POST',
          body: JSON.stringify({
            adapterId,
            prompt,
            ...(content && content.length ? { content } : {}),
            cwd: cwd || undefined,
            sessionId: boundSessionId || undefined,
            workspaceMode: boundSessionId ? undefined : wsMode,
            modelId: modelId || undefined,
            reasoningEffort: reasoningEffort || undefined,
            modeId: modeId || undefined,
            permissionPolicy: permissionPolicy || undefined,
          }),
        });

        if (data.sessionId) {
          store.boundSessionByPair.set(pair, data.sessionId);
        }
        if (data.turn?.usage) {
          store.tokenTotalsByPair.set(pair, data.turn.usage);
        }

        const list = store.messagesByPair.get(pair) || [];
        const hasStreamedReply = list.some((m) => m.role === 'assistant' && m.streaming);
        store.messagesByPair.set(
          pair,
          list.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
        );
        if (!hasStreamedReply && data.turn?.text) {
          store.appendMessage(pair, { role: 'assistant', text: data.turn.text });
        }
        replyChars = (data.turn?.text || '').length;

        const existingTitle = store.bindings[sessionKey]?.title;
        const isFirstTurn = (store.messagesByPair.get(pair) || []).filter((m) => m.role === 'user').length <= 1;
        const title = isFirstTurn ? firstTitle : existingTitle || firstTitle;
        await persistBinding(sessionKey, adapterId, {
          acpSessionId: data.sessionId,
          title,
          cwd: data.cwd || cwd || '',
          workspaceMode: data.workspaceMode || wsMode,
          modelId,
          reasoningEffort,
          modeId,
          permissionPolicy,
        });
        if (isFirstTurn) await renameDshSession(sessionKey, title);

        if (store.sseState !== 'open') await store.refreshState();
      } catch (err) {
        store.appendMessage(pair, {
          role: 'error',
          text: describeError(err, '发送失败'),
        });
      } finally {
        store.busyPairs.delete(pair);
        const prev = store.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
        store.bumpStats(pair, {
          turns: prev.turns + 1,
          sentChars: prev.sentChars + prompt.length,
          recvChars: prev.recvChars + replyChars,
          lastMs: Date.now() - startedAt,
        });
        void flushQueue(sessionKey, adapterId, cwd);
      }
      return true;
    }

    async function flushQueue(sessionKey: string, adapterId: string, cwd: string): Promise<void> {
      const pair = `${sessionKey}:${adapterId}`;
      if (store.busyPairs.has(pair)) return;
      const queue = store.queueByPair.get(pair) || [];
      if (queue.length === 0) return;
      const [next, ...rest] = queue;
      store.queueByPair.set(pair, rest);
      store.notify();
      await sendToExternalAgent({
        sessionKey,
        adapterId,
        prompt: next.text,
        content: next.content,
        attachments: next.attachments,
        cwd,
      });
    }

    async function steerQueuedItem(opts: AmSteerOptions): Promise<void> {
      const { sessionKey, adapterId, cwd, itemId } = opts;
      const pair = `${sessionKey}:${adapterId}`;
      const queue = store.queueByPair.get(pair) || [];
      const item = queue.find((entry) => entry.id === itemId);
      if (!item) return;
      store.queueByPair.set(
        pair,
        queue.filter((entry) => entry.id !== itemId),
      );
      store.notify();

      const rawBoundSessionId = store.boundSessionByPair.get(pair);
      const rawBoundView = rawBoundSessionId
        ? store.sessions.find((v) => v.session?.id === rawBoundSessionId)
        : null;
      const boundSessionId =
        rawBoundSessionId && rawBoundView?.session?.status === 'closed'
          ? undefined
          : rawBoundSessionId;
      if (boundSessionId) {
        try {
          await cancelSession(boundSessionId);
        } catch (error) {
          store.reportError(error, '中断当前回合失败');
        }
      }
      for (let attempt = 0; attempt < 40 && store.busyPairs.has(pair); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      if (store.busyPairs.has(pair)) {
        store.queueByPair.set(pair, [item, ...(store.queueByPair.get(pair) || [])]);
        store.notify();
        return;
      }
      await sendToExternalAgent({
        sessionKey,
        adapterId,
        prompt: item.text,
        content: item.content,
        attachments: item.attachments,
        cwd,
      });
    }

    /** Small markdown subset with 512-entry LRU parse cache and one-click code copy. */
    const MARKDOWN_CACHE_MAX = 512;
    const markdownBlocksCache = new Map<string, AmMarkdownBlock[]>();

    function tokenizeInline(text: string): Array<string | AmInlineToken> {
      const tokens: Array<string | AmInlineToken> = [];
      const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
      let last = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) tokens.push(text.slice(last, match.index));
        const token = match[0];
        if (token.startsWith('`')) {
          tokens.push({ t: 'code', v: token.slice(1, -1) });
        } else if (token.startsWith('**')) {
          tokens.push({ t: 'bold', v: token.slice(2, -2) });
        } else {
          const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token)!;
          tokens.push({ t: 'link', v: link[1], href: link[2] });
        }
        last = match.index + token.length;
      }
      if (last < text.length) tokens.push(text.slice(last));
      return tokens;
    }

    function parseMarkdownBlocks(rawText: string): AmMarkdownBlock[] {
      const key = String(rawText || '');
      const hit = markdownBlocksCache.get(key);
      if (hit) {
        markdownBlocksCache.delete(key);
        markdownBlocksCache.set(key, hit);
        return hit;
      }
      const parsed: AmMarkdownBlock[] = [];
      const lines = key.split('\n');
      let buffer: string[] = [];
      let fence: string | null = null;
      let fenceLines: string[] = [];
      const flushParagraph = (keyPrefix: string): void => {
        if (buffer.length === 0) return;
        const paragraphs = buffer.join('\n').split(/\n{2,}/);
        for (const [pIndex, para] of paragraphs.entries()) {
          const pieces = para.split('\n');
          parsed.push({
            type: 'para',
            key: `${keyPrefix}-p${pIndex}`,
            lines: pieces.map((piece) => tokenizeInline(piece)),
          });
        }
        buffer = [];
      };
      for (const [lineIndex, line] of lines.entries()) {
        const fenceMatch = /^\s*```(\w*)\s*$/.exec(line);
        if (fenceMatch) {
          if (fence === null) {
            flushParagraph(`b${lineIndex}`);
            fence = fenceMatch[1] || '';
            fenceLines = [];
          } else {
            parsed.push({ type: 'code', key: `code-${lineIndex}`, code: fenceLines.join('\n') });
            fence = null;
            fenceLines = [];
          }
          continue;
        }
        if (fence !== null) {
          fenceLines.push(line);
          continue;
        }
        buffer.push(line);
      }
      if (fence !== null) {
        parsed.push({ type: 'code', key: 'code-open', code: fenceLines.join('\n') });
      }
      flushParagraph('tail');
      markdownBlocksCache.set(key, parsed);
      if (markdownBlocksCache.size > MARKDOWN_CACHE_MAX) {
        const oldest = markdownBlocksCache.keys().next();
        if (!oldest.done) markdownBlocksCache.delete(oldest.value);
      }
      return parsed;
    }

    function renderTokens(tokens: Array<string | AmInlineToken>, keyPrefix: string): AmNode[] {
      return tokens.map((tok, index) => {
        if (typeof tok === 'string') return tok;
        if (tok.t === 'code') return h('code', { key: `${keyPrefix}-${index}` }, tok.v);
        if (tok.t === 'bold') return h('strong', { key: `${keyPrefix}-${index}` }, tok.v);
        return h(
          'a',
          { key: `${keyPrefix}-${index}`, href: tok.href, target: '_blank', rel: 'noreferrer' },
          tok.v,
        );
      });
    }

    function CopyCodeButton(props: { code: string }) {
      const [copied, setCopied] = React.useState(false);
      const copy = () => {
        try {
          navigator?.clipboard?.writeText?.(props.code);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch {
          // Clipboard may be unavailable in headless contexts.
        }
      };
      return h(
        'button',
        { type: 'button', className: 'am-code-copy', title: '复制代码', onClick: copy },
        copied ? '已复制' : '复制',
      );
    }

    const Markdown = memoComponent(function Markdown(props: { text: string }) {
      const parsed = parseMarkdownBlocks(props.text);
      const blocks = parsed.map((block) => {
        if (block.type === 'code') {
          return h(
            'div',
            { key: block.key, className: 'am-code-wrap' },
            h('pre', null, h('code', null, block.code)),
            h(CopyCodeButton, { code: block.code }),
          );
        }
        return h(
          'p',
          { key: block.key },
          ...block.lines.map((lineTokens, lineIndex) =>
            lineIndex === 0
              ? renderTokens(lineTokens, `${block.key}-${lineIndex}`)
              : h(
                  React.Fragment,
                  { key: `${block.key}-${lineIndex}` },
                  h('br'),
                  ...renderTokens(lineTokens, `${block.key}-${lineIndex}`),
                ),
          ),
        );
      });
      return h('div', { className: 'am-md' }, ...blocks);
    });

    const ThoughtBlock = memoComponent(function ThoughtBlock(props: { text: string }) {
      const [open, setOpen] = React.useState(false);
      return h(
        'div',
        { className: 'am-think' },
        h(
          'button',
          { type: 'button', className: 'am-think-toggle', onClick: () => setOpen((v) => !v) },
          open ? '▾ 收起思考过程' : '▸ 已思考',
        ),
        open ? h('div', { className: 'am-think-body' }, props.text) : null,
      );
    });

    const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
    const TEXT_LIKE =
      /\.(txt|md|markdown|json|jsonc|ya?ml|toml|ini|cfg|conf|csv|tsv|log|xml|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|sql|graphql|env)$/i;

    function shortPath(value: string): string {
      const parts = String(value || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean);
      return parts.length <= 2 ? String(value || '') : `…/${parts.slice(-2).join('/')}`;
    }

    function readFileAsBase64(file: File): Promise<string> {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
        reader.onload = () => {
          const result = String(reader.result || '');
          const comma = result.indexOf(',');
          resolve(comma >= 0 ? result.slice(comma + 1) : result);
        };
        reader.readAsDataURL(file);
      });
    }

    /** Desktop exposes real paths for picked files; the web host does not. */
    function hostPathFor(file: File): string {
      try {
        const path = globalThis.__DSH_HOST_PATHS__?.pathFor?.(file);
        return typeof path === 'string' && path ? path : '';
      } catch (error) {
        console.warn('[agent-mesh] host path lookup failed:', error);
        return '';
      }
    }

    function toFileUri(filePath: string): string {
      const normalized = String(filePath).replace(/\\/g, '/');
      return `file://${encodeURI(normalized.startsWith('/') ? normalized : `/${normalized}`)}`;
    }

    function relativeMention(filePath: string, cwd: string): string {
      const norm = (value: string | null | undefined): string =>
        String(value || '').replace(/\\/g, '/').replace(/\/+$/, '');
      const target = norm(filePath);
      const root = norm(cwd);
      if (root && target.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
        return target.slice(root.length + 1);
      }
      return target;
    }

    function formatMention(relPath: string): string {
      return /\s/.test(relPath) ? `@"${relPath}"` : `@${relPath}`;
    }

    async function searchProjectFiles(cwd: string, query: string): Promise<AmProjectFile[]> {
      if (!cwd) return [];
      try {
        const params = new URLSearchParams({ cwd, q: query || '', limit: '20' });
        const data = await apiJson<AmProjectFileList>(`/agent-mesh/api/files?${params.toString()}`);
        return Array.isArray(data.files) ? data.files : [];
      } catch (error) {
        store.reportError(error, '搜索项目文件失败');
        return [];
      }
    }

    // Only capabilities the agent explicitly declares unsupported are refused; unknown ones are
    // sent and the agent's own error surfaces.
    function buildPromptContent(
      attachments: AmAttachment[],
      promptCaps?: AmPromptCapabilities | null,
    ): AmPromptBuildResult {
      const blocks: AmPromptContent[] = [];
      const mentions: string[] = [];
      for (const item of attachments) {
        if (item.kind === 'image') {
          if (promptCaps && promptCaps.image !== true) {
            return { error: '该 Agent 未声明支持图片（promptCapabilities.image ≠ true），请移除图片后再发送。' };
          }
          blocks.push({ type: 'image', data: item.data, mimeType: item.mimeType });
          continue;
        }
        if (item.path) {
          blocks.push({
            type: 'resource_link',
            uri: toFileUri(item.path),
            name: item.name,
            ...(item.mimeType ? { mimeType: item.mimeType } : {}),
            ...(item.size ? { size: item.size } : {}),
          });
          mentions.push(formatMention(relativeMention(item.path, item.cwd || '')));
          continue;
        }
        if (item.text !== undefined && (!promptCaps || promptCaps.embeddedContext === true)) {
          blocks.push({
            type: 'resource',
            resource: {
              uri: item.uri,
              ...(item.mimeType ? { mimeType: item.mimeType } : {}),
              text: item.text,
            },
          });
          continue;
        }
        return {
          error: `无法附加「${item.name}」：浏览器端没有本机路径，且该 Agent 未声明支持内嵌上下文。请改用 @ 引用项目内文件。`,
        };
      }
      return { blocks, mentions };
    }

    function describeToolContent(content: unknown): AmToolContentSummary | null {
      if (!Array.isArray(content) || content.length === 0) return null;
      const summaries = [];
      const parts = [];
      for (const item of content) {
        if (!item || typeof item !== 'object') continue;
        if (item.type === 'diff') {
          const oldText = typeof item.oldText === 'string' ? item.oldText : '';
          const newText = typeof item.newText === 'string' ? item.newText : '';
          const delta = newText.split('\n').length - (oldText ? oldText.split('\n').length : 0);
          summaries.push(`${shortPath(item.path)} ${oldText ? `${delta >= 0 ? '+' : ''}${delta} 行` : '新文件'}`);
          parts.push(`--- ${item.path}\n${newText.slice(0, 4000)}`);
        } else if (item.type === 'content' && item.content?.type === 'text') {
          summaries.push('输出');
          parts.push(String(item.content.text || '').slice(0, 4000));
        } else if (item.type === 'terminal') {
          summaries.push(`终端 ${item.terminalId}`);
        }
      }
      if (summaries.length === 0) return null;
      return { summary: summaries.join(' · '), body: parts.join('\n\n') || '(无文本内容)' };
    }

    const ToolRow = memoComponent(function ToolRow(props: { message: AmChatMessage }) {
      const message = props.message;
      const [open, setOpen] = React.useState(false);
      const detail = describeToolContent(message.content);
      return h(
        'div',
        { className: 'am-tool', 'data-status': message.status || '' },
        h(
          'div',
          { className: 'am-tool-main' },
          h('span', null, message.status === 'failed' || message.status === 'error' ? '✕' : '▸'),
          h('span', null, message.text),
          detail
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'am-tool-toggle',
                  onClick: () => setOpen((value) => !value),
                },
                open ? '收起' : detail.summary,
              )
            : null,
        ),
        open && detail ? h('pre', { className: 'am-tool-detail' }, detail.body) : null,
      );
    });

    function PlanBlock(props: { entries?: AmPlanEntry[] }) {
      const entries = props.entries || [];
      const [open, setOpen] = React.useState(true);
      if (entries.length === 0) return null;
      const done = entries.filter((entry) => entry.status === 'completed').length;
      return h(
        'div',
        { className: 'am-plan' },
        h(
          'button',
          { type: 'button', className: 'am-plan-head', onClick: () => setOpen((value) => !value) },
          h('span', null, `计划 ${done}/${entries.length}`),
          h('span', null, open ? '▾' : '▸'),
        ),
        open
          ? entries.map((entry, index) =>
              h(
                'div',
                {
                  key: index,
                  className: 'am-plan-item',
                  'data-status': entry.status || 'pending',
                },
                h(
                  'span',
                  null,
                  entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '◐' : '○',
                ),
                h('span', null, entry.content),
              ),
            )
          : null,
      );
    }

    function NoticeRows(props: { notices?: AmNotice[]; onDismiss: (id: string) => void }) {
      const list = props.notices || [];
      if (list.length === 0) return null;
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        ...list.map((notice) =>
          h(
            'div',
            {
              key: notice.id,
              className: 'am-notice-row',
              'data-severity': notice.severity || 'info',
            },
            h(
              'div',
              { className: 'am-notice-body' },
              h('strong', null, notice.title),
              notice.description ? h('div', null, notice.description) : null,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-chip-x',
                title: '忽略',
                onClick: () => props.onDismiss(notice.id),
              },
              '×',
            ),
          ),
        ),
      );
    }

    function UsageMeter(props: { usage?: AmUsageSnapshot; totals?: AmTokenTotals; stats?: AmPairStats }) {
      const fmt = (value: number | string | null | undefined): string => {
        const count = Number(value) || 0;
        return count >= 1000 ? `${(count / 1000).toFixed(count >= 100000 ? 0 : 1)}k` : String(count);
      };
      const usage = props.usage;
      const totals = props.totals;
      const stats = props.stats;
      const totalText = totals
        ? ` · 累计 ${fmt(totals.totalTokens)} tokens（入 ${fmt(totals.inputTokens)} / 出 ${fmt(totals.outputTokens)}）`
        : '';
      if (usage && usage.size > 0) {
        const pct = Math.min(100, Math.round((usage.used / usage.size) * 100));
        return h(
          'span',
          {
            className: 'am-meter',
            title: `上下文 ${usage.used} / ${usage.size} tokens${usage.cost ? ` · ${usage.cost.amount} ${usage.cost.currency}` : ''}${totalText}`,
          },
          h(
            'span',
            { className: 'am-meter-bar' },
            h('span', { className: 'am-meter-fill', style: { width: `${pct}%` } }),
          ),
          h('span', null, `${fmt(usage.used)} / ${fmt(usage.size)}`),
        );
      }
      const parts = [];
      if (stats?.turns) parts.push(`${stats.turns} 轮`);
      if (stats?.sentChars) parts.push(`发 ${fmt(stats.sentChars)} 字`);
      if (stats?.recvChars) parts.push(`收 ${fmt(stats.recvChars)} 字`);
      if (parts.length === 0 && !totals) return null;
      return h(
        'span',
        { className: 'am-meter', title: `该 Agent 未上报上下文用量${totalText}` },
        h('span', null, parts.length ? `用量未上报 · ${parts.join(' · ')}` : '用量未上报'),
      );
    }

    function TranscriptView(props: {
      messages: AmChatMessage[];
      adapterId: string;
      busy?: boolean;
      className?: string;
    }) {
      const bodyRef = React.useRef<HTMLDivElement | null>(null);
      const bottomRef = React.useRef<HTMLDivElement | null>(null);
      const stickyRef = React.useRef<boolean | null>(null);
      if (stickyRef.current === null) stickyRef.current = true;
      const [showJump, setShowJump] = React.useState(false);

      const handleScroll = () => {
        const el = bodyRef.current;
        if (!el) return;
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        stickyRef.current = nearBottom;
        setShowJump((prev) => (prev === !nearBottom ? prev : !nearBottom));
      };

      React.useEffect(() => {
        if (stickyRef.current) {
          bottomRef.current?.scrollIntoView?.({ block: 'end' });
        }
      }, [props.messages.length, props.messages[props.messages.length - 1]?.text, props.busy]);

      const lastMsg = props.messages[props.messages.length - 1];
      const waitingFirstToken = Boolean(props.busy) && !(lastMsg?.role === 'assistant' && lastMsg?.streaming);

      return h(
        'div',
        { className: 'am-scroll-wrap' },
        h(
          'div',
          { ref: bodyRef, className: props.className || 'am-mesh-body', onScroll: handleScroll },
          ...props.messages.map((m) => {
            if (m.role === 'thought') return h(ThoughtBlock, { key: m.id, text: m.text });
            if (m.role === 'tool') return h(ToolRow, { key: m.id, message: m });
            if (m.role === 'user') {
              const hasSegments = Array.isArray(m.segments) && m.segments.length > 0;
              return h(
                'div',
                { key: m.id, className: 'am-msg user' },
                hasSegments
                  ? m.segments!.map((seg, idx) =>
                      seg.type === 'agent' || seg.type === 'member'
                        ? h(
                            'span',
                            {
                              key: `seg-${idx}`,
                              className: 'am-mention-pill in-msg',
                              'data-kind': seg.type === 'member' ? 'member' : 'adapter',
                              'data-adapter': seg.adapterId || '',
                              title:
                                seg.type === 'agent'
                                  ? `智能体：${seg.label}${seg.meta ? ` (${seg.meta})` : ''}`
                                  : `协同成员：@${seg.memberName || seg.label}`,
                            },
                            h(AgentLogo, { adapterId: seg.adapterId || 'dsh', size: 13 }),
                            h('span', null, seg.label),
                            seg.meta ? h('span', { className: 'am-mention-meta' }, `· ${seg.meta}`) : null,
                          )
                        : seg.text,
                    )
                  : m.text,
                m.attachments && m.attachments.length
                  ? h(
                      'div',
                      { className: 'am-attach-row' },
                      ...m.attachments.map((item, index) =>
                        h(
                          'span',
                          { key: index, className: 'am-chip' },
                          item.preview ? h('img', { src: item.preview, alt: '' }) : null,
                          h('span', { className: 'am-chip-name' }, item.name),
                        ),
                      ),
                    )
                  : null,
              );
            }
            if (m.role === 'error') {
              return h('div', { key: m.id, className: 'am-msg error' }, m.text);
            }
            return h(
              'div',
              { key: m.id, className: 'am-msg assistant' },
              h(AgentFace, { adapterId: props.adapterId, size: 22 }),
              h('div', { className: 'am-msg-body' }, h(Markdown, { text: m.text })),
            );
          }),
          waitingFirstToken
            ? h(
                'div',
                { className: 'am-msg assistant' },
                h(AgentFace, { adapterId: props.adapterId, size: 22 }),
                h(
                  'div',
                  { className: 'am-typing' },
                  h('span', { className: 'am-typing-pulse' }),
                  h('span', null, '正在响应…'),
                ),
              )
            : null,
          h('div', { ref: bottomRef }),
        ),
        showJump
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-scroll-bottom',
                onClick: () => {
                  stickyRef.current = true;
                  setShowJump(false);
                  bottomRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
                },
              },
              '↓ 回到底部',
            )
          : null,
      );
    }

    function ApprovalQueueRows(props: { approvals?: PendingPermissionView[] }) {
      const approvals = props.approvals || [];
      if (approvals.length === 0) return null;
      const decide = async (approvalId: string, payload: AmPermissionResolution | AmDict): Promise<void> => {
        try {
          await decideApproval(approvalId, payload);
        } catch (error) {
          store.reportError(error, '提交审批失败');
        }
        if (store.sseState !== 'open') await store.refreshState();
      };

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
        ...approvals.map((ap) =>
          h(
            'div',
            { key: ap.id, className: 'am-approval-row' },
            h(
              'span',
              null,
              h('strong', null, `${displayAdapterName(ap.adapterId)}`),
              ` 请求执行：${ap.title}`,
            ),
            h(
              'div',
              { className: 'am-ctrl-group' },
              ...(ap.options || []).map((opt) =>
                h(
                  'button',
                  {
                    key: opt.optionId,
                    type: 'button',
                    className: `am-btn tiny ${String(opt.kind).startsWith('allow') ? 'primary' : ''}`,
                    onClick: () => void decide(ap.id, { outcome: 'selected', optionId: opt.optionId }),
                  },
                  opt.name || opt.optionId,
                ),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn tiny danger',
                  onClick: () => void decide(ap.id, { outcome: 'cancelled' }),
                },
                '取消',
              ),
            ),
          ),
        ),
      );
    }

    function FolderIcon(props: { size?: number }) {
      const size = (props && props.size) || 14;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('path', { d: 'M2.2 4.4c0-.66.54-1.2 1.2-1.2h3l1.3 1.4h4.9c.66 0 1.2.54 1.2 1.2v5.8c0 .66-.54 1.2-1.2 1.2H3.4c-.66 0-1.2-.54-1.2-1.2V4.4Z' }),
      );
    }

    function BranchIcon(props: { size?: number }) {
      const size = (props && props.size) || 14;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('circle', { cx: 4.5, cy: 3.5, r: 1.5 }),
        h('circle', { cx: 4.5, cy: 12.5, r: 1.5 }),
        h('circle', { cx: 11.5, cy: 5.5, r: 1.5 }),
        h('path', { d: 'M4.5 5v6M11.5 7c0 2.2-1.8 3.5-7 3.5' }),
      );
    }

    function ShieldIcon(props: { size?: number }) {
      const size = (props && props.size) || 14;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('path', { d: 'M8 2.2 12.8 4v3.8c0 2.8-1.9 4.9-4.8 6-2.9-1.1-4.8-3.2-4.8-6V4L8 2.2Z' }),
      );
    }

    function useDismissPopover(
      open: boolean,
      setOpen: (next: boolean) => void,
      wrapRef: { current: Element | null },
    ): void {
      React.useEffect(() => {
        if (!open) return undefined;
        const onDoc = (event: MouseEvent): void => {
          if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
        };
        const onKey = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
          document.removeEventListener('mousedown', onDoc);
          document.removeEventListener('keydown', onKey);
        };
      }, [open]);
    }

    /** DSH-style workspace selector: inherit current directory vs isolated Git worktree. */
    function WorktreeToggle(props: {
      mode?: string;
      onChange: (mode: string) => void;
      openDirection?: string;
    }) {
      const [open, setOpen] = React.useState(false);
      const wrapRef = React.useRef<HTMLElement | null>(null);
      const on = props.mode === 'worktree';
      useDismissPopover(open, setOpen, wrapRef);

      const options = [
        {
          id: 'inherit',
          title: '当前目录',
          desc: '直接在当前工作区读写文件，不新建分支',
          icon: h(FolderIcon, { size: 14 }),
        },
        {
          id: 'worktree',
          title: '独立工作树',
          desc: '创建隔离 Git 分支与工作树，完成后可 Diff / 合并',
          icon: h(BranchIcon, { size: 14 }),
        },
      ];

      return h(
        'div',
        { className: 'am-switch-wrap', ref: wrapRef },
        h(
          'button',
          {
            type: 'button',
            className: 'am-tool-btn',
            'data-on': String(on),
            title: on
              ? '新会话使用独立 Git 工作树（仅作用于当前会话，不改变 Swarm 成员）'
              : '新会话直接使用当前目录（仅作用于当前会话，不改变 Swarm 成员）',
            onClick: () => setOpen((v) => !v),
          },
          on ? h(BranchIcon, { size: 14 }) : h(FolderIcon, { size: 14 }),
          h('span', null, on ? '独立工作树' : '当前目录'),
          h('span', { className: 'am-switch-caret' }, open ? '▴' : '▾'),
        ),
        open
          ? h(
              'div',
              { className: 'am-cfg-card', 'data-open': props.openDirection || 'up', role: 'menu' },
              ...options.map((opt) =>
                h(
                  'button',
                  {
                    key: opt.id,
                    type: 'button',
                    role: 'menuitem',
                    className: 'am-cfg-opt',
                    'data-active': String((props.mode || 'inherit') === opt.id),
                    'data-value': opt.id,
                    onClick: () => {
                      setOpen(false);
                      props.onChange(opt.id);
                    },
                  },
                  h('span', { className: 'am-cfg-opt-icon' }, opt.icon),
                  h(
                    'span',
                    { className: 'am-cfg-opt-body' },
                    h('span', { className: 'am-cfg-opt-title' }, opt.title),
                    h('span', { className: 'am-cfg-opt-desc' }, opt.desc),
                  ),
                  (props.mode || 'inherit') === opt.id
                    ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                    : null,
                ),
              ),
            )
          : null,
      );
    }

    /** DSH-style unified Model + Reasoning Effort (+ optional Mode) floating card popover. */
    interface ModelConfigSwitchProps {
      caps: AmCaps;
      isProbing?: boolean;
      currentModelId?: string;
      currentEffortId?: string;
      currentModeId?: string;
      onModelChange: (modelId: string) => void;
      onEffortChange: (effortId: string) => void;
      onModeChange: (modeId: string) => void;
    }

    function ModelConfigSwitch(props: ModelConfigSwitchProps) {
      const {
        caps,
        isProbing,
        currentModelId,
        currentEffortId,
        currentModeId,
        onModelChange,
        onEffortChange,
        onModeChange,
      } = props;
      const [open, setOpen] = React.useState(false);
      const [view, setView] = React.useState('root');
      const wrapRef = React.useRef<HTMLElement | null>(null);
      useDismissPopover(open, setOpen, wrapRef);

      const hasModels = Boolean(caps?.models && caps.models.options.length > 0);
      const hasEfforts = Boolean(caps?.efforts && caps.efforts.options.length > 0);
      const hasModes = Boolean(caps?.modes && caps.modes.options.length > 0);

      if (!hasModels && !hasEfforts && !hasModes) {
        return isProbing ? h('span', { className: 'am-notice' }, '读取模型中…') : null;
      }

      const activeModelOpt = hasModels
        ? caps.models!.options.find((o) => o.id === currentModelId) || caps.models!.options[0]
        : null;
      const activeEffortOpt = hasEfforts
        ? caps.efforts!.options.find((o) => o.id === currentEffortId) || caps.efforts!.options[0]
        : null;
      const activeModeOpt = hasModes
        ? caps.modes!.options.find((o) => o.id === currentModeId) || caps.modes!.options[0]
        : null;

      const modelLabel = activeModelOpt ? activeModelOpt.label || activeModelOpt.id : '默认模型';
      const effortLabel = activeEffortOpt
        ? localizeOption(EFFORT_LABELS, activeEffortOpt.id, activeEffortOpt.label)
        : '';
      const modeLabel = activeModeOpt
        ? localizeOption(MODE_LABELS, activeModeOpt.id, activeModeOpt.label)
        : '';

      const toggleOpen = () => {
        setOpen((prev) => {
          if (!prev) setView('root');
          return !prev;
        });
      };

      const renderModelOptions = (): AmNode[] => {
        const grouped = new Map<string, AmCapOption[]>();
        const ungrouped: AmCapOption[] = [];
        for (const opt of caps.models!.options) {
          if (opt.group) {
            if (!grouped.has(opt.group)) grouped.set(opt.group, []);
            grouped.get(opt.group)!.push(opt);
          } else {
            ungrouped.push(opt);
          }
        }
        const renderItem = (opt: AmCapOption): AmNode =>
          h(
            'button',
            {
              key: opt.id,
              type: 'button',
              role: 'menuitem',
              className: 'am-cfg-opt',
              'data-active': String(opt.id === (activeModelOpt?.id || '')),
              'data-value': opt.id,
              onClick: () => {
                setOpen(false);
                setView('root');
                onModelChange(opt.id);
              },
            },
            h(
              'span',
              { className: 'am-cfg-opt-body' },
              h('span', { className: 'am-cfg-opt-title' }, opt.label || opt.id),
              opt.description ? h('span', { className: 'am-cfg-opt-desc' }, opt.description) : null,
            ),
            opt.id === (activeModelOpt?.id || '')
              ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
              : null,
          );
        const rows = ungrouped.map(renderItem);
        for (const [groupName, items] of grouped.entries()) {
          rows.push(h('div', { key: `g:${groupName}`, className: 'am-cfg-group' }, groupName));
          for (const item of items) rows.push(renderItem(item));
        }
        return rows;
      };

      return h(
        'div',
        { className: 'am-switch-wrap', ref: wrapRef },
        h(
          'button',
          {
            type: 'button',
            className: 'am-tool-btn',
            title: '模型与推理设置（仅作用于当前会话，不改变 Swarm 成员）',
            onClick: toggleOpen,
          },
          h('span', null, hasModels ? shorten(modelLabel, 24) : hasModes ? modeLabel : '配置'),
          hasEfforts && effortLabel
            ? h('span', { className: 'am-cfg-trigger-effort' }, effortLabel)
            : null,
          h('span', { className: 'am-switch-caret' }, open ? '▾' : '⌃'),
        ),
        open
          ? h(
              'div',
              { className: 'am-cfg-card', role: 'menu', 'aria-label': '模型与推理设置' },
              view === 'root'
                ? h(
                    React.Fragment,
                    null,
                    hasModels
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-cfg-row',
                            onClick: () => setView('model'),
                          },
                          h('span', null, '模型'),
                          h(
                            'span',
                            { className: 'am-cfg-val' },
                            h('span', null, modelLabel),
                            h('span', { 'aria-hidden': true }, '›'),
                          ),
                        )
                      : null,
                    hasEfforts
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-cfg-row',
                            onClick: () => setView('effort'),
                          },
                          h('span', null, '推理等级'),
                          h(
                            'span',
                            { className: 'am-cfg-val' },
                            h('span', null, effortLabel),
                            h('span', { 'aria-hidden': true }, '›'),
                          ),
                        )
                      : null,
                    hasModes
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-cfg-row',
                            onClick: () => setView('mode'),
                          },
                          h('span', null, '运行模式'),
                          h(
                            'span',
                            { className: 'am-cfg-val' },
                            h('span', null, modeLabel),
                            h('span', { 'aria-hidden': true }, '›'),
                          ),
                        )
                      : null,
                  )
                : null,
              view === 'model' && hasModels
                ? h(
                    React.Fragment,
                    null,
                    h(
                      'div',
                      { className: 'am-cfg-subhead' },
                      h(
                        'button',
                        { type: 'button', className: 'am-cfg-back', onClick: () => setView('root') },
                        '‹',
                      ),
                      h('span', null, '选择模型'),
                    ),
                    h('div', { className: 'am-cfg-list' }, ...renderModelOptions()),
                  )
                : null,
              view === 'effort' && hasEfforts
                ? h(
                    React.Fragment,
                    null,
                    h(
                      'div',
                      { className: 'am-cfg-subhead' },
                      h(
                        'button',
                        { type: 'button', className: 'am-cfg-back', onClick: () => setView('root') },
                        '‹',
                      ),
                      h('span', null, '推理等级'),
                    ),
                    h(
                      'div',
                      { className: 'am-cfg-list' },
                      ...caps.efforts!.options.map((opt) =>
                        h(
                          'button',
                          {
                            key: opt.id,
                            type: 'button',
                            role: 'menuitem',
                            className: 'am-cfg-opt',
                            'data-active': String(opt.id === (activeEffortOpt?.id || '')),
                            'data-value': opt.id,
                            onClick: () => {
                              setOpen(false);
                              setView('root');
                              onEffortChange(opt.id);
                            },
                          },
                          h(
                            'span',
                            { className: 'am-cfg-opt-body' },
                            h(
                              'span',
                              { className: 'am-cfg-opt-title' },
                              localizeOption(EFFORT_LABELS, opt.id, opt.label),
                            ),
                            opt.description
                              ? h('span', { className: 'am-cfg-opt-desc' }, opt.description)
                              : null,
                          ),
                          opt.id === (activeEffortOpt?.id || '')
                            ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                            : null,
                        ),
                      ),
                    ),
                  )
                : null,
              view === 'mode' && hasModes
                ? h(
                    React.Fragment,
                    null,
                    h(
                      'div',
                      { className: 'am-cfg-subhead' },
                      h(
                        'button',
                        { type: 'button', className: 'am-cfg-back', onClick: () => setView('root') },
                        '‹',
                      ),
                      h('span', null, '运行模式'),
                    ),
                    h(
                      'div',
                      { className: 'am-cfg-list' },
                      ...caps.modes!.options.map((m) =>
                        h(
                          'button',
                          {
                            key: m.id,
                            type: 'button',
                            role: 'menuitem',
                            className: 'am-cfg-opt',
                            'data-active': String(m.id === (activeModeOpt?.id || '')),
                            'data-value': m.id,
                            onClick: () => {
                              setOpen(false);
                              setView('root');
                              onModeChange(m.id);
                            },
                          },
                          h(
                            'span',
                            { className: 'am-cfg-opt-body' },
                            h(
                              'span',
                              { className: 'am-cfg-opt-title' },
                              localizeOption(MODE_LABELS, m.id, m.label),
                            ),
                            m.description
                              ? h('span', { className: 'am-cfg-opt-desc' }, m.description)
                              : null,
                          ),
                          m.id === (activeModeOpt?.id || '')
                            ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                            : null,
                        ),
                      ),
                    ),
                  )
                : null,
            )
          : null,
      );
    }

    /** DSH-style permission policy pill + floating card popover. */
    function PermissionSwitch(props: {
      value?: AcpPermissionPolicy;
      onChange: (policy: AcpPermissionPolicy) => void;
    }) {
      const [open, setOpen] = React.useState(false);
      const wrapRef = React.useRef<HTMLElement | null>(null);
      useDismissPopover(open, setOpen, wrapRef);
      const current =
        PERMISSION_POLICY_OPTIONS.find((p) => p.id === props.value) ||
        PERMISSION_POLICY_OPTIONS[1];

      return h(
        'div',
        { className: 'am-switch-wrap', ref: wrapRef },
        h(
          'button',
          {
            type: 'button',
            className: 'am-tool-btn',
            'data-permission': current.id,
            title: `工具执行权限：${current.label}（仅作用于当前会话，不改变 Swarm 成员）`,
            onClick: () => setOpen((v) => !v),
          },
          h(ShieldIcon, { size: 14 }),
          h('span', null, current.shortLabel),
          h('span', { className: 'am-switch-caret' }, open ? '▴' : '▾'),
        ),
        open
          ? h(
              'div',
              { className: 'am-cfg-card', role: 'menu', 'aria-label': '工具执行权限' },
              ...PERMISSION_POLICY_OPTIONS.map((p) =>
                h(
                  'button',
                  {
                    key: p.id,
                    type: 'button',
                    role: 'menuitem',
                    className: 'am-cfg-opt',
                    'data-active': String(p.id === current.id),
                    'data-value': p.id,
                    onClick: () => {
                      setOpen(false);
                      props.onChange(p.id);
                    },
                  },
                  h(
                    'span',
                    { className: 'am-cfg-opt-body' },
                    h('span', { className: 'am-cfg-opt-title' }, p.label),
                    p.desc ? h('span', { className: 'am-cfg-opt-desc' }, p.desc) : null,
                  ),
                  p.id === current.id
                    ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓')
                    : null,
                ),
              ),
            )
          : null,
      );
    }

    /** The one agent switcher: same control in the native composer and in the takeover composer. */
    interface AgentSwitchProps {
      current?: string;
      onPick: (adapterId: string) => void;
      onEnd?: () => void;
      openDirection?: string;
    }

    function AgentSwitch(props: AgentSwitchProps) {
      const adapters = useMeshStore((s) => s.adapters);
      const [open, setOpen] = React.useState(false);
      const wrapRef = React.useRef<HTMLElement | null>(null);
      const external = adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
      const current = props.current || 'dsh';

      React.useEffect(() => {
        if (!open) return undefined;
        const onDoc = (event: MouseEvent): void => {
          if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
        };
        const onKey = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
          document.removeEventListener('mousedown', onDoc);
          document.removeEventListener('keydown', onKey);
        };
      }, [open]);

      if (external.length === 0) return null;

      const options = [
        { id: 'dsh', title: displayAdapterName('dsh') },
        ...external.map((a) => ({ id: a.id, title: displayAdapterName(a.id, a.title) })),
      ];

      return h(
        'div',
        { className: 'am-switch-wrap', ref: wrapRef },
        h(
          'button',
          {
            type: 'button',
            className: 'am-switch',
            title: '切换对话的 Agent',
            onClick: () => setOpen((v) => !v),
          },
          h(AgentFace, { adapterId: current, size: 16 }),
          h('span', null, displayAdapterName(current)),
          h('span', { className: 'am-switch-caret' }, '▾'),
        ),
        open
          ? h(
              'div',
              { className: 'am-menu', 'data-open': props.openDirection || 'up', role: 'menu' },
              ...options.map((opt) =>
                h(
                  'button',
                  {
                    key: opt.id,
                    type: 'button',
                    role: 'menuitem',
                    className: 'am-menu-item',
                    'data-active': String(current === opt.id),
                    onClick: () => {
                      setOpen(false);
                      props.onPick(opt.id);
                    },
                  },
                  h(AgentFace, { adapterId: opt.id, size: 18 }),
                  h('span', { className: 'am-menu-label' }, opt.title),
                  current === opt.id ? h('span', { className: 'am-menu-check', 'aria-hidden': true }, '✓') : null,
                ),
              ),
              props.onEnd
                ? h(
                    React.Fragment,
                    null,
                    h('div', { className: 'am-menu-sep' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        role: 'menuitem',
                        className: 'am-menu-item am-menu-danger',
                        title: '关闭外部进程并清理工作树',
                        onClick: () => {
                          setOpen(false);
                          props.onEnd!();
                        },
                      },
                      h('span', { className: 'am-menu-label' }, '结束外部会话'),
                    ),
                  )
                : null,
            )
          : null,
      );
    }

    /** Detects an active `@query` immediately before the caret, including after CJK text or punctuation. */
    function matchMentionTrigger(beforeText: string): AmMentionTrigger | null {
      const source = String(beforeText || '');
      const match = /(?:^|[^A-Za-z0-9._%+-])@([^\s@]*)$/.exec(source);
      if (!match) return null;
      const query = match[1];
      return {
        query,
        atOffset: source.length - query.length - 1,
      };
    }

    /** Computes payload slots and disambiguated display/prompt names when multiple slots share an adapter (e.g. 2x DSH). */
    function resolveSwarmSlots(slots: AmSwarmDraftSlot[] | undefined): {
      slotsPayload: AmSwarmSlotPreference[];
      labelById: Map<string, string>;
      tokenById: Map<string, string>;
    } {
      const list = Array.isArray(slots) ? slots : [];
      const countByAdapter = new Map<string, number>();
      const usedNames = new Set<string>();
      for (const slot of list) {
        if (!slot?.adapterId) continue;
        countByAdapter.set(slot.adapterId, (countByAdapter.get(slot.adapterId) || 0) + 1);
        if (slot.name && slot.name.trim()) {
          usedNames.add(slot.name.trim().toLowerCase());
        }
      }
      const seqByAdapter = new Map<string, number>();
      const labelById = new Map<string, string>();
      const tokenById = new Map<string, string>();
      const slotsPayload: AmSwarmSlotPreference[] = [];
      for (const slot of list) {
        if (!slot?.adapterId) continue;
        const baseTitle = displayAdapterName(slot.adapterId);
        const total = countByAdapter.get(slot.adapterId) || 1;
        const idx = (seqByAdapter.get(slot.adapterId) || 0) + 1;
        seqByAdapter.set(slot.adapterId, idx);
        let effectiveName = (slot.name || '').trim();
        let displayLabel = effectiveName || (total > 1 ? `${baseTitle} #${idx}` : baseTitle);
        if (!effectiveName && total > 1) {
          let n = idx;
          while (usedNames.has(`${slot.adapterId}-${n}`.toLowerCase())) n += 1;
          effectiveName = `${slot.adapterId}-${n}`;
          usedNames.add(effectiveName.toLowerCase());
        }
        const promptToken = effectiveName ? `@${effectiveName}` : `@${baseTitle}`;
        labelById.set(slot.id, displayLabel);
        tokenById.set(slot.id, promptToken);
        slotsPayload.push({
          adapterId: slot.adapterId,
          ...(effectiveName ? { name: effectiveName } : {}),
          ...(slot.model ? { model: slot.model } : {}),
          ...(slot.reasoningEffort ? { reasoningEffort: slot.reasoningEffort } : {}),
          ...(slot.permission ? { permission: slot.permission } : {}),
          ...(slot.workspaceMode ? { workspaceMode: slot.workspaceMode } : {}),
        });
      }
      return { slotsPayload, labelById, tokenById };
    }

    function buildSlotMetaSummary(
      slot: AmSwarmDraftSlot | null | undefined,
      adapters?: AdapterDetailView[],
    ): string {
      if (!slot) return '';
      const adapter = (adapters || []).find((a) => a.id === slot.adapterId);
      const caps = extractCaps(adapter, null);
      const parts: string[] = [];
      if (slot.model) {
        const hit = caps.models?.options?.find((m) => m.id === slot.model);
        parts.push(hit?.label || slot.model);
      }
      if (slot.reasoningEffort) {
        parts.push(localizeOption(EFFORT_LABELS, slot.reasoningEffort, slot.reasoningEffort));
      }
      if (slot.permission === 'read_only') parts.push('只读');
      return parts.join(' · ');
    }

    function createLogoDomElement(adapterId: string, size = 14): Element | null {
      if (typeof document === 'undefined') return null;
      const id = adapterId === 'dsh-native' ? 'dsh' : adapterId;
      const mark = MARKS[id];
      if (!mark) {
        const span = document.createElement('span');
        span.className = 'am-logo-fallback';
        span.style.width = `${size}px`;
        span.style.height = `${size}px`;
        span.style.fontSize = `${Math.max(9, Math.round(size * 0.6))}px`;
        span.textContent = String(id || '?').slice(0, 1).toUpperCase();
        return span;
      }
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'am-logo');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      if (mark.image) {
        const img = document.createElementNS(SVG_NS, 'image');
        img.setAttribute('href', mark.image);
        img.setAttribute('width', '24');
        img.setAttribute('height', '24');
        svg.appendChild(img);
      } else if (mark.paths) {
        for (const part of mark.paths) {
          const p = document.createElementNS(SVG_NS, 'path');
          p.setAttribute('d', part.d);
          p.setAttribute('fill', part.fill);
          svg.appendChild(p);
        }
      } else if (mark.d) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', mark.d);
        p.setAttribute('fill', mark.fill as string);
        svg.appendChild(p);
      }
      return svg;
    }

    function createMentionPillElement(opts: AmMentionPillOptions): HTMLElement | null {
      if (typeof document === 'undefined') return null;
      const span = document.createElement('span');
      span.className = 'am-mention-pill';
      span.setAttribute('contenteditable', 'false');
      span.setAttribute('data-kind', opts.kind || 'adapter');
      span.setAttribute('data-adapter', opts.adapterId || 'dsh');
      if (opts.slotId) span.setAttribute('data-slot-id', opts.slotId);
      if (opts.memberName) span.setAttribute('data-member-name', opts.memberName);
      span.setAttribute('data-open', String(Boolean(opts.open)));
      span.title =
        opts.title ||
        (opts.kind === 'member'
          ? `已选协同成员：@${opts.memberName || opts.label}`
          : `已选智能体：${opts.label}（点击配置模型、推理强度与权限）`);

      const logo = createLogoDomElement(opts.adapterId || 'dsh', 14);
      if (logo) span.appendChild(logo);

      const labelEl = document.createElement('span');
      labelEl.className = 'am-mention-label';
      labelEl.textContent = opts.label || '';
      span.appendChild(labelEl);

      const metaEl = document.createElement('span');
      metaEl.className = 'am-mention-meta';
      if (opts.meta) {
        metaEl.textContent = `· ${opts.meta}`;
      } else {
        metaEl.style.display = 'none';
      }
      span.appendChild(metaEl);

      if (opts.kind !== 'member') {
        const caretEl = document.createElement('span');
        caretEl.className = 'am-mention-caret';
        caretEl.textContent = '▾';
        span.appendChild(caretEl);
      }
      return span;
    }

    function updateMentionPillElement(el: HTMLElement | null, opts: AmMentionPillUpdate): void {
      if (!el) return;
      el.setAttribute('data-open', String(Boolean(opts.open)));
      if (opts.title) el.title = opts.title;
      const labelEl = el.querySelector('.am-mention-label');
      if (labelEl && typeof opts.label === 'string') {
        labelEl.textContent = opts.label;
      }
      const metaEl = el.querySelector('.am-mention-meta') as HTMLElement | null;
      if (metaEl) {
        if (opts.meta) {
          metaEl.textContent = `· ${opts.meta}`;
          metaEl.style.display = '';
        } else {
          metaEl.textContent = '';
          metaEl.style.display = 'none';
        }
      }
    }

    function serializeEditorNode(
      root: Node | null,
      slots?: AmSwarmDraftSlot[],
      adapters?: AdapterDetailView[],
    ): AmSerializedEditor {
      if (!root) return { text: '', segments: [], activeSlotIds: new Set<string>() };
      const { labelById, tokenById } = resolveSwarmSlots(slots);
      const slotById = new Map((slots || []).map((slot) => [slot.id, slot]));
      const activeSlotIds = new Set<string>();
      const segments: AmMessageSegment[] = [];
      const textParts: string[] = [];

      const pushText = (str: string): void => {
        if (!str) return;
        textParts.push(str);
        const prev = segments[segments.length - 1];
        if (prev && prev.type === 'text') prev.text += str;
        else segments.push({ type: 'text', text: str });
      };

      const walk = (node: Node): void => {
        for (let child = node.firstChild; child; child = child.nextSibling) {
          if (child.nodeType === 3) {
            pushText(child.nodeValue || '');
            continue;
          }
          if (child.nodeType !== 1) continue;
          const el = child as Element;
          if (el.classList && el.classList.contains('am-mention-pill')) {
            const kind = el.getAttribute('data-kind') || 'adapter';
            const adapterId = el.getAttribute('data-adapter') || 'dsh';
            if (kind === 'member') {
              const memberName = el.getAttribute('data-member-name') || '';
              const label = `@${memberName}`;
              textParts.push(label);
              segments.push({ type: 'member', memberName, adapterId, label });
            } else {
              const slotId = el.getAttribute('data-slot-id') || '';
              if (slotId) activeSlotIds.add(slotId);
              const slot = slotById.get(slotId);
              const label =
                (slotId && labelById.get(slotId)) ||
                el.querySelector?.('.am-mention-label')?.textContent ||
                displayAdapterName(adapterId);
              const token = (slotId && tokenById.get(slotId)) || `@${displayAdapterName(adapterId)}`;
              const meta = slot ? buildSlotMetaSummary(slot, adapters) : '';
              textParts.push(token);
              segments.push({ type: 'agent', slotId, adapterId, label, meta });
            }
            continue;
          }
          const tag = el.tagName;
          if (tag === 'BR') {
            pushText('\n');
            continue;
          }
          const isBlock = tag === 'DIV' || tag === 'P';
          if (isBlock && textParts.length > 0 && !textParts[textParts.length - 1].endsWith('\n')) {
            pushText('\n');
          }
          walk(child);
        }
      };

      walk(root);
      const rawText = textParts.join('').replace(/\u00a0/g, ' ');
      return { text: rawText, segments, activeSlotIds };
    }

    function getCaretTriggerInfo(root: HTMLElement | null): AmCaretTrigger | null {
      if (typeof window === 'undefined' || !root) return null;
      const sel = window.getSelection?.();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
      const range = sel.getRangeAt(0);
      if (!root.contains(range.startContainer)) return null;

      let textNode: Text | null = null;
      let offset = 0;
      if (range.startContainer.nodeType === 3) {
        textNode = range.startContainer as Text;
        offset = range.startOffset;
      } else if (range.startContainer.nodeType === 1 && range.startOffset > 0) {
        const prev = range.startContainer.childNodes[range.startOffset - 1];
        if (prev && prev.nodeType === 3) {
          textNode = prev as Text;
          offset = (prev.nodeValue || '').length;
        }
      }
      if (!textNode) return null;

      const beforeInNode = (textNode.nodeValue || '').slice(0, offset).replace(/\u00a0/g, ' ');
      const mention = matchMentionTrigger(beforeInNode);
      if (mention) {
        return {
          kind: 'mention',
          query: mention.query,
          node: textNode,
          startOffset: mention.atOffset,
          endOffset: offset,
        };
      }

      // Check `/` slash command only when the entire content before caret has no pills and matches /^\/.../
      const hasPills = Boolean(root.querySelector?.('.am-mention-pill'));
      if (!hasPills) {
        const fullBefore = (root.textContent || '').slice(0, offset).replace(/\u00a0/g, ' ');
        if (fullBefore === beforeInNode) {
          const command = /^\/([\w:.-]*)$/.exec(beforeInNode);
          if (command) {
            return {
              kind: 'command',
              query: command[1].toLowerCase(),
              node: textNode,
              startOffset: 0,
              endOffset: offset,
            };
          }
        }
      }
      return null;
    }

    function parseMentionedMembers(
      text: string,
      members?: Array<{ name: string; [key: string]: unknown }>,
    ): string[] {
      const source = String(text || '');
      if (!source) return [];
      const found: string[] = [];
      if (/(?:^|[^A-Za-z0-9._%+-])@(?:all|全体)(?=$|[^A-Za-z0-9_-])/i.test(source)) {
        found.push('all');
      }
      const sorted = [...(members || [])].sort((a, b) => b.name.length - a.name.length);
      for (const member of sorted) {
        const escaped = member.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?:^|[^A-Za-z0-9._%+-])@${escaped}(?=$|[^A-Za-z0-9_-])`, 'i');
        if (re.test(source) && !found.includes(member.name)) {
          found.push(member.name);
        }
      }
      return found;
    }

    /** Orders swarm members in parent-child hierarchy (depth 0 -> 1 -> 2) so sub-agents sit under their spawner. */
    function sortMembersTree(members: SwarmMemberRecord[] | undefined): SwarmMemberRecord[] {
      const list = Array.isArray(members) ? members : [];
      const byName = new Map<string, SwarmMemberRecord>(list.map((m) => [m.name, m]));
      const children = new Map<string, SwarmMemberRecord[]>();
      const roots: SwarmMemberRecord[] = [];
      for (const member of list) {
        if (member.spawnedBy && byName.has(member.spawnedBy)) {
          const bucket = children.get(member.spawnedBy) || [];
          bucket.push(member);
          children.set(member.spawnedBy, bucket);
        } else {
          roots.push(member);
        }
      }
      const order = (a: SwarmMemberRecord, b: SwarmMemberRecord): number =>
        (a.depth || 0) - (b.depth || 0) ||
        (a.state === 'killed' ? 1 : 0) - (b.state === 'killed' ? 1 : 0) ||
        a.name.localeCompare(b.name);
      roots.sort(order);
      const out: SwarmMemberRecord[] = [];
      const visit = (node: SwarmMemberRecord): void => {
        out.push(node);
        const kids = (children.get(node.name) || []).slice().sort(order);
        for (const kid of kids) visit(kid);
      };
      for (const root of roots) visit(root);
      return out;
    }

    function openRightPane(options: AmRightPanePatch = {}): string {
      store.setRightPaneState(options);
      const right = appCtx?.get?.('sidebarRight');
      const dshSessionId =
        options.dshSessionId ||
        store.splitSessionId ||
        appCtx?.get?.('sessions')?.list?.getSnapshot?.()?.current ||
        '';
      const params = {
        ...(dshSessionId ? { dshSessionId } : {}),
        ...(options.swarmId ? { swarmId: options.swarmId } : {}),
        ...(options.mode ? { mode: options.mode } : {}),
      };
      try {
        if (typeof right?.openTab === 'function') {
          right.openTab(RIGHT_TAB_ID, { params });
          return '';
        }
        if (dshSessionId && typeof right?.openTabIn === 'function') {
          right.openTabIn(dshSessionId, RIGHT_TAB_ID, { params });
          return '';
        }
        const betterSidebar = appCtx?.get?.('betterSidebar');
        if (typeof betterSidebar?.openTab === 'function') {
          betterSidebar.openTab(
            { type: 'agent-mesh', id: 'agent-mesh', title: '协同看板' },
            dshSessionId ? { sessionId: dshSessionId } : undefined,
          );
          return '';
        }
        return '当前界面没有可用的右侧面板。';
      } catch (error) {
        return describeError(error, '打开右侧面板失败');
      }
    }

    interface AgentSlotPopoverProps {
      slot: AmSwarmDraftSlot;
      slotLabel?: string;
      suggestedName?: string;
      onUpdate: (patch: Partial<AmSwarmDraftSlot>) => void;
      onRemove: () => void;
      onClose: () => void;
    }

    function AgentSlotPopover(props: AgentSlotPopoverProps) {
      const s = useMeshStore();
      const { slot, slotLabel, suggestedName, onUpdate, onRemove, onClose } = props;
      const adapter = s.adapters.find((a) => a.id === slot.adapterId);
      const caps = extractCaps(adapter, null);
      const isProbing = s.probingIds.has(slot.adapterId);
      const headerLabel = slotLabel || slot.name || displayAdapterName(slot.adapterId, adapter?.title);
      // What "跟随全局" actually resolves to: the per-adapter override first, then the
      // workspace-wide setting. Shown inline so an empty field never looks like "unknown".
      const globalWorkspaceMode =
        adapter?.workspaceMode || s.settings?.defaultWorkspaceMode || 'inherit';
      const workspaceModeLabel = globalWorkspaceMode === 'worktree' ? '独立工作树' : '当前目录';
      const globalEffortId = adapter?.defaultReasoningEffort || caps.efforts?.currentId || '';
      const globalEffortOption = (caps.efforts?.options || []).find((o) => o.id === globalEffortId);
      const globalEffortLabel = globalEffortId
        ? localizeOption(EFFORT_LABELS, globalEffortId, globalEffortOption?.label || globalEffortId)
        : '';
      const globalModelId = adapter?.defaultModelId || '';
      const rawModelLabel =
        (caps.models?.options || []).find((m) => m.id === globalModelId)?.label || globalModelId;
      // A grouped model config stores its selector value as JSON; never print that as a label.
      const globalModelLabel =
        rawModelLabel.startsWith('[') || rawModelLabel.startsWith('{') ? '' : rawModelLabel;

      React.useEffect(() => {
        s.ensureProbed(slot.adapterId);
      }, [slot.adapterId]);

      return h(
        'div',
        { className: 'am-slot-pop', role: 'dialog', 'aria-label': '配置协同 Agent 参数' },
        h(
          'div',
          { className: 'am-slot-pop-head' },
          h(
            'span',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
            h(AgentFace, { adapterId: slot.adapterId, size: 18 }),
            headerLabel,
            isProbing ? h('span', { className: 'am-notice' }, '读取模型中…') : null,
          ),
          h(
            'button',
            { type: 'button', className: 'am-chip-x', title: '关闭', onClick: onClose },
            '×',
          ),
        ),
        h(
          'div',
          { className: 'am-slot-grid' },
          h(
            'label',
            { className: 'am-field' },
            '模型',
            caps.models && caps.models.options.length > 0
              ? h(
                  'select',
                  {
                    className: 'am-select',
                    value: slot.model || '',
                    onChange: (e) => onUpdate({ model: e.target.value }),
                  },
                  h(
                    'option',
                    { value: '' },
                    globalModelLabel ? `跟随全局模型（${globalModelLabel}）` : '跟随全局模型',
                  ),
                  ...renderSelectOptions(caps.models.options),
                )
              : h('input', {
                  className: 'am-input',
                  value: slot.model || '',
                  placeholder: isProbing ? '探测中…' : '模型 ID（留空用默认）',
                  onChange: (e) => onUpdate({ model: e.target.value }),
                }),
          ),
          h(
            'label',
            { className: 'am-field' },
            '成员名称（同步到胶囊与协作图）',
            h('input', {
              className: 'am-input',
              value: slot.name || '',
              placeholder: `如 ${suggestedName || `${slot.adapterId}-1`}（留空自动命名，回车完成）`,
              onChange: (e) => onUpdate({ name: e.target.value }),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
                  e.preventDefault();
                  onClose();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onClose();
                }
              },
            }),
          ),
          h(
            'label',
            { className: 'am-field' },
            '权限',
            h(
              'select',
              {
                className: 'am-select',
                title: '默认继承本次协同的权限上限',
                value: slot.permission || 'workspace_full',
                onChange: (e) => {
                  const nextPermission = e.target.value as AmSwarmPermission;
                  onUpdate(
                    nextPermission === 'read_only'
                      ? { permission: nextPermission, workspaceMode: 'inherit' }
                      : { permission: nextPermission },
                  );
                },
              },
              h('option', { value: 'workspace_full' }, '完全访问权限（可读写）'),
              h('option', { value: 'read_only' }, '仅只读（适合审查/调研）'),
            ),
          ),
          h(
            'label',
            { className: 'am-field' },
            '工作区',
            h(
              'select',
              {
                className: 'am-select',
                value: slot.workspaceMode || '',
                onChange: (e) => onUpdate({ workspaceMode: e.target.value }),
              },
              h('option', { value: '' }, `跟随全局（${workspaceModeLabel}）`),
              h('option', { value: 'worktree' }, '独立工作树（推荐）'),
              h('option', { value: 'inherit' }, '共享当前目录'),
            ),
          ),
        ),
        caps.efforts && caps.efforts.options.length > 0
          ? h(
              'div',
              { className: 'am-field' },
              '推理 / 思考强度',
              h(
                'div',
                { className: 'am-effort-pills' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-chip-toggle',
                    'data-on': String(!slot.reasoningEffort),
                    title: '跟随适配器全局默认（设置 → 该智能体 → 默认思考强度）',
                    onClick: () => onUpdate({ reasoningEffort: '' }),
                  },
                  globalEffortLabel ? `跟随全局（${globalEffortLabel}）` : '跟随全局',
                ),
                ...caps.efforts.options.map((opt) =>
                  h(
                    'button',
                    {
                      key: opt.id,
                      type: 'button',
                      className: 'am-chip-toggle',
                      'data-on': String(slot.reasoningEffort === opt.id),
                      onClick: () => onUpdate({ reasoningEffort: opt.id }),
                    },
                    localizeOption(EFFORT_LABELS, opt.id, opt.label),
                  ),
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'am-row-hint' },
          '只作用于这个 Swarm 成员；当前会话自己的模型 / 权限 / 工作区由下方输入框的选择器控制，两者互不覆盖。',
        ),
        h(
          'div',
          { className: 'am-footer-bar' },
          h(
            'button',
            { type: 'button', className: 'am-btn tiny danger', onClick: onRemove },
            '移除成员',
          ),
          h(
            'button',
            { type: 'button', className: 'am-btn tiny primary', onClick: onClose },
            '完成',
          ),
        ),
      );
    }

    interface SwarmComposerBarProps {
      sessionId: string;
      activeSwarm: SwarmDetailView | null;
      draftState: AmSwarmDraft;
      editingSlotId: string | null;
      onEditSlot: (slotId: string | null) => void;
      onOpenDock?: () => void;
      onAddAgent: (adapter: AdapterDetailView) => void;
      onExitSwarm?: () => void;
    }

    function SwarmComposerBar(props: SwarmComposerBarProps) {
      const s = useMeshStore();
      const { sessionId, activeSwarm, draftState, editingSlotId, onEditSlot, onOpenDock, onAddAgent } = props;
      const [pickerOpen, setPickerOpen] = React.useState(false);
      const [pickerIndex, setPickerIndex] = React.useState(0);
      const pickerWrapRef = React.useRef<HTMLElement | null>(null);
      useDismissPopover(pickerOpen, setPickerOpen, pickerWrapRef);
      const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
      const slots = draftState.slots || [];
      const { labelById } = resolveSwarmSlots(slots);

      React.useEffect(() => {
        if (pickerOpen) setPickerIndex(0);
      }, [pickerOpen]);

      const onPickerKeyDown = (event: AmDomEvent): void => {
        if (!pickerOpen) {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setPickerOpen(true);
            setPickerIndex(0);
          }
          return;
        }
        if (readyAdapters.length === 0) return;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setPickerIndex((prev) => (prev + 1) % readyAdapters.length);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          setPickerIndex((prev) => (prev - 1 + readyAdapters.length) % readyAdapters.length);
        } else if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          const chosen = readyAdapters[Math.min(pickerIndex, readyAdapters.length - 1)];
          if (chosen) {
            setPickerOpen(false);
            onAddAgent(chosen);
          }
        } else if (event.key === 'Escape') {
          event.preventDefault();
          setPickerOpen(false);
        }
      };

      const slotSummary = (slot: AmSwarmDraftSlot): string => buildSlotMetaSummary(slot, s.adapters);

      return h(
        'div',
        { className: 'am-swarm-bar' },
        h(
          'div',
          { className: 'am-swarm-bar-top' },
          h(
            'span',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('strong', null, activeSwarm ? '⚡ Swarm 协同进行中' : '⚡ Swarm 协同模式'),
            activeSwarm
              ? h(
                  'span',
                  { className: 'am-dim' },
                  `${(activeSwarm.members || []).length} 成员 · 预算 ${activeSwarm.budget?.used ?? 0}/${activeSwarm.budget?.limit ?? 0}`,
                )
              : h('span', { className: 'am-dim' }, '输入 @ 选择智能体（↑↓ 回车确认，可多次 @ 同类型 Agent），点击胶囊调模型'),
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            !activeSwarm
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    'data-on': String(draftState.permissionCeiling === 'workspace_full'),
                    title: '切换本次协同成员的权限上限',
                    onClick: () =>
                      s.setSwarmDraft(sessionId, {
                        permissionCeiling:
                          draftState.permissionCeiling === 'read_only'
                            ? 'workspace_full'
                            : 'read_only',
                      }),
                  },
                  draftState.permissionCeiling === 'read_only' ? '权限上限: 仅只读' : '权限上限: 完全访问',
                )
              : h(
                  'button',
                  { type: 'button', className: 'am-btn tiny', onClick: onOpenDock },
                  '右侧看板',
                ),
            !activeSwarm
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    onClick: () => {
                      s.setSwarmDraft(sessionId, { active: false, slots: [] });
                      if (props.onExitSwarm) props.onExitSwarm();
                    },
                  },
                  '退出协同',
                )
              : null,
          ),
        ),
        h(
          'div',
          { className: 'am-slot-row' },
          ...slots.map((slot) => {
            const summary = slotSummary(slot);
            const chipLabel = labelById.get(slot.id) || slot.name || displayAdapterName(slot.adapterId);
            return h(
              'span',
              {
                key: slot.id,
                className: 'am-slot-chip',
                'data-open': String(editingSlotId === slot.id),
              },
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-slot-btn',
                  title: '点击调整该 Agent 的模型、推理强度与工作区',
                  onClick: () => onEditSlot(editingSlotId === slot.id ? null : slot.id),
                },
                h(AgentLogo, { adapterId: slot.adapterId, size: 14 }),
                h('span', null, chipLabel),
                summary ? h('span', { className: 'am-slot-meta' }, `· ${summary}`) : null,
                h('span', { className: 'am-switch-caret' }, '▾'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-chip-x',
                  title: '移除',
                  onClick: () => {
                    if (editingSlotId === slot.id) onEditSlot(null);
                    s.removeSwarmSlot(sessionId, slot.id);
                  },
                },
                '×',
              ),
            );
          }),
          h(
            'div',
            { className: 'am-switch-wrap', ref: pickerWrapRef, onKeyDown: onPickerKeyDown },
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                'aria-haspopup': 'menu',
                'aria-expanded': String(pickerOpen),
                title: '添加指定 Agent 并配置模型与推理强度（支持 ↑↓ 回车选择）',
                onClick: () => setPickerOpen((v) => !v),
              },
              '＋ @Agent',
            ),
            pickerOpen
              ? h(
                  'div',
                  { className: 'am-menu', 'data-open': 'up', role: 'menu' },
                  ...readyAdapters.map((adapter, idx) =>
                    h(
                      'button',
                      {
                        key: adapter.id,
                        type: 'button',
                        role: 'menuitem',
                        className: 'am-menu-item',
                        'data-active': String(idx === pickerIndex),
                        onMouseEnter: () => setPickerIndex(idx),
                        onClick: () => {
                          setPickerOpen(false);
                          onAddAgent(adapter);
                        },
                      },
                      h(AgentFace, { adapterId: adapter.id, size: 18 }),
                      h('span', { className: 'am-menu-label' }, displayAdapterName(adapter.id, adapter.title)),
                    ),
                  ),
                )
              : null,
          ),
        ),
      );
    }

    interface MeshComposerProps {
      sessionId: string;
      adapterId: string;
      adapterTitle?: string;
      busy?: boolean;
      cwd: string;
      promptCaps?: AmPromptCapabilities | null;
      commands?: AmComposerCommandItem[];
      queue: AmQueueItem[];
      controls?: AmNode;
      meter?: AmNode;
      swarmMode?: boolean;
      activeSwarm?: SwarmDetailView | null;
      swarmDraft?: AmSwarmDraft | null;
      onSend: (prompt: string, content: AmPromptContent[], attachments: AmDisplayAttachment[]) => void;
      onQueue: (item: AmQueueItem) => void;
      onSwarmSend?: (text: string, segments: AmMessageSegment[]) => void;
      onCancel: () => void;
      onSteer: (itemId: string) => void;
      onDequeue: (itemId: string) => void;
      onOpenSwarmDock?: () => void;
      onExitSwarm?: () => void;
    }

    function MeshComposer(props: MeshComposerProps) {
      const s = useMeshStore();
      const { sessionId, adapterId, busy, cwd, promptCaps } = props;
      const [draft, setDraft] = React.useState('');
      const [attachments, setAttachments] = React.useState<AmAttachment[]>([]);
      const [menu, setMenu] = React.useState<AmComposerMenu | null>(null);
      const [editingSlotId, setEditingSlotId] = React.useState<string | null>(null);
      const [error, setError] = React.useState('');
      const [dragging, setDragging] = React.useState(false);
      const composerRef = React.useRef<HTMLElement | null>(null);
      const editorRef = React.useRef<HTMLElement | null>(null);
      const popRef = React.useRef<HTMLElement | null>(null);
      const fileInputRef = React.useRef<HTMLInputElement | null>(null);
      useDismissPopover(
        Boolean(menu),
        (next) => {
          if (!next) setMenu(null);
        },
        composerRef,
      );
      const searchTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
      const searchSeq = React.useRef<number | null>(null);
      const composingRef = React.useRef<boolean | null>(null);
      const lastRangeRef = React.useRef<Range | null>(null);
      const editorSlotIdsRef = React.useRef<Set<string> | null>(null);
      if (searchSeq.current === null) searchSeq.current = 0;
      if (composingRef.current === null) composingRef.current = false;
      if (editorSlotIdsRef.current === null) editorSlotIdsRef.current = new Set();
      const swarmMode = Boolean(props.swarmMode);
      const activeSwarm = props.activeSwarm || null;
      const swarmDraft: AmSwarmDraft = props.swarmDraft || {
        active: false,
        permissionCeiling: 'workspace_full',
        slots: [],
      };
      const editingSlot = (swarmDraft.slots || []).find((slot) => slot.id === editingSlotId) || null;
      const canMentionAgents = Boolean(swarmMode || props.onSwarmSend);

      const clearEditorDom = (): void => {
        const el = editorRef.current;
        if (el) el.textContent = '';
        editorSlotIdsRef.current!.clear();
        lastRangeRef.current = null;
        setDraft('');
      };

      const saveCurrentSelection = (): void => {
        if (typeof window === 'undefined') return;
        const el = editorRef.current;
        const sel = window.getSelection?.();
        if (!el || !sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (el.contains(range.startContainer)) {
          lastRangeRef.current = range.cloneRange();
        }
      };

      const syncFromEditor = (options: { pruneRemovedSlots?: boolean } = {}): AmSerializedEditor => {
        const el = editorRef.current;
        if (!el) return { text: draft, segments: [], activeSlotIds: new Set<string>() };
        const serialized = serializeEditorNode(el, swarmDraft.slots || [], s.adapters);
        const hasPills = serialized.activeSlotIds.size > 0 || Boolean(el.querySelector?.('.am-mention-pill'));
        if (!serialized.text.trim() && !hasPills && el.childNodes.length > 0) {
          // Strip stray Chromium `<br>` left after clearing content so placeholder shows immediately.
          const onlyEmptyBreaks = Array.from(el.childNodes).every(
            (n) =>
              ((n.nodeType === 1 && (n as Element).tagName === 'BR') ||
                (n.nodeType === 3 && !(n.nodeValue || '').trim())),
          );
          if (onlyEmptyBreaks && serialized.text.replace(/\n/g, '').length === 0) {
            el.textContent = '';
            serialized.text = '';
            serialized.segments = [];
          }
        }
        setDraft(serialized.text);
        if (options.pruneRemovedSlots !== false) {
          for (const prevId of Array.from(editorSlotIdsRef.current!)) {
            if (!serialized.activeSlotIds.has(prevId)) {
              editorSlotIdsRef.current!.delete(prevId);
              if (editingSlotId === prevId) setEditingSlotId(null);
              s.removeSwarmSlot(sessionId, prevId);
            }
          }
        }
        return serialized;
      };

      React.useEffect(() => {
        editorRef.current?.focus?.();
      }, [sessionId, adapterId]);
      React.useEffect(() => {
        const el = editorRef.current;
        if (!el) return;
        const slots = swarmDraft.slots || [];
        const { labelById } = resolveSwarmSlots(slots);
        const slotById = new Map(slots.map((slot) => [slot.id, slot]));
        let mutated = false;
        const pills = el.querySelectorAll?.('.am-mention-pill[data-slot-id]') || [];
        for (const pill of pills) {
          const sid = pill.getAttribute('data-slot-id');
          if (!sid) continue;
          const slot = slotById.get(sid);
          if (!slot) {
            pill.remove();
            editorSlotIdsRef.current!.delete(sid);
            mutated = true;
            continue;
          }
          const label = labelById.get(sid) || slot.name || displayAdapterName(slot.adapterId);
          const meta = buildSlotMetaSummary(slot, s.adapters);
          updateMentionPillElement(pill as HTMLElement, {
            label,
            meta,
            open: editingSlotId === sid,
            title: `已选智能体：${label}${meta ? `（${meta}）` : ''}，点击重命名或配置模型/推理强度`,
          });
        }
        if (mutated || pills.length > 0) {
          syncFromEditor({ pruneRemovedSlots: false });
        }
      }, [swarmDraft.slots, editingSlotId, s.adapters]);
      React.useEffect(() => {
        const activeEl = popRef.current?.querySelector?.('[data-active="true"]');
        activeEl?.scrollIntoView?.({ block: 'nearest' });
      }, [menu?.index, menu?.kind]);
      React.useEffect(
        () => () => {
          if (searchTimer.current) clearTimeout(searchTimer.current);
        },
        [],
      );

      const addFiles = async (fileList: Iterable<File> | null | undefined): Promise<void> => {
        const next: AmAttachment[] = [];
        for (const file of Array.from(fileList || [])) {
          if (file.size > MAX_ATTACHMENT_BYTES) {
            setError(`「${file.name}」超过 8 MB 上限，未附加。`);
            continue;
          }
          if (file.type.startsWith('image/')) {
            const data = await readFileAsBase64(file);
            next.push({
              id: uid(),
              kind: 'image',
              name: file.name,
              mimeType: file.type,
              size: file.size,
              data,
              preview: `data:${file.type};base64,${data}`,
            });
            continue;
          }
          const filePath = hostPathFor(file);
          if (filePath) {
            next.push({
              id: uid(),
              kind: 'file',
              name: file.name,
              mimeType: file.type || undefined,
              size: file.size,
              path: filePath,
              cwd,
            });
            continue;
          }
          if (TEXT_LIKE.test(file.name) && file.size <= 256 * 1024) {
            next.push({
              id: uid(),
              kind: 'file',
              name: file.name,
              mimeType: file.type || 'text/plain',
              size: file.size,
              text: await file.text(),
              uri: `attachment://${encodeURIComponent(file.name)}`,
            });
            continue;
          }
          setError(`「${file.name}」无法附加：浏览器端没有本机路径，且不是可内嵌的文本文件。`);
        }
        if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
      };

      const buildMentionCandidates = (query: string): AmComposerMenuItem[] => {
        const q = String(query || '').toLowerCase();
        const items: AmComposerMenuItem[] = [];
        if (canMentionAgents) {
          if (activeSwarm) {
            if (!q || 'all'.startsWith(q) || '全体'.includes(q)) {
              items.push({
                entryKind: 'member',
                key: 'member:all',
                name: 'all',
                label: '@all',
                hint: '唤醒全部成员',
                adapterId,
              });
            }
            for (const member of sortMembersTree(activeSwarm.members || [])) {
              if (member.state === 'killed') continue;
              const adapterName = displayAdapterName(member.adapterId);
              if (
                !q ||
                member.name.toLowerCase().includes(q) ||
                adapterName.toLowerCase().includes(q)
              ) {
                items.push({
                  entryKind: 'member',
                  key: `member:${member.name}`,
                  name: member.name,
                  label: `@${member.name}`,
                  hint: `d${member.depth} · ${adapterName} · ${STATUS_LABELS[member.state] || member.state}`,
                  adapterId: member.adapterId,
                });
              }
            }
          }
          const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
          for (const adapter of readyAdapters) {
            const label = displayAdapterName(adapter.id, adapter.title);
            if (!q || adapter.id.toLowerCase().includes(q) || label.toLowerCase().includes(q)) {
              items.push({
                entryKind: 'adapter',
                key: `adapter:${adapter.id}`,
                adapter,
                label: `@${label}`,
                hint: swarmMode ? '指派此 Agent（可点击胶囊调模型）' : '选择此 Agent（自动开启协同）',
              });
            }
          }
        }
        return items;
      };

      const openMentionMenu = (trigger: AmCaretTriggerMention): void => {
        const { query } = trigger;
        const baseItems = buildMentionCandidates(query);
        // Never allow an open AgentSlotPopover to cover the `@` picker.
        setEditingSlotId(null);
        setMenu((prev) => {
          const sameQuery = prev && prev.kind === 'mention' && prev.query === query;
          const nextIndex =
            sameQuery && baseItems.length > 0
              ? Math.min((prev as AmComposerMenuMention).index, baseItems.length - 1)
              : 0;
          return {
            kind: 'mention',
            query,
            rangeInfo: trigger,
            items: baseItems,
            index: nextIndex,
            loading: Boolean(cwd),
          };
        });
        if (searchTimer.current) clearTimeout(searchTimer.current);
        if (!cwd) return;
        const seq = (searchSeq.current = (searchSeq.current || 0) + 1);
        searchTimer.current = setTimeout(async () => {
          const files = await searchProjectFiles(cwd, query);
          if (searchSeq.current !== seq) return;
          const fileItems: AmComposerMenuItem[] = files.map((file) => ({
            entryKind: 'file',
            key: `file:${file.path}`,
            path: file.path,
            label: file.path,
            hint: '项目文件',
          }));
          setMenu((prev) => {
            if (!prev || prev.kind !== 'mention' || prev.query !== query) return prev;
            const combined = [...baseItems, ...fileItems];
            const clampedIndex =
              combined.length > 0 ? Math.min(prev.index || 0, combined.length - 1) : 0;
            return { ...prev, items: combined, index: clampedIndex, loading: false };
          });
        }, 35);
      };

      const refreshTriggerFromCaret = (): void => {
        const el = editorRef.current;
        if (!el) return;
        const trigger = getCaretTriggerInfo(el);
        if (!trigger) {
          setMenu(null);
          return;
        }
        if (trigger.kind === 'mention') {
          openMentionMenu(trigger);
          return;
        }
        if (trigger.kind === 'command') {
          const query = trigger.query;
          const builtIn = [
            {
              name: 'swarm',
              description: activeSwarm
                ? '向当前协同发送任务（支持 @ 成员与模型配置）'
                : '启动 Swarm 多 Agent 协同模式',
            },
          ];
          const allCommands = [
            ...builtIn,
            ...(props.commands || []).filter((entry) => entry.name.toLowerCase() !== 'swarm'),
          ];
          const matched = allCommands.filter((entry) => entry.name.toLowerCase().startsWith(query));
          if (matched.length > 0) {
            setEditingSlotId(null);
            setMenu({
              kind: 'command',
              query,
              rangeInfo: trigger,
              index: 0,
              items: matched,
            });
            return;
          }
        }
        setMenu(null);
      };

      const handleEditorInput = () => {
        saveCurrentSelection();
        syncFromEditor();
        if (!composingRef.current) {
          refreshTriggerFromCaret();
        }
      };

      const insertNodeIntoEditor = (insertedNode: Node, rangeInfo: AmCaretTrigger | null): void => {
        const el = editorRef.current;
        if (!el || typeof document === 'undefined' || !insertedNode) return;
        el.focus();
        const sel = window.getSelection?.();
        let range: Range | null = null;
        if (
          rangeInfo &&
          rangeInfo.node &&
          el.contains(rangeInfo.node) &&
          rangeInfo.node.nodeType === 3
        ) {
          const maxLen = (rangeInfo.node.nodeValue || '').length;
          const start = Math.max(0, Math.min(rangeInfo.startOffset, maxLen));
          const end = Math.max(start, Math.min(rangeInfo.endOffset, maxLen));
          range = document.createRange();
          range.setStart(rangeInfo.node, start);
          range.setEnd(rangeInfo.node, end);
          range.deleteContents();
        } else if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).startContainer)) {
          range = sel.getRangeAt(0).cloneRange();
          range.deleteContents();
        } else if (lastRangeRef.current && el.contains(lastRangeRef.current.startContainer)) {
          range = lastRangeRef.current.cloneRange();
          range.deleteContents();
        } else {
          range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
        }

        const spaceNode = document.createTextNode(' ');
        range.insertNode(spaceNode);
        range.insertNode(insertedNode);

        const afterRange = document.createRange();
        afterRange.setStart(spaceNode, 1);
        afterRange.collapse(true);
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(afterRange);
        }
        lastRangeRef.current = afterRange.cloneRange();
      };

      const addAdapterMention = (adapter: AdapterDetailView, rangeInfo: AmCaretTrigger | null): void => {
        const slot = s.addSwarmSlot(sessionId, adapter.id);
        const latestSlots = s.getSwarmDraft(sessionId).slots || [];
        const { labelById } = resolveSwarmSlots(latestSlots);
        const label =
          (slot && labelById.get(slot.id)) || displayAdapterName(adapter.id, adapter.title);
        if (slot) editorSlotIdsRef.current!.add(slot.id);
        const pillEl = createMentionPillElement({
          kind: 'adapter',
          slotId: slot?.id || '',
          adapterId: adapter.id,
          label,
          meta: '',
          open: false,
        });
        if (pillEl) {
          insertNodeIntoEditor(pillEl, rangeInfo);
          syncFromEditor({ pruneRemovedSlots: false });
        } else {
          const token = `@${label}`;
          setDraft((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}${token} `);
        }
        setMenu(null);
        requestAnimationFrame(() => editorRef.current?.focus?.());
      };

      const applyMention = (item: AmComposerMenuItem): void => {
        if (!menu || !item) return;
        const rangeInfo = menu.rangeInfo || null;
        if (item.entryKind === 'adapter') {
          addAdapterMention(item.adapter, rangeInfo);
          return;
        }
        if (item.entryKind === 'member') {
          const pillEl = createMentionPillElement({
            kind: 'member',
            memberName: item.name,
            adapterId: item.adapterId || adapterId,
            label: `@${item.name}`,
          });
          if (pillEl) {
            insertNodeIntoEditor(pillEl, rangeInfo);
            syncFromEditor({ pruneRemovedSlots: false });
          } else {
            setDraft((prev) => `${prev}@${item.name} `);
          }
          setMenu(null);
          requestAnimationFrame(() => editorRef.current?.focus?.());
          return;
        }
        const mention = formatMention(item.path);
        if (typeof document !== 'undefined' && editorRef.current) {
          insertNodeIntoEditor(document.createTextNode(mention), rangeInfo);
          syncFromEditor({ pruneRemovedSlots: false });
        } else {
          setDraft((prev) => `${prev}${mention} `);
        }
        setMenu(null);
        requestAnimationFrame(() => editorRef.current?.focus?.());
      };

      const applyCommand = (command: AmComposerCommandItem): void => {
        if (!command) return;
        if (command.name === 'swarm') {
          if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
          clearEditorDom();
          setMenu(null);
          requestAnimationFrame(() => editorRef.current?.focus?.());
          return;
        }
        const el = editorRef.current;
        if (el) {
          el.textContent = `/${command.name} `;
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          const sel = window.getSelection?.();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
          }
          syncFromEditor({ pruneRemovedSlots: false });
        } else {
          setDraft(`/${command.name} `);
        }
        setMenu(null);
        requestAnimationFrame(() => editorRef.current?.focus?.());
      };

      const submit = (): void => {
        const serialized = editorRef.current
          ? serializeEditorNode(editorRef.current, swarmDraft.slots || [], s.adapters)
          : { text: draft, segments: [] };
        const text = serialized.text.trim();
        const segments = serialized.segments;
        if (!text && attachments.length === 0) return;
        if (/^\/swarm(?:\s|$)/i.test(text)) {
          const rest = text.replace(/^\/swarm\s*/i, '').trim();
          if (!rest) {
            if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
            clearEditorDom();
            setMenu(null);
            return;
          }
          setError('');
          clearEditorDom();
          setAttachments([]);
          setMenu(null);
          setEditingSlotId(null);
          props.onSwarmSend?.(rest, segments);
          return;
        }
        if ((swarmMode || (swarmDraft.slots || []).length > 0) && props.onSwarmSend) {
          setError('');
          clearEditorDom();
          setAttachments([]);
          setMenu(null);
          setEditingSlotId(null);
          props.onSwarmSend(text, segments);
          return;
        }
        const built = buildPromptContent(attachments, promptCaps);
        if (built.error !== undefined) {
          setError(built.error);
          return;
        }
        const prompt = [text, ...built.mentions].filter(Boolean).join(' ').trim();
        const display = attachments.map((item) => ({
          kind: item.kind,
          name: item.name,
          ...(item.preview ? { preview: item.preview } : {}),
        }));
        setError('');
        clearEditorDom();
        setAttachments([]);
        setMenu(null);
        if (busy) {
          props.onQueue({ id: uid(), text: prompt, content: built.blocks, attachments: display });
          return;
        }
        props.onSend(prompt, built.blocks, display);
      };

      const onKeyDown = (event: AmDomEvent): void => {
        const isComposing = Boolean(event.nativeEvent?.isComposing || composingRef.current);
        if (menu && menu.items.length > 0) {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setMenu((prev) =>
              prev && prev.items.length > 0
                ? { ...prev, index: (prev.index + 1) % prev.items.length }
                : prev,
            );
            return;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setMenu((prev) =>
              prev && prev.items.length > 0
                ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length }
                : prev,
            );
            return;
          }
          if ((event.key === 'Enter' || event.key === 'Tab') && !isComposing) {
            event.preventDefault();
            const item = menu.items[Math.min(menu.index, menu.items.length - 1)];
            if (menu.kind === 'mention') applyMention(item as AmComposerMenuItem);
            else applyCommand(item as AmComposerCommandItem);
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            setMenu(null);
            return;
          }
        }
        if (event.key === 'Enter' && !event.shiftKey && !isComposing) {
          event.preventDefault();
          submit();
        }
      };

      const onKeyUp = (event: AmDomEvent): void => {
        if (
          event.key === 'ArrowDown' ||
          event.key === 'ArrowUp' ||
          event.key === 'Enter' ||
          event.key === 'Tab' ||
          event.key === 'Escape'
        ) {
          return;
        }
        saveCurrentSelection();
        if (!composingRef.current) {
          refreshTriggerFromCaret();
        }
      };

      const onEditorClick = (event: AmDomEvent): void => {
        const pill = event.target?.closest?.('.am-mention-pill[data-slot-id]');
        if (pill) {
          event.preventDefault();
          event.stopPropagation();
          const sid = pill.getAttribute('data-slot-id');
          if (sid) {
            setMenu(null);
            setEditingSlotId((prev) => (prev === sid ? null : sid));
          }
          return;
        }
        saveCurrentSelection();
        refreshTriggerFromCaret();
      };

      const onEditorPaste = (event: AmDomEvent): void => {
        const files = Array.from(event.clipboardData?.files || []);
        if (files.length > 0) {
          event.preventDefault();
          void addFiles(files);
          return;
        }
        const plain = event.clipboardData?.getData?.('text/plain');
        if (typeof plain === 'string') {
          event.preventDefault();
          if (typeof document !== 'undefined' && editorRef.current) {
            const sel = window.getSelection?.();
            if (sel && sel.rangeCount > 0 && editorRef.current.contains(sel.getRangeAt(0).startContainer)) {
              const range = sel.getRangeAt(0);
              range.deleteContents();
              const textNode = document.createTextNode(plain);
              range.insertNode(textNode);
              range.setStartAfter(textNode);
              range.collapse(true);
              sel.removeAllRanges();
              sel.addRange(range);
              handleEditorInput();
            }
          }
        }
      };

      const renderMenu = (): AmNode => {
        if (!menu) return null;
        if (menu.kind === 'command') {
          return h(
            'div',
            { className: 'am-pop', ref: popRef, role: 'listbox', 'aria-label': '可用命令' },
            menu.items.length === 0
              ? h('div', { className: 'am-pop-empty' }, '没有可用命令')
              : menu.items.map((item, index) =>
                  h(
                    'button',
                    {
                      key: item.name,
                      type: 'button',
                      role: 'option',
                      className: 'am-pop-item',
                      'data-active': String(index === menu.index),
                      'aria-selected': String(index === menu.index),
                      onMouseDown: (e) => e.preventDefault(),
                      onMouseEnter: () => setMenu((prev) => (prev ? { ...prev, index } : prev)),
                      onClick: () => applyCommand(item),
                    },
                    h('span', null, `/${item.name}`),
                    h(
                      'span',
                      { className: 'am-menu-hint' },
                      item.description || item.input?.hint || '',
                    ),
                  ),
                ),
          );
        }

        const sectionLabel: Record<string, string> = {
          member: '当前协同成员（↑↓ 选择，Enter / Tab 插入）',
          adapter: swarmMode
            ? '本机智能体（↑↓ 选择，Enter / Tab 插入胶囊，可多次 @ 同类型）'
            : '本机智能体（↑↓ 选择，自动进入协同模式）',
          file: '项目文件',
        };
        let lastKind = '';
        const rows: AmNode[] = [];
        menu.items.forEach((item, index) => {
          if (item.entryKind !== lastKind) {
            lastKind = item.entryKind;
            if (canMentionAgents) {
              rows.push(
                h('div', { key: `sec-${lastKind}`, className: 'am-pop-section' }, sectionLabel[lastKind] || ''),
              );
            }
          }
          rows.push(
            h(
              'button',
              {
                key: item.key,
                type: 'button',
                role: 'option',
                className: 'am-pop-item',
                'data-active': String(index === menu.index),
                'aria-selected': String(index === menu.index),
                onMouseDown: (e) => e.preventDefault(),
                onMouseEnter: () => setMenu((prev) => (prev ? { ...prev, index } : prev)),
                onClick: () => applyMention(item),
              },
              item.entryKind === 'adapter'
                ? h(AgentFace, { adapterId: item.adapter.id, size: 18 })
                : item.entryKind === 'member'
                  ? h(AgentFace, { adapterId: item.adapterId, size: 18 })
                  : null,
              h('span', null, item.label),
              item.hint ? h('span', { className: 'am-menu-hint' }, item.hint) : null,
            ),
          );
        });
        if (menu.loading) {
          rows.push(h('div', { key: 'loading', className: 'am-pop-empty' }, '搜索项目文件…'));
        } else if (rows.length === 0) {
          rows.push(
            h(
              'div',
              { key: 'empty', className: 'am-pop-empty' },
              cwd ? '没有匹配的智能体、成员或项目文件' : '当前会话没有工作目录',
            ),
          );
        }
        return h('div', { className: 'am-pop', ref: popRef, role: 'listbox', 'aria-label': '选择智能体或文件' }, ...rows);
      };

      const placeholderText = swarmMode
        ? activeSwarm
          ? '输入协同指令，@成员 或 @智能体 派发任务（↑↓ 回车选择）…'
          : '输入协同目标，@ 选择智能体（↑↓ 回车确认），Enter 启动 Swarm'
        : busy
          ? 'Agent 处理中：Enter 入队，Shift+Enter 换行'
          : `向 ${displayAdapterName(adapterId, props.adapterTitle)} 发送消息（@ 智能体或文件，/swarm 协同）`;

      return h(
        React.Fragment,
        null,
        h(
          'div',
          {
            ref: composerRef,
            className: `am-composer${dragging ? ' am-drop' : ''}`,
            onDragOver: (event) => {
              event.preventDefault();
              setDragging(true);
            },
            onDragLeave: () => setDragging(false),
            onDrop: (event) => {
              event.preventDefault();
              setDragging(false);
              void addFiles(event.dataTransfer?.files);
            },
          },
        menu ? renderMenu() : null,
        editingSlot
          ? (() => {
              const resolvedDraft = resolveSwarmSlots(swarmDraft.slots || []);
              const slotIndex = (swarmDraft.slots || []).findIndex((item) => item.id === editingSlot.id);
              const suggestedName =
                (slotIndex >= 0 && resolvedDraft.slotsPayload[slotIndex]?.name) ||
                `${editingSlot.adapterId}-1`;
              return h(AgentSlotPopover, {
                slot: editingSlot,
                slotLabel: resolvedDraft.labelById.get(editingSlot.id) || '',
                suggestedName,
                onUpdate: (patch) => s.updateSwarmSlot(sessionId, editingSlot.id, patch),
                onRemove: () => {
                  setEditingSlotId(null);
                  s.removeSwarmSlot(sessionId, editingSlot.id);
                },
                onClose: () => setEditingSlotId(null),
              });
            })()
          : null,
        swarmMode
          ? h(SwarmComposerBar, {
              sessionId,
              activeSwarm,
              draftState: swarmDraft,
              editingSlotId,
              onEditSlot: (nextId) => {
                if (nextId) setMenu(null);
                setEditingSlotId(nextId);
              },
              onOpenDock: props.onOpenSwarmDock,
              onAddAgent: (adapter) => addAdapterMention(adapter, null),
              onExitSwarm: props.onExitSwarm,
            })
          : null,
        attachments.length > 0
          ? h(
              'div',
              { className: 'am-attach-row' },
              ...attachments.map((item) =>
                h(
                  'span',
                  { key: item.id, className: 'am-chip', title: item.path || item.name },
                  item.preview ? h('img', { src: item.preview, alt: '' }) : null,
                  h('span', { className: 'am-chip-name' }, item.name),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-chip-x',
                      title: '移除',
                      onClick: () =>
                        setAttachments((prev) => prev.filter((entry) => entry.id !== item.id)),
                    },
                    '×',
                  ),
                ),
              ),
            )
          : null,
        props.queue.length > 0
          ? h(
              'div',
              { className: 'am-queue' },
              ...props.queue.map((item) =>
                h(
                  'div',
                  { key: item.id, className: 'am-queue-row' },
                  h('span', null, '排队'),
                  h('span', { className: 'am-queue-text', title: item.text }, item.text || '(附件)'),
                  h(
                    'button',
                    { type: 'button', className: 'am-btn tiny', onClick: () => props.onSteer(item.id) },
                    '插队',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny danger',
                      onClick: () => props.onDequeue(item.id),
                    },
                    '移除',
                  ),
                ),
              ),
            )
          : null,
        h('div', {
          ref: editorRef,
          className: 'am-textarea am-editor',
          contentEditable: true,
          suppressContentEditableWarning: true,
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': placeholderText,
          'data-placeholder': placeholderText,
          'data-empty': String(!draft),
          onInput: handleEditorInput,
          onKeyDown,
          onKeyUp,
          onClick: onEditorClick,
          onMouseUp: saveCurrentSelection,
          onBlur: saveCurrentSelection,
          onCompositionStart: () => {
            composingRef.current = true;
          },
          onCompositionEnd: () => {
            composingRef.current = false;
            handleEditorInput();
          },
          onPaste: onEditorPaste,
        }),
        error ? h('div', { className: 'am-error-inline' }, error) : null,
        h(
          'div',
          { className: 'am-bar' },
          h(
            'div',
            { className: 'am-ctrl-group' },
            h(
              'button',
              {
                type: 'button',
                className: 'am-tool-btn icon-only',
                title: '附加图片或文件',
                onClick: () => fileInputRef.current?.click(),
              },
              '＋',
            ),
            h('input', {
              ref: fileInputRef,
              type: 'file',
              multiple: true,
              style: { display: 'none' },
              onChange: (event) => {
                void addFiles(event.target.files);
                event.target.value = '';
              },
            }),
            props.controls || null,
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            busy
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-send-circle',
                    title: '停止当前回合',
                    onClick: () => props.onCancel(),
                  },
                  '■',
                )
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-send-circle',
                    title: '发送',
                    disabled: !draft.trim() && attachments.length === 0,
                    onClick: submit,
                  },
                  '↑',
                ),
          ),
        ),
        ),
        h('div', { className: 'am-status-row' }, props.meter || null, h(ErrorRow)),
      );
    }

    const MERGE_STRATEGIES = [
      { id: 'merge', label: 'merge' },
      { id: 'ff-only', label: 'ff-only' },
      { id: 'squash', label: 'squash' },
    ];

    interface WorktreeActionsProps {
      sessionId: string;
      worktree?: boolean;
      onDiff: (text: string) => void;
      onMerge?: (result: AmMergeResult, dryRun: boolean) => void;
      onClosed?: () => void;
    }

    /** The single Diff / Merge / Close control set, shared by the takeover header and the board. */
    function WorktreeActions(props: WorktreeActionsProps) {
      const [strategy, setStrategy] = React.useState('merge');
      const [commitMessage, setCommitMessage] = React.useState('');
      const [pending, setPending] = React.useState('');

      const run = async (label: string, action: () => Promise<void>) => {
        if (pending) return;
        setPending(label);
        try {
          await action();
        } catch (error) {
          store.reportError(error, `${label}失败`);
        } finally {
          setPending('');
        }
      };

      const actions: AmNode[] = [];
      if (props.worktree) {
        actions.push(
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              disabled: Boolean(pending),
              onClick: () =>
                void run('读取 Diff', async () => props.onDiff(await loadSessionDiff(props.sessionId))),
            },
            'Diff',
          ),
          h(
            'select',
            {
              className: 'am-ghost-select',
              value: strategy,
              title: '合并策略',
              onChange: (event) => setStrategy(event.target.value),
            },
            ...MERGE_STRATEGIES.map((item) =>
              h('option', { key: item.id, value: item.id }, item.label),
            ),
          ),
          h('input', {
            className: 'am-ghost-input',
            value: commitMessage,
            placeholder: '提交信息（可选）',
            title: '合并提交信息',
            onChange: (event) => setCommitMessage(event.target.value),
          }),
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              disabled: Boolean(pending),
              onClick: () =>
                void run('合并预检', () =>
                  mergeSession(props.sessionId, {
                    dryRun: true,
                    strategy,
                    commitMessage: commitMessage.trim() || undefined,
                  }).then((result) => props.onMerge?.(result, true)),
                ),
            },
            '预检',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny primary',
              disabled: Boolean(pending),
              onClick: () =>
                void run('合并', () =>
                  mergeSession(props.sessionId, {
                    dryRun: false,
                    strategy,
                    commitMessage: commitMessage.trim() || undefined,
                  }).then((result) => props.onMerge?.(result, false)),
                ),
            },
            '合并',
          ),
        );
      }
      if (props.onClosed) {
        actions.push(
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny danger',
              disabled: Boolean(pending),
              onClick: () =>
                void run('关闭会话', async () => {
                  await closeAcpSession(props.sessionId, { worktree: props.worktree });
                  props.onClosed?.();
                }),
            },
            '关闭',
          ),
        );
      }
      return h('div', { className: 'am-ctrl-group' }, ...actions);
    }

    interface MeshConversationProps {
      sessionId: string;
      matched?: { sessionId?: string } | null;
      inPane?: boolean;
    }

    function MeshConversation(props: MeshConversationProps) {
      const s = useMeshStore();
      const sessionId = props.matched?.sessionId || props.sessionId;
      const active = s.targetFor(sessionId);      const [diffOpen, setDiffOpen] = React.useState(false);
      const [splitError, setSplitError] = React.useState('');

      const pair = `${sessionId}:${active}`;
      const adapter = s.adapters.find((a) => a.id === active);
      const boundSessionId = s.boundSessionByPair.get(pair);
      const liveView = boundSessionId
        ? s.sessions.find((v) => v.session?.id === boundSessionId)
        : null;
      const liveBoundSessionId =
        boundSessionId && liveView && liveView.session?.status !== 'closed' ? boundSessionId : '';
      const activeSwarm = s.findSwarmForSession(sessionId);
      const swarmDraft = s.getSwarmDraft(sessionId);
      const swarmMode = Boolean(activeSwarm || swarmDraft.active);
      const [swarmBusy, setSwarmBusy] = React.useState(false);
      const caps = extractCaps(adapter, liveView?.session);
      const isProbing = s.probingIds.has(active);
      const wsMode = s.getWorkspaceMode(sessionId);
      const busy = s.busyPairs.has(pair);
      const diffText = s.diffByPair.get(pair);
      const messages = s.messagesByPair.get(pair) || [];
      const cwd = liveView?.session?.cwd || resolveSessionCwd(appCtx, sessionId);
      const promptCaps = liveView?.session?.agentCapabilities?.promptCapabilities ?? null;
      const commands = s.commandsByPair.get(pair) || [];
      const queue = s.queueByPair.get(pair) || [];
      const plan = s.planByPair.get(pair) || [];
      const notices = s.noticesByPair.get(pair) || [];

      React.useEffect(() => {
        s.ensureProbed(active);
      }, [active]);

      React.useEffect(() => {
        if (!liveBoundSessionId && wsMode === 'inherit' && cwd) {
          s.prewarmAgent(active, cwd);
        }
      }, [active, liveBoundSessionId, wsMode, cwd]);

      const currentModelId =
        s.selectedModelByPair.get(pair) || adapter?.defaultModelId || caps.models?.currentId || '';
      const currentEffortId =
        s.selectedEffortByPair.get(pair) ||
        adapter?.defaultReasoningEffort ||
        caps.efforts?.currentId ||
        '';
      const currentModeId =
        s.selectedModeByPair.get(pair) || adapter?.defaultModeId || caps.modes?.currentId || '';
      const currentPermissionPolicy: AcpPermissionPolicy =
        s.selectedPermissionByPair.get(pair) ||
        asPermissionPolicy(liveView?.session?.metadata?.permissionPolicy) ||
        adapter?.permissionPolicy ||
        s.settings?.defaultPermissionPolicy ||
        'ask_user';

      const handleModelChange = async (nextModel: string) => {
        s.selectedModelByPair.set(pair, nextModel);
        s.notify();
        if (!liveBoundSessionId) return;
        try {
          const res = await setSessionModel(liveBoundSessionId, nextModel);
          if (res?.session) {
            s.mergeSessionView(res.session);
            s.notify();
          }
        } catch (error) {
          s.reportError(error, '切换模型失败');
        }
        if (s.sseState !== 'open') await s.refreshState();
      };

      const handleEffortChange = async (nextEffort: string) => {
        s.selectedEffortByPair.set(pair, nextEffort);
        s.notify();
        if (!liveBoundSessionId || !caps.efforts?.configId) return;
        try {
          const res = await setSessionConfigOption(liveBoundSessionId, caps.efforts.configId, nextEffort);
          if (res?.session) {
            s.mergeSessionView(res.session);
            s.notify();
          }
        } catch (error) {
          s.reportError(error, '切换思考强度失败');
        }
        if (s.sseState !== 'open') await s.refreshState();
      };

      const handleModeChange = async (nextMode: string) => {
        s.selectedModeByPair.set(pair, nextMode);
        s.notify();
        if (!liveBoundSessionId) return;
        try {
          const res = await setSessionMode(liveBoundSessionId, nextMode);
          if (res?.session) {
            s.mergeSessionView(res.session);
            s.notify();
          }
        } catch (error) {
          s.reportError(error, '切换运行模式失败');
        }
        if (s.sseState !== 'open') await s.refreshState();
      };

      const handlePermissionChange = async (nextPolicy: AcpPermissionPolicy) => {
        s.selectedPermissionByPair.set(pair, nextPolicy);
        s.notify();
        if (liveBoundSessionId) {
          try {
            const res = await setSessionPermissionPolicy(liveBoundSessionId, nextPolicy);
            if (res?.session) {
              s.mergeSessionView(res.session);
              s.notify();
            }
          } catch (error) {
            s.reportError(error, '切换权限策略失败');
          }
        }
        await persistBinding(sessionId, active, { permissionPolicy: nextPolicy });
        if (s.sseState !== 'open') await s.refreshState();
      };

      const cancelTurn = async () => {
        if (!liveBoundSessionId) return;
        try {
          await cancelSession(liveBoundSessionId);
        } catch (error) {
          s.reportError(error, '中断失败');
        }
      };

      const closeConversation = async () => {
        if (liveBoundSessionId) {
          try {
            await closeAcpSessionSafe(liveBoundSessionId, { worktree: Boolean(liveView?.worktree) });
          } catch (error) {
            s.reportError(error, '关闭会话失败');
          }
        }
        await s.setTarget(sessionId, 'dsh');
      };

      const relatedApprovals = s.pendingApprovals.filter(
        (a) => (liveBoundSessionId && a.sessionId === liveBoundSessionId) || a.adapterId === active,
      );

      const pickAgent = (adapterId: string) => {
        if (adapterId === active) return;
        const keepSwarmTakeover = Boolean(swarmMode);
        if (s.messageCount(sessionId) === 0) {
          void s.setTarget(sessionId, adapterId, { takeover: keepSwarmTakeover });
          return;
        }
        void startConversation({ adapterId, baseSessionId: sessionId, workspaceMode: wsMode });
      };

      const exitSwarmMode = () => {
        if (active === 'dsh' && !liveBoundSessionId && s.messageCount(sessionId) === 0) {
          void s.setTarget(sessionId, 'dsh');
        }
      };

      const openSwarmDock = (tab = 'graph', memberName: string | null = null) => {
        const targetSwarmId = activeSwarm?.swarm?.id || s.swarms[0]?.swarm?.id || null;
        setSplitError(
          openRightPane({
            mode: 'swarm',
            dshSessionId: sessionId,
            swarmId: targetSwarmId,
            tab,
            memberName,
          }),
        );
      };

      const handleSwarmSend = async (text: string, segments: AmMessageSegment[] = []) => {
        const cleanText = String(text || '').trim();
        if (!cleanText || swarmBusy) return;
        setSwarmBusy(true);
        const { slotsPayload } = resolveSwarmSlots(swarmDraft.slots || []);
        const userMessagePayload: AmMessageInput = {
          role: 'user',
          text: cleanText,
          ...(Array.isArray(segments) && segments.length > 0 ? { segments } : {}),
        };
        const explicitModelId = s.selectedModelByPair.get(pair) || adapter?.defaultModelId || '';
        const explicitEffortId =
          s.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort || '';
        const explicitModeId = s.selectedModeByPair.get(pair) || adapter?.defaultModeId || '';
        try {
          if (!activeSwarm) {
            const readyAdapterIds = s.adapters
              .filter((a) => a.found && a.enabled)
              .map((a) => a.id);
            const payload: AmSwarmStartInput = {
              goal: cleanText,
              permissionCeiling: swarmDraft.permissionCeiling || 'workspace_full',
              allowedAdapters: readyAdapterIds,
              ...(slotsPayload.length > 0 ? { slots: slotsPayload } : {}),
              ...(liveBoundSessionId
                ? { coordinatorSessionId: liveBoundSessionId }
                : {
                    coordinatorAdapterId: active,
                    cwd: cwd || undefined,
                    ...(explicitModelId ? { coordinatorModelId: explicitModelId } : {}),
                    ...(explicitEffortId ? { coordinatorReasoningEffort: explicitEffortId } : {}),
                    ...(explicitModeId ? { coordinatorModeId: explicitModeId } : {}),
                    coordinatorPermissionPolicy: currentPermissionPolicy || undefined,
                  }),
            };
            s.appendMessage(pair, userMessagePayload);
            const detail = await s.startSwarm(payload);
            if (detail?.coordinatorSessionId) {
              s.boundSessionByPair.set(pair, detail.coordinatorSessionId);
              await persistBinding(sessionId, active, {
                acpSessionId: detail.coordinatorSessionId,
                title: cleanText.slice(0, 28) || displayAdapterName(active),
                cwd: detail.swarm?.projectId || cwd || '',
                workspaceMode: wsMode,
                modelId: currentModelId,
                reasoningEffort: currentEffortId,
                modeId: currentModeId,
                permissionPolicy: currentPermissionPolicy,
              });
            }
            s.appendMessage(pair, {
              role: 'tool',
              text: `已启动 Swarm 协同（${(detail.members || []).length} 成员），可在右侧看板实时查看协作图、留言板与子 Agent 过程。`,
              status: 'completed',
            });
            s.setSwarmDraft(sessionId, { active: false, slots: [] });
            openRightPane({
              mode: 'swarm',
              dshSessionId: sessionId,
              swarmId: detail.swarm.id,
              tab: 'graph',
            });
            if (s.sseState !== 'open') await s.refreshState();
            return;
          }

          const mentionedMembers = parseMentionedMembers(cleanText, activeSwarm.members || []);
          s.appendMessage(pair, userMessagePayload);

          if (slotsPayload.length === 1 && mentionedMembers.length === 0) {
            const single = slotsPayload[0];
            const spawned = await s.spawnSwarmMember(activeSwarm.swarm.id, {
              adapterId: single.adapterId,
              brief: cleanText,
              ...(single.name ? { name: single.name } : {}),
              ...(single.model ? { model: single.model } : {}),
              ...(single.reasoningEffort ? { reasoningEffort: single.reasoningEffort } : {}),
              ...(single.permission ? { permission: single.permission } : {}),
              ...(single.workspaceMode ? { workspaceMode: single.workspaceMode } : {}),
            });
            s.appendMessage(pair, {
              role: 'tool',
              text: `已向 @${spawned?.name || displayAdapterName(single.adapterId)}（${displayAdapterName(single.adapterId)}${single.model ? ` · ${single.model}` : ''}${single.reasoningEffort ? ` · ${localizeOption(EFFORT_LABELS, single.reasoningEffort, single.reasoningEffort)}` : ''}）直接派发任务`,
              status: 'completed',
            });
            s.setSwarmDraft(sessionId, { slots: [] });
            openSwarmDock('activity', spawned?.name || null);
            return;
          }

          await s.swarmAction(activeSwarm.swarm.id, '/send', {
            body: cleanText,
            mentions: mentionedMembers.length > 0 ? mentionedMembers : [SWARM_COORDINATOR],
            ...(slotsPayload.length > 0 ? { slots: slotsPayload } : {}),
          });
          s.appendMessage(pair, {
            role: 'tool',
            text: `已发送协同指令至 ${
              mentionedMembers.length > 0
                ? mentionedMembers.map((m) => `@${m}`).join('、')
                : '@coordinator'
            }`,
            status: 'completed',
          });
          s.setSwarmDraft(sessionId, { slots: [] });
          if (s.sseState !== 'open') await s.refreshSwarms();
        } catch (error) {
          s.reportServerError(error, activeSwarm ? '发送协同指令失败' : '启动 Swarm 失败');
        } finally {
          setSwarmBusy(false);
        }
      };

      const composerControls = h(
        React.Fragment,
        null,
        h(AgentSwitch, {
          current: active,
          onPick: pickAgent,
          onEnd: () => void closeConversation(),
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'am-tool-btn',
            'data-on': String(swarmMode),
            title: activeSwarm
              ? '当前会话正在进行 Swarm 协同，点击打开右侧协同看板'
              : '开启 / 关闭 Swarm 多 Agent 协同模式',
            onClick: () => {
              if (activeSwarm) {
                openSwarmDock('graph');
                return;
              }
              const nextActive = !swarmDraft.active;
              s.setSwarmDraft(sessionId, { active: nextActive });
              if (!nextActive) exitSwarmMode();
            },
          },
          activeSwarm ? '⚡ 协同中' : '⚡ 协同',
        ),
        h(ModelConfigSwitch, {
          caps,
          isProbing,
          currentModelId,
          currentEffortId,
          currentModeId,
          onModelChange: (nextModel) => void handleModelChange(nextModel),
          onEffortChange: (nextEffort) => void handleEffortChange(nextEffort),
          onModeChange: (nextMode) => void handleModeChange(nextMode),
        }),
        h(PermissionSwitch, {
          value: currentPermissionPolicy,
          onChange: (nextPolicy: AcpPermissionPolicy | AmDomEvent) => {
            if (typeof nextPolicy === 'string') void handlePermissionChange(nextPolicy);
          },
        }),
        !liveBoundSessionId
          ? h(WorktreeToggle, {
              mode: wsMode,
              onChange: (mode: string | AmDomEvent) => {
                if (mode === 'inherit' || mode === 'worktree') s.setWorkspaceMode(sessionId, mode);
              },
            })
          : null,
      );

      return h(
        'div',
        { className: `am-mesh am-root${props.inPane ? ' am-mesh-pane' : ''}` },
        liveView?.worktree && liveBoundSessionId
          ? h(
              'div',
              { className: 'am-mesh-head' },
              h(
                'span',
                { className: 'am-mesh-id' },
                h(BranchIcon, { size: 14 }),
                h('span', null, liveView.worktree.branch),
              ),
              h(
                'div',
                { className: 'am-ctrl-group' },
                h(WorktreeActions, {
                  sessionId: liveBoundSessionId,
                  worktree: true,
                  onDiff: (text) => {
                    s.diffByPair.set(pair, text);
                    setDiffOpen(true);
                    s.notify();
                  },
                  onMerge: (result, dryRun) =>
                    s.appendMessage(pair, {
                      role: 'tool',
                      text: describeMerge(result, dryRun),
                    }),
                }),
              ),
            )
          : null,
        activeSwarm && !props.inPane
          ? h(
              'div',
              { className: 'am-swarm-strip' },
              h(
                'div',
                { className: 'am-swarm-strip-main' },
                h(StatusPill, { status: activeSwarm.swarm.status }),
                h('strong', null, shorten(activeSwarm.swarm.title || activeSwarm.swarm.goal || 'Swarm 协同', 36)),
                h(
                  'span',
                  { className: 'am-dim' },
                  `${(activeSwarm.members || []).length} 成员${
                    (activeSwarm.members || []).some((m) => m.depth >= 2)
                      ? `（含 ${(activeSwarm.members || []).filter((m) => m.depth >= 2).length} 子 Agent）`
                      : ''
                  } · 预算 ${activeSwarm.budget?.used ?? 0}/${activeSwarm.budget?.limit ?? 0}`,
                ),
              ),
              h(
                'div',
                { className: 'am-ctrl-group' },
                h(
                  'button',
                  { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('graph') },
                  '协作图',
                ),
                h(
                  'button',
                  { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('board') },
                  `看板 (${(activeSwarm.board || []).length})`,
                ),
                h(
                  'button',
                  { type: 'button', className: 'am-btn tiny', onClick: () => openSwarmDock('activity') },
                  '子 Agent 过程',
                ),
              ),
            )
          : null,
        plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
        splitError ? h('div', { className: 'am-error-inline' }, splitError) : null,
        h(NoticeRows, { notices, onDismiss: (id) => s.dismissNotice(pair, id) }),
        messages.length > 0
          ? h(TranscriptView, { messages, adapterId: active, busy: busy || swarmBusy })
          : h(
              'div',
              { className: 'am-empty' },
              `直接与 ${displayAdapterName(active, adapter?.title)} 对话，上下文独立保存。`,
            ),
        diffOpen && diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
        relatedApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: relatedApprovals }) : null,
        h(MeshComposer, {
          sessionId,
          adapterId: active,
          adapterTitle: adapter?.title,
          pair,
          busy: busy || swarmBusy,
          cwd,
          promptCaps,
          commands,
          queue,
          swarmMode,
          activeSwarm,
          swarmDraft,
          onOpenSwarmDock: () => openSwarmDock('graph'),
          onExitSwarm: exitSwarmMode,
          onSwarmSend: (text, segments) => void handleSwarmSend(text, segments),
          controls: composerControls,
          meter: h(UsageMeter, {
            usage: s.usageByPair.get(pair),
            totals: s.tokenTotalsByPair.get(pair),
            stats: s.statsByPair.get(pair),
          }),
          onSend: (text, content, attachments) =>
            void sendToExternalAgent({
              sessionKey: sessionId,
              adapterId: active,
              prompt: text,
              content,
              attachments,
              cwd,
            }),
          onQueue: (item) => s.enqueue(pair, item),
          onDequeue: (id) => s.dequeue(pair, id),
          onSteer: (id) =>
            void steerQueuedItem({ sessionKey: sessionId, adapterId: active, cwd, itemId: id }),
          onCancel: () => void cancelTurn(),
        }),
      );
    }

    function RightPaneTabTitle() {
      const swarmCount = useMeshStore((s) => s.swarms.length);
      return h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h(AgentMeshNavIcon, { size: 15 }),
        h('span', null, swarmCount > 0 ? `协同看板 (${swarmCount})` : '协同看板'),
      );
    }

    interface RightPaneSwarmProps {
      sessionId?: string | null;
    }

    function RightPaneSwarm(_props: RightPaneSwarmProps) {
      const s = useMeshStore();
      const [boardFilter, setBoardFilter] = React.useState('all');
      const [boardMember, setBoardMember] = React.useState<string | null>('');
      const [boardQuery, setBoardQuery] = React.useState('');
      const [postText, setPostText] = React.useState('');
      const [postTarget, setPostTarget] = React.useState(SWARM_COORDINATOR);
      const [pending, setPending] = React.useState('');
      const [diffState, setDiffState] = React.useState({ member: '', text: '' });
      const [addOpen, setAddOpen] = React.useState(false);
      const [newAdapterId, setNewAdapterId] = React.useState('');
      const [newName, setNewName] = React.useState('');
      const [newModel, setNewModel] = React.useState('');
      const [newEffort, setNewEffort] = React.useState('');
      const [newPerm, setNewPerm] = React.useState('workspace_full');
      const [newWs, setNewWs] = React.useState('worktree');
      const [newBrief, setNewBrief] = React.useState('');
      const [goalExpanded, setGoalExpanded] = React.useState(false);

      React.useEffect(() => {
        void s.refreshSwarms();
      }, []);

      const detail =
        s.swarms.find((entry) => entry.swarm.id === s.rightSwarmId) || s.swarms[0] || null;
      const tab = s.rightSwarmTab || 'graph';
      const setTab = (nextTab: string) => s.setRightPaneState({ tab: nextTab });

      const orderedMembers = detail ? sortMembersTree(detail.members || []) : [];
      const inspectedMember =
        orderedMembers.find((m) => m.name === s.rightInspectMember) ||
        orderedMembers.find((m) => m.state === 'working') ||
        orderedMembers[0] ||
        null;

      React.useEffect(() => {
        if (tab === 'activity' && inspectedMember?.sessionId) {
          void s.loadSessionHistory(inspectedMember.sessionId);
        }
      }, [tab, inspectedMember?.sessionId]);

      const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
      const effectiveAddAdapterId = newAdapterId || readyAdapters[0]?.id || '';
      const addAdapter = readyAdapters.find((a) => a.id === effectiveAddAdapterId) || null;
      const addCaps = extractCaps(addAdapter, null);

      React.useEffect(() => {
        if (addOpen && effectiveAddAdapterId) s.ensureProbed(effectiveAddAdapterId);
      }, [addOpen, effectiveAddAdapterId]);

      const run = async (label: string, action: () => Promise<void>) => {
        if (pending) return;
        setPending(label);
        try {
          await action();
        } catch (error) {
          s.reportServerError(error, `${label}失败`);
        } finally {
          setPending('');
        }
      };

      const inspectMember = (memberName: string, nextTab = 'activity') => {
        s.setRightPaneState({ tab: nextTab, memberName });
        const target = orderedMembers.find((m) => m.name === memberName);
        if (target?.sessionId) void s.loadSessionHistory(target.sessionId);
      };

      const openMemberBoard = (memberName: string) => {
        setBoardMember(memberName);
        setTab('board');
      };

      const openMemberDiff = (member: SwarmMemberRecord) => {
        const memberSessionId = member.sessionId;
        if (!memberSessionId) return;
        void run('读取 Diff', async () => {
          const text = await loadSessionDiff(memberSessionId);
          setDiffState({ member: member.name, text });
        });
      };

      if (!detail) {
        const runningSessions = s.sessions.filter((v) => v.session?.status !== 'closed');
        const listSnap = getSessionsService()?.list?.getSnapshot?.();
        const archivedIds = getArchivedDshSessionIds();
        const closeRunningSession = (view: MeshSessionView, linkedDshId: string) =>
          void run('关闭会话', async () => {
            await closeAcpSessionSafe(view.session.id, { worktree: Boolean(view.worktree) });
            if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === view.session.id) {
              await clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
            }
            if (s.sseState !== 'open') await s.refreshState();
          });

        return h(
          'div',
          { className: 'am-dock-body' },
          h(
            'div',
            { className: 'am-empty-card' },
            '当前没有进行中的 Swarm 协同。在左侧聊天框点击「⚡ 协同」或输入 /swarm 任务目标 即可一键启动。',
          ),
          runningSessions.length > 0
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('div', { className: 'am-group-title' }, `运行中的 Agent 会话 (${runningSessions.length})`),
                ...runningSessions.map((view) => {
                  const linkedDshId = s.findDshSessionByAcpSession(view.session.id);
                  const canOpen = Boolean(
                    linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds),
                  );
                  const adapterTitle = displayAdapterName(view.session.adapterId);
                  const linkedTitle = canOpen
                    ? listSnap?.byId?.[linkedDshId]?.displayTitle ||
                      listSnap?.byId?.[linkedDshId]?.title ||
                      s.bindings[linkedDshId]?.title ||
                      ''
                    : '';
                  const locationText = view.worktree
                    ? `工作树 ${view.worktree.branch}`
                    : view.session.cwd;
                  const hintParts = [];
                  if (linkedTitle && linkedTitle !== adapterTitle) hintParts.push(linkedTitle);
                  if (locationText) hintParts.push(locationText);
                  if (!canOpen) hintParts.push('独立后台会话');

                  return h(
                    'div',
                    {
                      key: view.session.id,
                      className: 'am-tree-row',
                      'data-clickable': canOpen ? 'true' : undefined,
                      title: canOpen ? '点击跳转到关联对话' : '未关联到活跃对话窗口，可直接关闭',
                      onClick: canOpen
                        ? () =>
                            openDshSession(linkedDshId, {
                              adapterId: view.session.adapterId,
                              acpSessionId: view.session.id,
                            })
                        : undefined,
                    },
                    h(
                      'div',
                      { className: 'am-tree-row-head' },
                      h(
                        'div',
                        { className: 'am-row-title' },
                        h(AgentFace, { adapterId: view.session.adapterId, size: 16 }),
                        adapterTitle,
                        h(StatusPill, { status: view.session.status }),
                      ),
                      h(
                        'div',
                        { className: 'am-tree-row-actions' },
                        canOpen
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'am-btn tiny',
                                onClick: (e) => {
                                  e.stopPropagation();
                                  openDshSession(linkedDshId, {
                                    adapterId: view.session.adapterId,
                                    acpSessionId: view.session.id,
                                  });
                                },
                              },
                              '打开',
                            )
                          : null,
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-btn tiny danger',
                            disabled: Boolean(pending),
                            onClick: (e) => {
                              e.stopPropagation();
                              closeRunningSession(view, linkedDshId);
                            },
                          },
                          '关闭',
                        ),
                      ),
                    ),
                    h('div', { className: 'am-row-hint' }, hintParts.join(' · ')),
                  );
                }),
              )
            : null,
        );
      }

      const swarm = detail.swarm;
      const budget = detail.budget || { used: 0, limit: 0, remaining: 0 };
      const percent = budget.limit > 0 ? Math.min(100, Math.round((budget.used / budget.limit) * 100)) : 0;
      const warnings = s.swarmWarnings.get(swarm.id) || [];
      const restores = detail.pendingRestores || [];
      const memberByName = new Map(orderedMembers.map((m) => [m.name, m]));
      const depthLabel = (depth: number) => (depth === 0 ? '协调者' : depth === 1 ? '成员' : '子 Agent');

      const sendPost = (targetOverride?: string) =>
        run('发送留言', async () => {
          const body = postText.trim();
          if (!body) return;
          const parsed = parseMentionedMembers(body, detail.members || []);
          const mentions =
            parsed.length > 0
              ? parsed
              : [targetOverride || postTarget || SWARM_COORDINATOR];
          await s.swarmAction(swarm.id, '/send', { body, mentions });
          setPostText('');
        });

      const spawnNewMember = () =>
        run('派发成员', async () => {
          if (!effectiveAddAdapterId || !newBrief.trim()) return;
          const res = await s.spawnSwarmMember(swarm.id, {
            adapterId: effectiveAddAdapterId,
            brief: newBrief.trim(),
            ...(newName.trim() ? { name: newName.trim() } : {}),
            ...(newModel ? { model: newModel } : {}),
            ...(newEffort ? { reasoningEffort: newEffort } : {}),
            permission: newPerm,
            workspaceMode: newWs,
          });
          setNewName('');
          setNewBrief('');
          setAddOpen(false);
          if (res?.name) inspectMember(res.name, 'activity');
        });

      const filteredPosts = (detail.board || []).filter((post) => {
        if (boardFilter === 'attention') {
          const important =
            post.priority === 'urgent' ||
            post.kind === 'blocker' ||
            post.kind === 'question' ||
            post.kind === 'review_request';
          if (!important) return false;
        }
        if (boardMember) {
          const hit =
            post.sender === boardMember ||
            (post.mentions || []).includes(boardMember) ||
            (post.mentions || []).includes('all');
          if (!hit) return false;
        }
        if (boardQuery.trim()) {
          const q = boardQuery.trim().toLowerCase();
          const hay = `#${post.seq} ${post.sender || ''} ${(post.mentions || []).join(' ')} ${post.kind} ${post.body}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const renderMemberCard = (member: SwarmMemberRecord, compact: boolean) => {
        const signals = memberSignals(member, detail, s);
        const lines: Array<[string, string]> = [];
        if (signals.doing) lines.push(['doing', `在做：${signals.doing}`]);
        if (signals.plan) lines.push(['plan', `计划：${signals.plan}`]);
        if (signals.blocked) lines.push(['blocked', signals.blocked]);
        if (signals.waitingFor) lines.push(['waiting', `等 @${signals.waitingFor}`]);
        if (member.lastError) lines.push(['blocked', `错误：${member.lastError}`]);

        return h(
          'div',
          {
            key: member.name,
            className: 'am-tree-row',
            'data-depth': String(Math.min(2, Number(member.depth) || 0)),
            'data-selected': String(inspectedMember?.name === member.name && tab === 'activity'),
          },
          h(
            'div',
            { className: 'am-row-main', style: { gap: '8px' } },
            h(AgentFace, { adapterId: member.adapterId, size: 18 }),
            h(
              'div',
              { className: 'am-row-text' },
              h(
                'div',
                { className: 'am-row-title', style: { flexWrap: 'wrap' } },
                `@${member.name}`,
                h('span', { className: 'am-tag' }, depthLabel(member.depth)),
                h(StatusPill, { status: member.state }),
              ),
              h(
                'div',
                { className: 'am-row-hint' },
                [
                  displayAdapterName(member.adapterId),
                  member.model || null,
                  member.reasoningEffort
                    ? `推理:${localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort)}`
                    : null,
                  member.spawnedBy ? `由 @${member.spawnedBy} 分发` : null,
                  member.branch ? `工作树 ${member.branch}` : null,
                ]
                  .filter(Boolean)
                  .join(' · '),
              ),
            ),
          ),
          ...lines.map(([kind, text], idx) =>
            h('div', { key: idx, className: 'am-line', 'data-kind': kind, title: text }, text),
          ),
          h(
            'div',
            { className: 'am-ctrl-group', style: { marginTop: '2px' } },
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                onClick: () => inspectMember(member.name, 'activity'),
              },
              '实时过程',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                onClick: () => openMemberBoard(member.name),
              },
              '看板',
            ),
            member.branch && member.sessionId
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    disabled: Boolean(pending),
                    onClick: () => openMemberDiff(member),
                  },
                  'Diff',
                )
              : null,
            !compact && member.role !== 'coordinator' && member.state !== 'killed'
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    disabled: Boolean(pending),
                    title: '保留工作树并轮换到全新上下文会话',
                    onClick: () =>
                      void run('轮换会话', async () => {
                        await s.swarmAction(
                          swarm.id,
                          `/members/${encodeURIComponent(member.name)}/rollover`,
                          {},
                        );
                        await s.refreshSwarms();
                      }),
                  },
                  '轮换',
                )
              : null,
            !compact && member.role !== 'coordinator' && member.state !== 'killed'
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny danger',
                    disabled: Boolean(pending),
                    title: '停止该成员及其分发的子 Agent（保留工作树）',
                    onClick: () =>
                      void run('移除成员', async () => {
                        await s.swarmAction(
                          swarm.id,
                          `/members/${encodeURIComponent(member.name)}/retire`,
                          {},
                        );
                        await s.refreshSwarms();
                      }),
                  },
                  '移除',
                )
              : null,
          ),
        );
      };

      const inspectedFeed = inspectedMember?.sessionId
        ? s.sessionFeedBySessionId.get(inspectedMember.sessionId) || []
        : [];
      const inspectedActivity = inspectedMember?.sessionId
        ? s.activityBySession.get(inspectedMember.sessionId) || null
        : null;
      const inspectedPlan = inspectedActivity?.plan || [];

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'am-dock-head' },
          h(
            'div',
            { className: 'am-row-text' },
            s.swarms.length > 1
              ? h(
                  'select',
                  {
                    className: 'am-select',
                    value: swarm.id,
                    style: { maxWidth: '100%' },
                    onChange: (e) => s.setRightPaneState({ swarmId: e.target.value, memberName: null }),
                  },
                  ...s.swarms.map((entry) =>
                    h(
                      'option',
                      { key: entry.swarm.id, value: entry.swarm.id },
                      shorten(entry.swarm.title || entry.swarm.goal || entry.swarm.id, 30),
                    ),
                  ),
                )
              : h(
                  'div',
                  { className: 'am-row-title' },
                  shorten(swarm.title || swarm.goal || swarm.id, 26),
                  h(StatusPill, {
                    status: swarm.status,
                    title: swarm.attentionReason || STATUS_LABELS[swarm.status] || swarm.status,
                  }),
                ),
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            h(
              'span',
              { className: 'am-meter', title: `唤醒预算 ${budget.used}/${budget.limit}` },
              h('span', { className: 'am-meter-bar' }, h('span', { className: 'am-meter-fill', style: { width: `${percent}%` } })),
              h('span', null, `${budget.used}/${budget.limit}`),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                disabled: Boolean(pending),
                onClick: () =>
                  void run('补充预算', async () => {
                    const res = await s.swarmAction(swarm.id, '/refill', {});
                    s.patchSwarm(swarm.id, { budget: res.budget, swarm: res.swarm || swarm });
                    s.notify();
                  }),
              },
              '+20',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny danger',
                disabled: Boolean(pending),
                onClick: () =>
                  void run('关闭协同', async () => {
                    await s.swarmAction(swarm.id, '/shutdown', {});
                    s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm.id);
                    const coordId = detail.coordinatorSessionId;
                    if (coordId) {
                      const linkedDshId = s.findDshSessionByAcpSession(coordId);
                      if (!linkedDshId || !isDshSessionOpenable(linkedDshId)) {
                        await closeAcpSessionSafe(coordId, { worktree: false });
                      }
                    }
                    s.notify();
                  }),
              },
              '关闭',
            ),
          ),
        ),
        ...warnings.map((msg, i) =>
          h('div', { key: i, className: 'am-notice-row', 'data-severity': 'warning' }, msg),
        ),
        restores.length > 0
          ? h(
              'div',
              { className: 'am-restores', title: '关闭协同后自动恢复原默认模型/推理强度' },
              `关闭时将自动恢复 ${restores.length} 项 CLI 持久化偏好`,
            )
          : null,
        h(
          'div',
          { className: 'am-dock-tabs' },
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'graph'), onClick: () => setTab('graph') },
            '协作图',
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'board'), onClick: () => setTab('board') },
            `看板 (${(detail.board || []).length})`,
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'members'), onClick: () => setTab('members') },
            `成员 (${orderedMembers.length})`,
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'activity'), onClick: () => setTab('activity') },
            '实时过程',
          ),
        ),
        tab === 'graph'
          ? (() => {
              const goalText = String(swarm.goal || '').trim();
              const charterText = String(swarm.charter || '').trim();
              const goalLong = goalText.length > 160 || goalText.split('\n').length > 3;
              const joinGroups = detail.joinGroups || [];
              const pausedEdges = (detail.edges || []).filter((e) => e.paused).length;
              const workingCount = orderedMembers.filter((m) => m.state === 'working').length;
              const waitingCount = orderedMembers.filter((m) => m.state === 'waiting').length;
              const activeCount = orderedMembers.filter((m) => m.state !== 'killed').length;
              const boardCount = (detail.board || []).length;
              const headSeq = swarm.boardHeadSeq || boardCount;
              return h(
                'div',
                { className: 'am-dock-body' },
                h(
                  'div',
                  { className: 'am-topo-overview' },
                  goalText
                    ? h(
                        'div',
                        { className: 'am-topo-section' },
                        h(
                          'div',
                          { className: 'am-topo-section-head' },
                          h('span', { className: 'am-topo-label' }, '协同目标 · Goal'),
                          goalLong
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'am-btn tiny',
                                  onClick: () => setGoalExpanded((v) => !v),
                                },
                                goalExpanded ? '收起' : '展开',
                              )
                            : null,
                        ),
                        h(
                          'div',
                          {
                            className: 'am-topo-goal-text',
                            'data-clamped': String(goalLong && !goalExpanded),
                            title: goalText,
                          },
                          goalText,
                        ),
                      )
                    : null,
                  charterText
                    ? h(
                        'div',
                        { className: 'am-topo-section' },
                        h('span', { className: 'am-topo-label' }, '共享契约 · Charter'),
                        h('div', { className: 'am-topo-charter-text' }, charterText),
                      )
                    : null,
                  h(
                    'div',
                    { className: 'am-topo-chips' },
                    h(
                      'span',
                      {
                        className: 'am-topo-chip',
                        'data-tone': workingCount > 0 ? 'warn' : 'ok',
                      },
                      workingCount > 0
                        ? `工作中 ${workingCount} · 待命 ${waitingCount}`
                        : `活跃成员 ${activeCount}/${orderedMembers.length}`,
                    ),
                    h('span', { className: 'am-topo-chip' }, `留言 #${headSeq}`),
                    ...joinGroups.map((group) =>
                      h(
                        'span',
                        {
                          key: group.id,
                          className: 'am-topo-chip',
                          'data-tone': 'warn',
                          title: `Fork-Join 汇合中：等待 ${(group.pendingMembers || []).join(', ') || '无'}`,
                        },
                        `汇合 ${shorten(group.id, 16)} · 剩 ${(group.pendingMembers || []).length}`,
                      ),
                    ),
                    pausedEdges > 0
                      ? h(
                          'span',
                          { className: 'am-topo-chip', 'data-tone': 'danger' },
                          `熔断边 ${pausedEdges}`,
                        )
                      : null,
                    swarm.attentionReason
                      ? h(
                          'span',
                          { className: 'am-topo-chip', 'data-tone': 'danger' },
                          `需关注：${swarm.attentionReason}`,
                        )
                      : null,
                  ),
                ),
                h(
                  'div',
                  { className: 'am-swarm-card', style: { padding: '14px 10px' } },
                  h(SwarmTopology, {
                    id: `dock-${swarm.id}`,
                    members: detail.members || [],
                    edges: directedEdges(detail),
                    selectedName: inspectedMember?.name || '',
                    onSelectMember: (name) => inspectMember(name, 'activity'),
                  }),
                  h(
                    'div',
                    { className: 'am-notice', style: { textAlign: 'center' } },
                    '点击头像节点或下方分工条目可查看该成员实时过程',
                  ),
                  orderedMembers.length > 0
                    ? h(
                        'div',
                        { className: 'am-topo-roster' },
                        h('span', { className: 'am-topo-label' }, '成员分工与状态'),
                        ...orderedMembers.map((member) => {
                          const st = TOPO_STATUS_META[member.state] || {
                            label: STATUS_LABELS[member.state] || String(member.state || ''),
                            color: '#9ca3af',
                          };
                          const turns = Number(member.sessionTurnCount) || 0;
                          const scopeText =
                            member.role === 'coordinator'
                              ? '统筹目标拆解、派发与结果合流'
                              : member.scopeSummary || '已分配任务（见留言板 brief）';
                          return h(
                            'button',
                            {
                              key: member.name,
                              type: 'button',
                              className: 'am-topo-roster-item',
                              'data-selected': String(inspectedMember?.name === member.name),
                              title: scopeText,
                              onClick: () => inspectMember(member.name, 'activity'),
                            },
                            h('span', {
                              className: 'am-topo-roster-dot',
                              style: { background: st.color },
                            }),
                            h(
                              'span',
                              { className: 'am-topo-roster-main' },
                              h(
                                'span',
                                { className: 'am-topo-roster-top' },
                                h('span', { className: 'am-topo-roster-name' }, `@${member.name}`),
                                h(
                                  'span',
                                  { className: 'am-topo-roster-meta' },
                                  `${st.label} · ${displayAdapterName(member.adapterId)}${
                                    member.model ? ` · ${member.model}` : ''
                                  }${member.permission === 'read_only' ? ' · 只读' : ''}`,
                                ),
                                turns > 0
                                  ? h(
                                      'span',
                                      {
                                        className: 'am-topo-chip',
                                        'data-tone': turns >= 8 ? 'warn' : undefined,
                                      },
                                      turns >= 8 ? `${turns} 轮·建议轮换` : `${turns} 轮`,
                                    )
                                  : null,
                                member.branch
                                  ? h(
                                      'span',
                                      { className: 'am-topo-roster-meta' },
                                      member.branch,
                                    )
                                  : null,
                              ),
                              h('span', { className: 'am-topo-roster-scope' }, scopeText),
                            ),
                          );
                        }),
                      )
                    : null,
                ),
                diffState.text
                  ? h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                      h(
                        'div',
                        { className: 'am-head-row' },
                        h('span', { className: 'am-notice' }, `@${diffState.member} 工作树 Diff`),
                        h(
                          'button',
                          { type: 'button', className: 'am-btn tiny', onClick: () => setDiffState({ member: '', text: '' }) },
                          '收起',
                        ),
                      ),
                      h('pre', { className: 'am-diff-box' }, diffState.text),
                    )
                  : null,
              );
            })()
          : null,
        tab === 'board'
          ? h(
              'div',
              { className: 'am-dock-body' },
              h(
                'div',
                { className: 'am-board-toolbar' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    'data-on': String(boardFilter === 'all'),
                    onClick: () => setBoardFilter('all'),
                  },
                  '全部',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    'data-on': String(boardFilter === 'attention'),
                    onClick: () => setBoardFilter('attention'),
                  },
                  '需关注',
                ),
                boardMember
                  ? (() => {
                      const filterMember = memberByName.get(boardMember);
                      return h(
                        'span',
                        {
                          className: 'am-board-pill',
                          'data-adapter': filterMember?.adapterId || '',
                        },
                        filterMember?.adapterId
                          ? h(AgentFace, { adapterId: filterMember.adapterId, size: 14 })
                          : null,
                        h('span', null, `@${boardMember}`),
                        h(
                          'button',
                          { type: 'button', className: 'am-chip-x', onClick: () => setBoardMember('') },
                          '×',
                        ),
                      );
                    })()
                  : null,
                h('input', {
                  className: 'am-input',
                  style: { flex: '1', minWidth: '110px', height: '24px' },
                  value: boardQuery,
                  placeholder: '搜索留言…',
                  onChange: (e) => setBoardQuery(e.target.value),
                }),
              ),
              filteredPosts.length === 0
                ? h('div', { className: 'am-empty-card' }, '没有匹配的留言。')
                : h(
                    'div',
                    { className: 'am-swarm-board' },
                    ...filteredPosts.map((post) => {
                      const senderMember = post.sender ? memberByName.get(post.sender) : null;
                      return h(
                        'div',
                        {
                          key: post.seq,
                          className: 'am-post',
                          'data-kind': post.kind || '',
                          'data-urgent': String(post.priority === 'urgent'),
                        },
                        h(
                          'div',
                          { className: 'am-post-head' },
                          h('span', { className: 'am-post-seq' }, `#${post.seq}`),
                          h(BoardAgentCapsule, {
                            name: post.sender,
                            adapterId: senderMember?.adapterId || '',
                            onClick: post.sender ? () => setBoardMember(post.sender) : undefined,
                          }),
                          h('span', { className: 'am-arrow' }, '→'),
                          ...(post.mentions || []).map((target) => {
                            const targetMember = target !== 'all' ? memberByName.get(target) : null;
                            return h(BoardAgentCapsule, {
                              key: target,
                              name: target,
                              adapterId: targetMember?.adapterId || '',
                              onClick: target !== 'all' ? () => setBoardMember(target) : undefined,
                            });
                          }),
                          h(
                            'span',
                            { className: 'am-post-meta-right' },
                            h(
                              'span',
                              { className: 'am-post-kind', 'data-kind': post.kind || '' },
                              POST_KIND_LABELS[post.kind] || post.kind,
                            ),
                            post.priority === 'urgent' ? h(StatusPill, { tone: 'err', label: '紧急' }) : null,
                          ),
                        ),
                        h('div', { className: 'am-post-body' }, h(Markdown, { text: post.body })),
                      );
                    }),
                  ),
              h(
                'div',
                { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', marginTop: 'auto', paddingTop: '6px' } },
                h(
                  'select',
                  {
                    className: 'am-select',
                    style: { width: '104px', flex: 'none', height: '28px' },
                    value: postTarget,
                    onChange: (e) => setPostTarget(e.target.value),
                  },
                  h('option', { value: SWARM_COORDINATOR }, '@coordinator'),
                  h('option', { value: 'all' }, '@all'),
                  ...orderedMembers
                    .filter((m) => m.name !== SWARM_COORDINATOR && m.state !== 'killed')
                    .map((m) => h('option', { key: m.name, value: m.name }, `@${m.name}`)),
                ),
                h('input', {
                  className: 'am-input',
                  style: { flex: '1', minWidth: '80px', height: '28px' },
                  value: postText,
                  placeholder: '发消息到看板（支持 @成员名）…',
                  onChange: (e) => setPostText(e.target.value),
                  onKeyDown: (e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                      e.preventDefault();
                      if (postText.trim()) void sendPost();
                    }
                  },
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny primary',
                    disabled: Boolean(pending) || !postText.trim(),
                    onClick: () => void sendPost(),
                  },
                  '发送',
                ),
              ),
            )
          : null,
        tab === 'members'
          ? h(
              'div',
              { className: 'am-dock-body' },
              h(
                'div',
                { className: 'am-head-row' },
                h('span', { className: 'am-notice' }, `共 ${orderedMembers.length} 个成员（含分发的子 Agent）`),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny primary',
                    onClick: () => setAddOpen((v) => !v),
                  },
                  addOpen ? '收起表单' : '＋ 派发新成员',
                ),
              ),
              addOpen
                ? h(
                    'div',
                    { className: 'am-swarm-start', style: { padding: '10px', gap: '8px' } },
                    h(
                      'div',
                      { className: 'am-slot-grid' },
                      h(
                        'label',
                        { className: 'am-field' },
                        'Agent',
                        h(
                          'select',
                          {
                            className: 'am-select',
                            value: effectiveAddAdapterId,
                            onChange: (e) => {
                              setNewAdapterId(e.target.value);
                              setNewModel('');
                              setNewEffort('');
                            },
                          },
                          ...readyAdapters.map((a) =>
                            h('option', { key: a.id, value: a.id }, displayAdapterName(a.id, a.title)),
                          ),
                        ),
                      ),
                      h(
                        'label',
                        { className: 'am-field' },
                        '成员名（可选）',
                        h('input', {
                          className: 'am-input',
                          value: newName,
                          placeholder: '如 frontend / reviewer',
                          onChange: (e) => setNewName(e.target.value),
                        }),
                      ),
                      h(
                        'label',
                        { className: 'am-field' },
                        '模型',
                        addCaps.models && addCaps.models.options.length > 0
                          ? h(
                              'select',
                              {
                                className: 'am-select',
                                value: newModel,
                                onChange: (e) => setNewModel(e.target.value),
                              },
                              h('option', { value: '' }, '跟随默认模型'),
                              ...renderSelectOptions(addCaps.models.options),
                            )
                          : h('input', {
                              className: 'am-input',
                              value: newModel,
                              placeholder: '留空用默认',
                              onChange: (e) => setNewModel(e.target.value),
                            }),
                      ),
                      h(
                        'label',
                        { className: 'am-field' },
                        '推理强度',
                        addCaps.efforts && addCaps.efforts.options.length > 0
                          ? h(
                              'select',
                              {
                                className: 'am-select',
                                value: newEffort,
                                onChange: (e) => setNewEffort(e.target.value),
                              },
                              h('option', { value: '' }, '跟随默认'),
                              ...addCaps.efforts.options.map((o) =>
                                h('option', { key: o.id, value: o.id }, localizeOption(EFFORT_LABELS, o.id, o.label)),
                              ),
                            )
                          : h('input', {
                              className: 'am-input',
                              value: newEffort,
                              disabled: true,
                              placeholder: '该 CLI 未提供',
                            }),
                      ),
                      h(
                        'label',
                        { className: 'am-field' },
                        '权限',
                        h(
                          'select',
                          {
                            className: 'am-select',
                            value: newPerm,
                            onChange: (e) => setNewPerm(e.target.value),
                          },
                          h('option', { value: 'workspace_full' }, '完全访问权限'),
                          h('option', { value: 'read_only' }, '仅只读'),
                        ),
                      ),
                      h(
                        'label',
                        { className: 'am-field' },
                        '工作区',
                        h(
                          'select',
                          {
                            className: 'am-select',
                            value: newWs,
                            onChange: (e) => setNewWs(e.target.value),
                          },
                          h('option', { value: 'worktree' }, '独立工作树'),
                          h('option', { value: 'inherit' }, '当前目录'),
                        ),
                      ),
                    ),
                    h(
                      'label',
                      { className: 'am-field' },
                      '任务说明',
                      h('textarea', {
                        className: 'am-input am-swarm-goal',
                        rows: 2,
                        value: newBrief,
                        placeholder: '交代该成员负责的具体任务与完成标准…',
                        onChange: (e) => setNewBrief(e.target.value),
                      }),
                    ),
                    h(
                      'div',
                      { className: 'am-footer-bar' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn tiny primary',
                          disabled: Boolean(pending) || !effectiveAddAdapterId || !newBrief.trim(),
                          onClick: () => void spawnNewMember(),
                        },
                        pending === '派发成员' ? '派发中…' : '立即派发',
                      ),
                    ),
                  )
                : null,
              ...orderedMembers.map((member) => renderMemberCard(member, false)),
              diffState.text
                ? h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                    h(
                      'div',
                      { className: 'am-head-row' },
                      h('span', { className: 'am-notice' }, `@${diffState.member} 工作树 Diff`),
                      h(
                        'button',
                        { type: 'button', className: 'am-btn tiny', onClick: () => setDiffState({ member: '', text: '' }) },
                        '收起',
                      ),
                    ),
                    h('pre', { className: 'am-diff-box' }, diffState.text),
                  )
                : null,
            )
          : null,
        tab === 'activity'
          ? h(
              'div',
              { className: 'am-dock-body' },
              h(
                'div',
                { className: 'am-member-strip' },
                ...orderedMembers.map((member) =>
                  h(
                    'button',
                    {
                      key: member.name,
                      type: 'button',
                      className: 'am-member-pill',
                      'data-active': String(inspectedMember?.name === member.name),
                      onClick: () => inspectMember(member.name, 'activity'),
                    },
                    h(AgentFace, { adapterId: member.adapterId, size: 14 }),
                    h('span', null, `@${member.name}`),
                    member.depth >= 2 ? h('span', { className: 'am-tag' }, '子') : null,
                    h(StatusPill, { status: member.state, dotOnly: true }),
                  ),
                ),
              ),
              inspectedMember
                ? h(
                    React.Fragment,
                    null,
                    h(
                      'div',
                      { className: 'am-tree-row', style: { flex: 'none' } },
                      h(
                        'div',
                        { className: 'am-head-row' },
                        h(
                          'div',
                          { className: 'am-row-title' },
                          h(AgentFace, { adapterId: inspectedMember.adapterId, size: 18 }),
                          `@${inspectedMember.name}`,
                          h('span', { className: 'am-tag' }, depthLabel(inspectedMember.depth)),
                          h(StatusPill, { status: inspectedMember.state }),
                        ),
                        inspectedMember.branch && inspectedMember.sessionId
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'am-btn tiny',
                                onClick: () => openMemberDiff(inspectedMember),
                              },
                              'Diff',
                            )
                          : null,
                      ),
                      h(
                        'div',
                        { className: 'am-row-hint' },
                        [
                          displayAdapterName(inspectedMember.adapterId),
                          inspectedMember.model || null,
                          inspectedMember.reasoningEffort
                            ? `推理:${localizeOption(EFFORT_LABELS, inspectedMember.reasoningEffort, inspectedMember.reasoningEffort)}`
                            : null,
                          inspectedMember.spawnedBy ? `由 @${inspectedMember.spawnedBy} 分发` : null,
                          inspectedMember.branch ? `工作树 ${inspectedMember.branch}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · '),
                      ),
                    ),
                    inspectedPlan.length > 0 ? h(PlanBlock, { entries: inspectedPlan }) : null,
                    diffState.member === inspectedMember.name && diffState.text
                      ? h('pre', { className: 'am-diff-box' }, diffState.text)
                      : null,
                    inspectedFeed.length > 0
                      ? h(TranscriptView, {
                          messages: inspectedFeed,
                          adapterId: inspectedMember.adapterId,
                          className: 'am-mesh-body',
                        })
                      : h(
                          'div',
                          { className: 'am-empty-card' },
                          inspectedMember.sessionId
                            ? '暂无实时输出记录，成员开始工作后会在这里实时流式展示工具调用与回复。'
                            : '该成员尚未建立活动会话。',
                        ),
                    h(
                      'div',
                      { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', flex: 'none' } },
                      h('input', {
                        className: 'am-input',
                        style: { flex: '1', minWidth: '100px', height: '28px' },
                        value: postText,
                        placeholder: `直接 @${inspectedMember.name} 追加指令…`,
                        onChange: (e) => setPostText(e.target.value),
                        onKeyDown: (e) => {
                          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                            e.preventDefault();
                            if (postText.trim()) void sendPost(inspectedMember.name);
                          }
                        },
                      }),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'am-btn tiny primary',
                          disabled: Boolean(pending) || !postText.trim(),
                          onClick: () => void sendPost(inspectedMember.name),
                        },
                        '发送',
                      ),
                    ),
                  )
                : null,
            )
          : null,
      );
    }

    interface RightPaneConversationProps {
      ctx?: AmHostContext;
      sessionId?: string | null;
    }

    function RightPaneConversation(props: RightPaneConversationProps) {
      const sessionId = props.sessionId || store.splitSessionId;
      return h(
        'div',
        { className: 'am-dock am-root' },
        h(ErrorRow),
        h(RightPaneSwarm, { sessionId }),
      );
    }

    interface ComposerAgentSwitchProps {
      sessionId?: string;
      useSession?: <T>(selector: (snapshot: { blank?: boolean; [key: string]: unknown }) => T) => T;
    }

    /** Native composer tool row: the only agent switcher while DSH owns the conversation. */
    function ComposerAgentSwitch(props: ComposerAgentSwitchProps) {
      const sessionId = props.sessionId;
      const [adapters, currentTarget, wsMode] = useMeshStore<[AdapterDetailView[], string, AmWorkspaceMode]>(
        (s) => [
          s.adapters,
          sessionId ? s.targetFor(sessionId) : 'dsh',
          sessionId ? s.getWorkspaceMode(sessionId) : 'inherit',
        ],
      );
      const blank = props.useSession ? props.useSession((snapshot) => snapshot.blank) : true;
      if (!sessionId) return null;

      const pickAgent = (adapterId: string) => {
        if (adapterId === 'dsh') {
          void store.setTarget(sessionId, 'dsh');
          return;
        }
        if (blank && store.messageCount(sessionId) === 0) {
          void store.setTarget(sessionId, adapterId);
          return;
        }
        void startConversation({
          adapterId,
          baseSessionId: sessionId,
          workspaceMode: wsMode,
        });
      };

      const startQuickSwarm = async () => {
        const ready = adapters.filter((a) => a.found && a.enabled);
        const preferred =
          ready.find((a) => a.id === currentTarget) ||
          ready.find((a) => a.id === 'dsh') ||
          ready[0];
        if (!preferred) {
          store.setError('未检测到可用的 Agent CLI，请先在设置中检查「智能体」配置。');
          return;
        }
        if (blank && store.messageCount(sessionId) === 0) {
          store.setSwarmDraft(sessionId, { active: true });
          await store.setTarget(sessionId, preferred.id, { takeover: true });
          return;
        }
        const createdId = await startConversation({
          adapterId: preferred.id,
          baseSessionId: sessionId,
          workspaceMode: 'inherit',
        });
        if (createdId) {
          store.setSwarmDraft(createdId, { active: true });
        }
      };

      return h(
        'span',
        { className: 'am-inline-tools' },
        h(AgentSwitch, {
          current: currentTarget,
          onPick: pickAgent,
          openDirection: 'up',
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'am-tool-btn',
            title: '一键进入 Swarm 多 Agent 协同模式，可 @ 不同 Agent 并指定模型与推理强度',
            onClick: () => void startQuickSwarm(),
          },
          '⚡ 协同',
        ),
        h(WorktreeToggle, {
          mode: wsMode,
          onChange: (mode: string | AmDomEvent) => {
            if (mode === 'inherit' || mode === 'worktree') store.setWorkspaceMode(sessionId, mode);
          },
        }),
      );
    }

    interface WorkspaceRowLeadingProps {
      sessionId?: string;
    }

    function WorkspaceRowLeading(props: WorkspaceRowLeadingProps) {
      const [external, adapterId] = useMeshStore<[boolean, string]>((s) =>
        props.sessionId ? [s.isExternal(props.sessionId), s.targetFor(props.sessionId)] : [false, 'dsh'],
      );
      if (!props.sessionId || !external || adapterId === 'dsh') return null;
      return h(
        'span',
        { className: 'am-row-logo', title: displayAdapterName(adapterId) },
        h(AgentLogo, { adapterId, size: 14 }),
      );
    }

    function summarizeAdapterDefaults(
      adapter: AdapterDetailView,
      settings: AgentMeshSettings | null,
    ): string {
      const cfg = settings?.adapters?.[adapter.id] || {};
      const caps = extractCaps(adapter, null);
      const parts: string[] = [];
      if (cfg.defaultModelId) {
        const hit = caps.models?.options?.find((m) => m.id === cfg.defaultModelId);
        parts.push(hit?.label || cfg.defaultModelId);
      } else {
        parts.push('默认模型');
      }
      if (cfg.defaultReasoningEffort) {
        parts.push(localizeOption(EFFORT_LABELS, cfg.defaultReasoningEffort, cfg.defaultReasoningEffort));
      }
      if (cfg.permissionPolicy) {
        const perm = PERMISSION_POLICY_OPTIONS.find((p) => p.id === cfg.permissionPolicy);
        parts.push(perm?.label || cfg.permissionPolicy);
      }
      if (cfg.workspaceMode === 'worktree') parts.push('独立工作树');
      else if (cfg.workspaceMode === 'inherit') parts.push('当前目录');
      return parts.join(' · ');
    }

    interface AgentProfileCardProps {
      adapter: AdapterDetailView;
      onClose?: () => void;
    }

    function AgentProfileCard(props: AgentProfileCardProps) {
      const s = useMeshStore();
      const adapter = props.adapter;
      const [localOverride, setLocalOverride] = React.useState<AmAdapterOverridePatch>({});
      const [commandDraft, setCommandDraft] = React.useState<string | null>(null);
      const [advancedOpen, setAdvancedOpen] = React.useState(false);
      const [saveMsg, setSaveMsg] = React.useState('');
      const caps = extractCaps(adapter, null);
      const isProbing = s.probingIds.has(adapter.id);
      const stored = s.settings?.adapters?.[adapter.id] || {};
      const current = { ...stored, ...localOverride };

      const persistPatch = async (patchObj: AmAdapterOverridePatch) => {
        setLocalOverride((prev) => ({ ...prev, ...patchObj }));
        setSaveMsg('保存中…');
        try {
          const data = await saveSettings({
            adapters: {
              ...(s.settings?.adapters || {}),
              [adapter.id]: {
                ...(s.settings?.adapters?.[adapter.id] || {}),
                ...localOverride,
                ...patchObj,
              },
            },
          });
          setLocalOverride({});
          setSaveMsg('已自动保存');
          if (data?.settings || data?.adapters) {
            s.applySnapshot({
              ...(data.settings ? { settings: data.settings } : {}),
              ...(data.adapters ? { adapters: data.adapters } : {}),
            });
          } else {
            await s.refreshState();
          }
          setTimeout(() => setSaveMsg(''), 1800);
        } catch (error) {
          setSaveMsg(describeError(error, '保存失败'));
        }
      };

      const isEnabled = current.enabled !== undefined ? Boolean(current.enabled) : adapter.enabled !== false;
      const probed = Boolean(adapter.capabilities);
      const status = !adapter.found
        ? 'missing'
        : !isEnabled
          ? 'disabled'
          : 'ready';
      const effectiveCommand = commandDraft !== null ? commandDraft : current.command || '';

      const capBadges = [];
      if (caps.models) capBadges.push(`${caps.models.options.length} 模型`);
      if (caps.efforts) capBadges.push('支持思考强度');
      if (caps.modes) capBadges.push(`${caps.modes.options.length} 运行模式`);

      return h(
        'div',
        { className: 'am-profile' },
        h(
          'div',
          { className: 'am-profile-head' },
          h(
            'div',
            { className: 'am-profile-id' },
            h(
              'span',
              { className: 'am-agent-avatar' },
              h(AgentFace, { adapterId: adapter.id, size: 28 }),
            ),
            h(
              'div',
              null,
              h('h3', { className: 'am-profile-name' }, displayAdapterName(adapter.id, adapter.title)),
              h(
                'div',
                { className: 'am-profile-meta' },
                h(StatusPill, {
                  status,
                  ...(status === 'missing' && adapter.tier === 'official-acp-adapter'
                    ? { label: '未安装 ACP 适配器' }
                    : {}),
                }),
                ...capBadges.map((tag) => h('span', { key: tag, className: 'am-tag' }, tag)),
                saveMsg ? h('span', { className: 'am-save-badge' }, saveMsg) : null,
              ),
            ),
          ),
          h(
            'div',
            { className: 'am-row-actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                disabled: !adapter.found || !isEnabled || isProbing,
                onClick: () => void s.probeAdapter(adapter.id),
              },
              isProbing ? '探测中…' : '重新探测',
            ),
            props.onClose
              ? h(
                  'button',
                  { type: 'button', className: 'am-btn tiny', onClick: props.onClose },
                  '收起',
                )
              : null,
          ),
        ),
        h(
          'div',
          { className: 'am-profile-section' },
          h(
            'div',
            { className: 'am-defaults' },
            h(
              'label',
              { className: 'am-field' },
              '默认模型',
              caps.models
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: current.defaultModelId || '',
                      onChange: (e) => void persistPatch({ defaultModelId: e.target.value }),
                    },
                    h('option', { value: '' }, '跟随 CLI 默认'),
                    ...renderSelectOptions(caps.models.options),
                  )
                : h('input', {
                    className: 'am-input',
                    value: current.defaultModelId || '',
                    disabled: probed && !current.defaultModelId,
                    placeholder: probed ? '该 CLI 未提供模型列表' : '探测后可选',
                    onChange: (e) => setLocalOverride((prev) => ({ ...prev, defaultModelId: e.target.value })),
                    onBlur: (e) => void persistPatch({ defaultModelId: e.target.value }),
                  }),
            ),
            h(
              'label',
              {
                className: 'am-field',
                title: '各 CLI 原生声明的运行模式；如需自动放行工具调用请配置下方「权限策略」',
              },
              '运行模式',
              caps.modes
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: current.defaultModeId || '',
                      onChange: (e) => void persistPatch({ defaultModeId: e.target.value }),
                    },
                    h('option', { value: '' }, '跟随 CLI 默认'),
                    ...caps.modes.options.map((m) =>
                      h(
                        'option',
                        { key: m.id, value: m.id, title: m.description || undefined },
                        localizeOption(MODE_LABELS, m.id, m.label),
                      ),
                    ),
                  )
                : h('input', {
                    className: 'am-input',
                    value: current.defaultModeId || '',
                    disabled: probed && !current.defaultModeId,
                    placeholder: probed ? '该 CLI 未提供模式切换' : '探测后可选',
                    onChange: (e) => setLocalOverride((prev) => ({ ...prev, defaultModeId: e.target.value })),
                    onBlur: (e) => void persistPatch({ defaultModeId: e.target.value }),
                  }),
            ),
          ),
          caps.efforts && caps.efforts.options.length > 0
            ? h(
                'div',
                { className: 'am-field' },
                '默认思考 / 推理强度',
                h(
                  'div',
                  { className: 'am-effort-pills' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-chip-toggle',
                      'data-on': String(!current.defaultReasoningEffort),
                      onClick: () => void persistPatch({ defaultReasoningEffort: '' }),
                    },
                    '跟随默认',
                  ),
                  ...caps.efforts.options.map((o) =>
                    h(
                      'button',
                      {
                        key: o.id,
                        type: 'button',
                        className: 'am-chip-toggle',
                        'data-on': String(current.defaultReasoningEffort === o.id),
                        onClick: () => void persistPatch({ defaultReasoningEffort: o.id }),
                      },
                      localizeOption(EFFORT_LABELS, o.id, o.label),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'am-field' },
            '权限策略',
            h(
              'div',
              { className: 'am-effort-pills' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-chip-toggle',
                  'data-on': String(!current.permissionPolicy),
                  onClick: () => void persistPatch({ permissionPolicy: '' }),
                },
                '跟随全局',
              ),
              ...PERMISSION_POLICY_OPTIONS.map((p) =>
                h(
                  'button',
                  {
                    key: p.id,
                    type: 'button',
                    className: 'am-chip-toggle',
                    'data-on': String(current.permissionPolicy === p.id),
                    onClick: () => void persistPatch({ permissionPolicy: p.id }),
                  },
                  p.label,
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'am-field' },
            '工作区模式',
            h(
              'div',
              { className: 'am-effort-pills' },
              ...([
                { id: '', label: '跟随全局' },
                { id: 'worktree', label: '独立工作树' },
                { id: 'inherit', label: '当前目录' },
              ] as const).map((opt) =>
                h(
                  'button',
                  {
                    key: opt.id || 'default',
                    type: 'button',
                    className: 'am-chip-toggle',
                    'data-on': String((current.workspaceMode || '') === opt.id),
                    onClick: () => void persistPatch({ workspaceMode: opt.id }),
                  },
                  opt.label,
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'am-adv-box' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-adv-toggle',
              'aria-expanded': String(advancedOpen),
              onClick: () => setAdvancedOpen((v) => !v),
            },
            advancedOpen ? '▾ 高级设置与启动路径' : '▸ 高级设置与启动路径',
          ),
          advancedOpen
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                h(
                  'div',
                  { className: 'am-field' },
                  '自动发现的 CLI 启动命令',
                  h(
                    'div',
                    { className: 'am-mono' },
                    adapter.found
                      ? `${adapter.command} ${(adapter.args || []).join(' ')}`.trim()
                      : adapter.notes || '未在系统 PATH 或标准安装目录检测到该 CLI',
                  ),
                ),
                h(
                  'div',
                  { className: 'am-field' },
                  '可执行文件覆盖路径（留空自动发现）',
                  h(
                    'div',
                    { className: 'am-adv-row' },
                    h('input', {
                      className: 'am-input',
                      value: effectiveCommand,
                      placeholder: '留空自动发现',
                      onChange: (e) => setCommandDraft(e.target.value),
                      onKeyDown: (e) => {
                        if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
                          e.preventDefault();
                          void persistPatch({ command: effectiveCommand.trim() });
                          setCommandDraft(null);
                        }
                      },
                    }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny primary',
                        disabled: commandDraft === null || commandDraft === (current.command || ''),
                        onClick: () => {
                          void persistPatch({ command: effectiveCommand.trim() });
                          setCommandDraft(null);
                        },
                      },
                      '应用路径',
                    ),
                  ),
                ),
              )
            : null,
        ),
      );
    }

    function AgentRoster() {
      const s = useMeshStore();
      const adapters = s.adapters;
      const [expandedId, setExpandedId] = React.useState<string | null>(
        () => adapters[0]?.id || null,
      );
      const [showMissing, setShowMissing] = React.useState(false);
      const selected =
        expandedId === ''
          ? null
          : adapters.find((a) => a.id === expandedId) || (expandedId === null ? adapters[0] : null);

      if (adapters.length === 0) {
        return h('div', { className: 'am-empty-card' }, '尚未发现任何本机 Agent CLI。');
      }

      const installedAdapters = adapters.filter((a) => a.found);
      const missingAdapters = adapters.filter((a) => !a.found);
      const visiblePrimary = installedAdapters.length > 0 ? installedAdapters : adapters;

      const toggleAdapterEnabled = async (adapter: AdapterDetailView, nextEnabled: boolean) => {
        try {
          const data = await saveSettings({
            adapters: {
              ...(s.settings?.adapters || {}),
              [adapter.id]: {
                ...(s.settings?.adapters?.[adapter.id] || {}),
                enabled: nextEnabled,
              },
            },
          });
          if (data?.settings || data?.adapters) {
            s.applySnapshot({
              ...(data.settings ? { settings: data.settings } : {}),
              ...(data.adapters ? { adapters: data.adapters } : {}),
            });
          } else {
            await s.refreshState();
          }
        } catch (error) {
          s.reportError(error, '切换智能体启用状态失败');
        }
      };

      const renderCard = (a: AdapterDetailView) => {
        const cfg = s.settings?.adapters?.[a.id] || {};
        const isEnabled = cfg.enabled !== undefined ? Boolean(cfg.enabled) : a.enabled !== false;
        const status = !a.found ? 'missing' : !isEnabled ? 'disabled' : 'ready';
        const isSelected = selected?.id === a.id;
        const caps = extractCaps(a, null);
        const capTags: string[] = [];
        if (caps.models) capTags.push(`${caps.models.options.length} 模型`);
        if (caps.efforts) capTags.push('思考强度');
        if (caps.modes) capTags.push(`${caps.modes.options.length} 模式`);

        return h(
          'div',
          {
            key: a.id,
            className: 'am-agent-card',
            'data-selected': String(isSelected),
            'data-disabled': String(!a.found || !isEnabled),
            onClick: () => setExpandedId((prev) => (prev === a.id ? '' : a.id)),
          },
          h(
            'div',
            { className: 'am-agent-card-top' },
            h(
              'div',
              { className: 'am-agent-card-id' },
              h(
                'span',
                { className: 'am-agent-avatar' },
                h(AgentFace, { adapterId: a.id, size: 28 }),
              ),
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-agent-card-title' }, displayAdapterName(a.id, a.title)),
                h(
                  'div',
                  { className: 'am-agent-card-sub' },
                  h(StatusPill, {
                    status,
                    ...(status === 'missing' && a.tier === 'official-acp-adapter'
                      ? { label: '未安装 ACP 适配器' }
                      : {}),
                  }),
                ),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-switch-toggle',
                'data-on': String(isEnabled),
                title: isEnabled ? '已启用（点击停用）' : '已停用（点击启用）',
                onClick: (e) => {
                  e.stopPropagation();
                  void toggleAdapterEnabled(a, !isEnabled);
                },
              },
              h('span', { className: 'am-switch-knob' }),
            ),
          ),
          h(
            'div',
            { className: 'am-agent-summary', title: summarizeAdapterDefaults(a, s.settings) },
            a.found
              ? summarizeAdapterDefaults(a, s.settings)
              : a.notes || '尚未在本机检测到该 CLI',
          ),
          capTags.length > 0
            ? h(
                'div',
                { className: 'am-agent-caps' },
                ...capTags.map((tag) => h('span', { key: tag, className: 'am-tag' }, tag)),
              )
            : null,
          h(
            'div',
            { className: 'am-agent-card-foot' },
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                'data-on': String(isSelected),
                onClick: (e) => {
                  e.stopPropagation();
                  setExpandedId((prev) => (prev === a.id ? '' : a.id));
                },
              },
              isSelected ? '收起配置' : '配置',
            ),
          ),
        );
      };

      return h(
        'div',
        { className: 'am-roster' },
        h(
          'div',
          { className: 'am-agent-toolbar' },
          h(
            'span',
            { className: 'am-notice' },
            `本机已就绪 ${installedAdapters.length} 个智能体 · 点击卡片调整默认模型与权限（自动保存）`,
          ),
        ),
        h('div', { className: 'am-agent-grid' }, ...visiblePrimary.map(renderCard)),
        selected
          ? h(AgentProfileCard, {
              key: selected.id,
              adapter: selected,
              onClose: () => setExpandedId(''),
            })
          : null,
        installedAdapters.length > 0 && missingAdapters.length > 0
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-agent-more-btn',
                  'aria-expanded': String(showMissing),
                  onClick: () => setShowMissing((v) => !v),
                },
                showMissing
                  ? `▾ 收起未安装的扩展 CLI（${missingAdapters.length}）`
                  : `▸ 更多可扩展 CLI（${missingAdapters.length} 个未安装）`,
              ),
              showMissing
                ? h('div', { className: 'am-agent-grid' }, ...missingAdapters.map(renderCard))
                : null,
            )
          : null,
      );
    }

    function ActiveSessionsSection() {
      const s = useMeshStore();
      const [diffText, setDiffText] = React.useState('');
      const activeSessions = s.sessions.filter((v) => v.session?.status !== 'closed');
      const listSnap = getSessionsService()?.list?.getSnapshot?.();
      const archivedIds = getArchivedDshSessionIds();

      if (activeSessions.length === 0) {
        return h('div', { className: 'am-empty-card' }, '当前没有运行中的外部 Agent 会话。');
      }

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
        h(
          'div',
          { className: 'am-list' },
          ...activeSessions.map((v) => {
            const linkedDshId = s.findDshSessionByAcpSession(v.session.id);
            const canOpen = Boolean(
              linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds),
            );
            return h(
              'div',
              { key: v.session.id, className: 'am-row' },
              h(
                'div',
                { className: 'am-row-main' },
                h(AgentLogo, { adapterId: v.session.adapterId, size: 18 }),
                h(
                  'div',
                  { className: 'am-row-text' },
                  h(
                    'div',
                    { className: 'am-row-title' },
                    displayAdapterName(v.session.adapterId),
                    h(StatusPill, { status: v.session.status }),
                  ),
                  h(
                    'div',
                    { className: 'am-row-hint' },
                    v.worktree ? `工作树 ${v.worktree.branch}` : v.session.cwd,
                  ),
                ),
              ),
              h(
                'div',
                { className: 'am-row-actions' },
                canOpen
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny',
                        onClick: () =>
                          openDshSession(linkedDshId, {
                            adapterId: v.session.adapterId,
                            acpSessionId: v.session.id,
                          }),
                      },
                      '打开',
                    )
                  : null,
                h(WorktreeActions, {
                  sessionId: v.session.id,
                  worktree: Boolean(v.worktree),
                  onDiff: setDiffText,
                  onMerge: (result, dryRun) => {
                    setDiffText(describeMerge(result, dryRun));
                    void s.refreshState();
                  },
                  onClosed: () => {
                    s.clearBoundSession(v.session.id);
                    s.patchSession(v.session.id, { status: 'closed' });
                    if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === v.session.id) {
                      void clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
                    }
                    void s.refreshState();
                  },
                }),
              ),
            );
          }),
        ),
        diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
      );
    }

    function SkillSyncSection() {
      const s = useMeshStore();
      const [scope, setScope] = React.useState<'global' | 'project'>('global');
      const [projectDir, setProjectDir] = React.useState('');
      const [prune, setPrune] = React.useState(false);
      const [statusMsg, setStatusMsg] = React.useState('');

      const scan = () => void s.refreshSkills(scope, projectDir.trim());

      React.useEffect(() => {
        if (!s.skillsReport) void s.refreshSkills('global');
      }, []);

      const runSync = async (dryRun: boolean) => {
        setStatusMsg(dryRun ? '预演中…' : '同步中…');
        try {
          const data = await runSkillSync({
            scope,
            projectDir: projectDir.trim() || undefined,
            dryRun,
            prune,
          });
          s.skillsReport = data.inspectionAfter;
          const count = (data.actions || []).filter(
            (a) => a.action === 'linked' || a.action === 'would_link',
          ).length;
          setStatusMsg(dryRun ? `预演完成：待同步 ${count} 项` : `同步完成：新建 ${count} 项链接`);
          s.notify();
        } catch (error) {
          setStatusMsg(describeError(error, '同步失败'));
        }
      };

      const report = s.skillsReport;
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
        h(
          'div',
          { className: 'am-head-row' },
          h(
            'div',
            null,
            h('div', { className: 'am-row-title' }, '原生目录软链同步'),
            h(
              'div',
              { className: 'am-row-hint' },
              report
                ? `源目录：${report.sourceDir} · 发现 ${report.skills.length} 个 Skill`
                : '将 ~/.agents/skills 映射到各 CLI 原生目录',
            ),
          ),
          h(
            'div',
            { className: 'am-row-actions' },
            h(
              'select',
              {
                className: 'am-select',
                value: scope,
                title: '同步范围',
                onChange: (event) => setScope(event.target.value as 'global' | 'project'),
              },
              h('option', { value: 'global' }, '全局'),
              h('option', { value: 'project' }, '项目'),
            ),
            scope === 'project'
              ? h('input', {
                  className: 'am-input',
                  style: { width: '180px' },
                  value: projectDir,
                  placeholder: '项目目录',
                  onChange: (event) => setProjectDir(event.target.value),
                })
              : null,
            h(
              'label',
              { className: 'am-check' },
              h('input', {
                type: 'checkbox',
                checked: prune,
                onChange: (event) => setPrune(event.target.checked),
              }),
              '清理悬空链接',
            ),
            h('button', { type: 'button', className: 'am-btn', onClick: scan }, '扫描'),
            h('button', { type: 'button', className: 'am-btn', onClick: () => void runSync(true) }, '预演'),
            h(
              'button',
              { type: 'button', className: 'am-btn primary', onClick: () => void runSync(false) },
              '同步软链',
            ),
          ),
        ),
        statusMsg ? h('div', { className: 'am-notice' }, statusMsg) : null,
        report
          ? h(
              'div',
              { className: 'am-list' },
              ...(report.targets || []).map((t) =>
                h(
                  'div',
                  { key: t.target.id, className: 'am-row' },
                  h(
                    'div',
                    { className: 'am-row-text' },
                    h('div', { className: 'am-row-title' }, t.target.label),
                    h('div', { className: 'am-row-hint' }, t.target.targetDir),
                  ),
                  h(
                    'span',
                    { className: 'am-notice', style: { whiteSpace: 'nowrap', flex: 'none' } },
                    `已链 ${t.counts.linked} · 缺失 ${t.counts.missing} · 冲突 ${t.counts.conflict}`,
                  ),
                ),
              ),
            )
          : null,
      );
    }

    function GlobalDefaultsSection() {
      const s = useMeshStore();
      const [draft, setDraft] = React.useState<AgentMeshSettings | null>(null);
      const [saveMsg, setSaveMsg] = React.useState('');

      React.useEffect(() => {
        if (s.settings && !draft) setDraft(structuredClone(s.settings));
      }, [s.settings]);

      const settings = draft || s.settings;
      if (!settings) return null;

      const save = async () => {
        setSaveMsg('保存中…');
        try {
          const data = await saveSettings(settings);
          setDraft(structuredClone(data.settings));
          setSaveMsg('已保存');
          if (data?.settings || data?.adapters) {
            s.applySnapshot({
              ...(data.settings ? { settings: data.settings } : {}),
              ...(data.adapters ? { adapters: data.adapters } : {}),
            });
          } else {
            await s.refreshState();
          }
          setTimeout(() => setSaveMsg(''), 2000);
        } catch (error) {
          setSaveMsg(describeError(error, '保存失败'));
        }
      };

      return h(
        'div',
        null,
        h('p', { className: 'am-group-title' }, '全局默认'),
        h(
          'div',
          { className: 'am-list' },
          h(
            'div',
            { className: 'am-row' },
            h(
              'div',
              { className: 'am-row-text' },
              h('div', { className: 'am-row-title' }, '工具执行审批策略'),
              h('div', { className: 'am-row-hint' }, '外部 Agent 请求改文件或执行命令时的默认权限处理方式'),
            ),
            h(
              'select',
              {
                className: 'am-select',
                value: settings.defaultPermissionPolicy,
                onChange: (e) =>
                  setDraft({
                    ...settings,
                    defaultPermissionPolicy: e.target.value as AcpPermissionPolicy,
                  }),
              },
              ...PERMISSION_POLICY_OPTIONS.map((p) =>
                h('option', { key: p.id, value: p.id }, p.label),
              ),
            ),
          ),
          h(
            'div',
            { className: 'am-row' },
            h(
              'div',
              { className: 'am-row-text' },
              h('div', { className: 'am-row-title' }, '默认工作区模式'),
              h('div', { className: 'am-row-hint' }, '单任务可直接在当前目录执行，并行开发推荐独立工作树'),
            ),
            h(
              'select',
              {
                className: 'am-select',
                value: settings.defaultWorkspaceMode,
                onChange: (e) =>
                  setDraft({ ...settings, defaultWorkspaceMode: e.target.value as AmWorkspaceMode }),
              },
              h('option', { value: 'worktree' }, '独立工作树'),
              h('option', { value: 'inherit' }, '当前目录'),
            ),
          ),
          h(
            'div',
            { className: 'am-row' },
            h(
              'div',
              { className: 'am-row-text' },
              h('div', { className: 'am-row-title' }, '默认工作目录'),
              h('div', { className: 'am-row-hint' }, '留空则自动跟随当前会话所在项目目录'),
            ),
            h('input', {
              className: 'am-input',
              placeholder: '自动跟随当前项目',
              value: settings.defaultCwd,
              onChange: (e) => setDraft({ ...settings, defaultCwd: e.target.value }),
            }),
          ),
        ),
        h(
          'div',
          { className: 'am-footer-bar', style: { marginTop: '10px' } },
          saveMsg ? h('span', { className: 'am-notice' }, saveMsg) : null,
          h('button', { type: 'button', className: 'am-btn primary', onClick: () => void save() }, '保存更改'),
        ),
      );
    }

    const SWARM_COORDINATOR = 'coordinator';
    const BOARD_PREVIEW = 5;
    const POST_KIND_LABELS: Record<string, string> = {
      brief: '任务书',
      directive: '指令',
      handoff: '交接',
      question: '提问',
      blocker: '阻塞',
      review_request: '请求评审',
      result: '结果',
      ack: '确认',
      status_update: '进展',
    };

    /**
     * What a member is doing, what blocks it and who it waits for. Everything is derived from the
     * snapshot, so a stale row can never claim something the backend has not reported.
     */
    function memberSignals(
      member: SwarmMemberRecord,
      detail: SwarmDetailView,
      s: MeshStore,
    ): AmMemberSignals {
      const activity = (member.sessionId && s.activityBySession.get(member.sessionId)) || null;
      const planEntry = (activity?.plan || []).find((entry) => entry.status === 'in_progress');
      const approval =
        s.pendingApprovals.find((item) => item.sessionId === member.sessionId) || null;
      const board = detail.board || [];
      const undelivered = board.filter(
        (post) =>
          post.seq > member.deliveredSeq &&
          post.seq <= member.pendingWakeSeq &&
          post.sender !== member.name,
      );
      const lastUndelivered = undelivered[undelivered.length - 1] || null;
      const ownLast = [...board].reverse().find((post) => post.sender === member.name) || null;
      const asksCoordinator =
        member.state === 'waiting' &&
        ownLast &&
        (ownLast.kind === 'question' || ownLast.kind === 'blocker') &&
        (ownLast.mentions || []).includes(SWARM_COORDINATOR);
      return {
        doing: activity?.lastTool?.title || '',
        plan: planEntry?.content || '',
        blocked: approval ? `等待审批：${approval.title}` : asksCoordinator ? '等协调者回复' : '',
        waitingFor: lastUndelivered ? lastUndelivered.sender || '你' : '',
      };
    }

    /** `edges[]` are undirected pairs; the newest board post between a pair gives the direction. */
    function directedEdges(detail: SwarmDetailView): AmTopoEdge[] {
      const board = detail.board || [];
      const members = new Map<string, SwarmMemberRecord>(
        (detail.members || []).map((member) => [member.name, member] as const),
      );
      const result: AmTopoEdge[] = [];
      for (const edge of detail.edges || []) {
        const [a, b] = String(edge.pairKey || '').split('|');
        if (!a || !b) continue;
        let from = '';
        for (let index = board.length - 1; index >= 0; index -= 1) {
          const post = board[index];
          if (post.sender === a && (post.mentions || []).includes(b)) {
            from = a;
            break;
          }
          if (post.sender === b && (post.mentions || []).includes(a)) {
            from = b;
            break;
          }
        }
        if (!from) {
          if (members.get(b)?.spawnedBy === a) from = a;
          else if (members.get(a)?.spawnedBy === b) from = b;
        }
        result.push({
          pairKey: edge.pairKey,
          from: from || a,
          to: from === a ? b : from === b ? a : b,
          directed: Boolean(from),
          hops: edge.totalHops || 0,
          paused: Boolean(edge.paused),
          pauseReason: edge.pauseReason || '',
        });
      }
      return result;
    }

    const TOPO_NODE_W = 124;
    const TOPO_NODE_H = 104;
    const TOPO_AVATAR_R = 25;
    const TOPO_GAP_X = 24;
    const TOPO_GAP_Y = 48;
    const TOPO_PAD_X = 16;
    const TOPO_PAD_Y = 12;
    const TOPO_STATUS_META: Record<string, { label: string; color: string }> = {
      working: { label: '工作中', color: '#f59e0b' },
      waiting: { label: '待命中', color: '#22c55e' },
      queued: { label: '等待中', color: '#6b7280' },
      spawning: { label: '启动中', color: '#f59e0b' },
      failed: { label: '失败', color: '#dc2626' },
      killed: { label: '已终止', color: '#9ca3af' },
    };
    const shorten = (value: unknown, max: number): string => {
      const text = String(value ?? '');
      return text.length > max ? `${text.slice(0, max - 1)}…` : text;
    };

    interface SwarmTopologyProps {
      id?: string;
      members?: SwarmMemberRecord[];
      edges?: AmTopoEdge[];
      selectedName?: string;
      onSelectMember?: (name: string) => void;
    }

    /** Layered by depth, circular pixel-mascot avatars with live status indicators and directed links. */
    const SwarmTopology = memoComponent(function SwarmTopology(props: SwarmTopologyProps) {
      const members = props.members || [];
      const edges = props.edges || [];
      if (members.length === 0) return null;

      const rows: SwarmMemberRecord[][] = [];
      for (const member of members) {
        const depth = Number(member.depth) || 0;
        if (!rows[depth]) rows[depth] = [];
        rows[depth].push(member);
      }
      const levels = rows
        .filter(Boolean)
        .map((row) => row.slice().sort((a, b) => a.name.localeCompare(b.name)));
      const innerWidth = Math.max(
        TOPO_NODE_W,
        ...levels.map((row) => row.length * TOPO_NODE_W + (row.length - 1) * TOPO_GAP_X),
      );
      const width = innerWidth + TOPO_PAD_X * 2;
      const height =
        levels.length * TOPO_NODE_H + (levels.length - 1) * TOPO_GAP_Y + TOPO_PAD_Y * 2;
      const boxes = new Map<string, AmTopoBox>();
      levels.forEach((row, rowIndex) => {
        const rowWidth = row.length * TOPO_NODE_W + (row.length - 1) * TOPO_GAP_X;
        const left = TOPO_PAD_X + (innerWidth - rowWidth) / 2;
        row.forEach((member, index) => {
          boxes.set(member.name, {
            x: left + index * (TOPO_NODE_W + TOPO_GAP_X),
            y: TOPO_PAD_Y + rowIndex * (TOPO_NODE_H + TOPO_GAP_Y),
            member,
          });
        });
      });

      const markerId = `am-arrow-${props.id || 'swarm'}`;
      const shadowId = `am-topo-shadow-${props.id || 'swarm'}`;
      const lines = edges.filter((edge) => boxes.has(edge.from) && boxes.has(edge.to));
      const existingPairs = new Set(lines.map((edge) => edge.pairKey));
      const spawnLinks: Array<{ from: string; to: string }> = members
        .filter(
          (member): member is SwarmMemberRecord & { spawnedBy: string } => {
            if (!member.spawnedBy || !boxes.has(member.spawnedBy) || !boxes.has(member.name)) {
              return false;
            }
            const pairKey = [member.spawnedBy, member.name].sort().join('|');
            return !existingPairs.has(pairKey);
          },
        )
        .map((member) => ({ from: member.spawnedBy, to: member.name }));

      const renderNodeAvatarArt = (adapterId: string, cx: number, cy: number) => {
        const mascotUrl = pixelMascotUrl(adapterId);
        if (mascotUrl) {
          return h('image', {
            href: mascotUrl,
            x: cx - 17,
            y: cy - 17,
            width: 34,
            height: 34,
            className: 'am-topo-mascot',
            preserveAspectRatio: 'xMidYMid meet',
          });
        }
        const id = adapterId === 'dsh-native' ? 'dsh' : adapterId;
        const mark = MARKS[id];
        if (mark?.image) {
          return h('image', {
            href: mark.image,
            x: cx - 14,
            y: cy - 14,
            width: 28,
            height: 28,
          });
        }
        if (mark?.paths) {
          return h(
            'g',
            { transform: `translate(${cx - 12}, ${cy - 12})` },
            ...mark.paths.map((part, idx) => h('path', { key: idx, d: part.d, fill: part.fill })),
          );
        }
        if (mark?.d) {
          return h(
            'g',
            { transform: `translate(${cx - 12}, ${cy - 12})` },
            h('path', { d: mark.d, fill: mark.fill }),
          );
        }
        return h(
          'text',
          { x: cx, y: cy + 5, textAnchor: 'middle', className: 'am-topo-name' },
          String(adapterId || '?').slice(0, 1).toUpperCase(),
        );
      };

      return h(
        'svg',
        {
          className: 'am-topo',
          viewBox: `0 0 ${width} ${height}`,
          role: 'img',
          'aria-label': '成员信号流拓扑',
        },
        h(
          'defs',
          null,
          h(
            'marker',
            {
              id: markerId,
              viewBox: '0 0 10 10',
              refX: 8,
              refY: 5,
              markerWidth: 6,
              markerHeight: 6,
              orient: 'auto-start-reverse',
            },
            h('path', { d: 'M0 0L10 5L0 10z', fill: 'currentColor' }),
          ),
          h(
            'filter',
            { id: shadowId, x: '-30%', y: '-30%', width: '160%', height: '170%' },
            h('feDropShadow', {
              dx: 0,
              dy: 2,
              stdDeviation: 3.5,
              floodColor: '#000000',
              floodOpacity: 0.11,
            }),
          ),
        ),
        ...(() => {
          const buildConnectorPath = (from: AmTopoBox, to: AmTopoBox) => {
            const sameRow = from.y === to.y;
            if (sameRow) {
              const cy = from.y + TOPO_AVATAR_R + 4;
              const leftToRight = from.x < to.x;
              const x1 = from.x + TOPO_NODE_W / 2 + (leftToRight ? TOPO_AVATAR_R + 6 : -(TOPO_AVATAR_R + 6));
              const x2 = to.x + TOPO_NODE_W / 2 + (leftToRight ? -(TOPO_AVATAR_R + 6) : TOPO_AVATAR_R + 6);
              const midX = (x1 + x2) / 2;
              return { d: `M ${x1} ${cy} Q ${midX} ${cy - 14}, ${x2} ${cy}`, sameRow: true };
            }
            const down = to.y >= from.y;
            const x1 = from.x + TOPO_NODE_W / 2;
            const y1 = down ? from.y + TOPO_NODE_H - 2 : from.y + 2;
            const x2 = to.x + TOPO_NODE_W / 2;
            const y2 = down ? to.y + 2 : to.y + TOPO_NODE_H - 2;
            const midY = (y1 + y2) / 2;
            return { d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`, sameRow: false };
          };
          return [
            ...spawnLinks.map((link) => {
              const from = boxes.get(link.from)!;
              const to = boxes.get(link.to)!;
              const { d } = buildConnectorPath(from, to);
              return h(
                'path',
                {
                  key: `spawn:${link.from}->${link.to}`,
                  className: 'am-topo-spawn',
                  d,
                },
                h('title', null, `${link.from} 分发了 ${link.to}`),
              );
            }),
            ...lines.map((edge) => {
              const from = boxes.get(edge.from)!;
              const to = boxes.get(edge.to)!;
              const { d, sameRow } = buildConnectorPath(from, to);
              return h(
                'path',
                {
                  key: edge.pairKey,
                  className: `am-topo-edge${sameRow ? ' peer' : ''}${edge.paused ? ' paused' : ''}`,
                  d,
                  'data-pair': edge.pairKey,
                  markerEnd: edge.directed ? `url(#${markerId})` : undefined,
                },
                h(
                  'title',
                  null,
                  `${edge.from} ${edge.directed ? '→' : '↔'} ${edge.to} · ${edge.hops} 次往返${
                    edge.paused ? ` · 已暂停：${edge.pauseReason || '未知原因'}` : ''
                  }`,
                ),
              );
            }),
          ];
        })(),
        ...[...boxes.values()].map((box) => {
          const cx = box.x + TOPO_NODE_W / 2;
          const cy = box.y + TOPO_AVATAR_R + 4;
          const st: { label: string; color: string } = TOPO_STATUS_META[box.member.state] || {
            label: STATUS_LABELS[box.member.state] || String(box.member.state || ''),
            color: '#9ca3af',
          };
          const statusApproxHalf = (st.label.length * 11.5 + 14) / 2;
          return h(
            'g',
            {
              key: box.member.name,
              className: 'am-topo-node',
              'data-role': box.member.role,
              'data-depth': String(box.member.depth ?? 0),
              'data-state': box.member.state,
              'data-adapter': box.member.adapterId,
              'data-clickable': String(Boolean(props.onSelectMember)),
              'data-selected': String(props.selectedName === box.member.name),
              onClick: props.onSelectMember
                ? () => props.onSelectMember?.(box.member.name)
                : undefined,
            },
            h(
              'title',
              null,
              `@${box.member.name} · d${box.member.depth} · ${displayAdapterName(box.member.adapterId)}${
                box.member.model ? ` · ${box.member.model}` : ''
              } · ${st.label}${
                box.member.sessionTurnCount ? ` · ${box.member.sessionTurnCount} 轮` : ''
              }${box.member.scopeSummary ? `\n分工：${box.member.scopeSummary}` : ''}${
                box.member.branch ? `\n分支：${box.member.branch}` : ''
              }`,
            ),
            h('circle', {
              className: 'am-topo-avatar-bg',
              cx,
              cy,
              r: TOPO_AVATAR_R,
              filter: `url(#${shadowId})`,
            }),
            renderNodeAvatarArt(box.member.adapterId, cx, cy),
            h(
              'text',
              {
                className: 'am-topo-name',
                x: cx,
                y: box.y + 72,
                textAnchor: 'middle',
              },
              `@${shorten(box.member.name, 14)}`,
            ),
            h('circle', {
              className: 'am-topo-status-dot',
              cx: cx - statusApproxHalf + 4,
              cy: box.y + 86.5,
              r: 3.5,
              fill: st.color,
            }),
            h(
              'text',
              {
                className: 'am-topo-status',
                x: cx + 6,
                y: box.y + 90,
                textAnchor: 'middle',
              },
              st.label,
            ),
          );
        }),
      );
    });

    interface BoardAgentCapsuleProps {
      name?: string | null;
      adapterId?: string;
      onClick?: () => void;
      key?: string;
    }

    /** Pixel-mascot agent capsule shared across the Swarm board and card views. */
    function BoardAgentCapsule(props: BoardAgentCapsuleProps) {
      const { name, adapterId, onClick } = props;
      const isHost = !name;
      const isAll = name === 'all';
      const label = isHost ? '你' : `@${name}`;
      const tag = onClick ? 'button' : 'span';
      return h(
        tag,
        {
          ...(onClick ? { type: 'button', onClick } : {}),
          className: 'am-board-pill',
          'data-adapter': !isHost && !isAll ? adapterId || '' : '',
          'data-role': isHost ? 'host' : isAll ? 'all' : 'member',
          title: onClick
            ? `点击筛选 ${label} 的相关留言`
            : adapterId
              ? `${label} · ${displayAdapterName(adapterId)}`
              : label,
        },
        !isHost && !isAll && adapterId ? h(AgentFace, { adapterId, size: 14 }) : null,
        h('span', null, label),
      );
    }

    interface SwarmBoardProps {
      posts?: SwarmBoardMessage[];
      members?: SwarmMemberRecord[];
    }

    function SwarmBoard(props: SwarmBoardProps) {
      const posts = props.posts || [];
      const memberByName = new Map<string, SwarmMemberRecord>(
        (props.members || []).map((m) => [m.name, m] as const),
      );
      const [expanded, setExpanded] = React.useState(false);
      if (posts.length === 0) return h('div', { className: 'am-notice' }, '留言板暂无内容。');
      const visible = expanded ? posts : posts.slice(-BOARD_PREVIEW);
      return h(
        'div',
        { className: 'am-swarm-board' },
        h(
          'button',
          {
            type: 'button',
            className: 'am-plan-head',
            onClick: () => setExpanded((value) => !value),
          },
          h('span', null, `留言板 ${posts.length} 条 · 最新 #${posts[posts.length - 1].seq}`),
          h('span', null, expanded ? '▾' : '▸'),
        ),
        ...visible.map((post) => {
          const senderMember = post.sender ? memberByName.get(post.sender) : null;
          const mentions = post.mentions || [];
          return h(
            'div',
            {
              key: post.seq,
              className: 'am-post',
              'data-kind': post.kind || '',
              'data-urgent': String(post.priority === 'urgent'),
            },
            h(
              'div',
              { className: 'am-post-head' },
              h('span', { className: 'am-post-seq' }, `#${post.seq}`),
              h(BoardAgentCapsule, {
                name: post.sender,
                adapterId: senderMember?.adapterId || '',
              }),
              h('span', { className: 'am-arrow' }, '→'),
              ...(mentions.length > 0
                ? mentions.map((target) => {
                    const targetMember = target !== 'all' ? memberByName.get(target) : null;
                    return h(BoardAgentCapsule, {
                      key: target,
                      name: target,
                      adapterId: targetMember?.adapterId || '',
                    });
                  })
                : [h('span', { key: 'none', className: 'am-dim' }, '无')]),
              h(
                'span',
                { className: 'am-post-meta-right' },
                h(
                  'span',
                  { className: 'am-post-kind', 'data-kind': post.kind || '' },
                  POST_KIND_LABELS[post.kind] || post.kind,
                ),
                post.priority === 'urgent'
                  ? h(StatusPill, { tone: 'err', label: '紧急' })
                  : null,
              ),
            ),
            h('div', { className: 'am-post-body' }, post.body),
          );
        }),
      );
    }

    interface SwarmMemberRowProps {
      member: SwarmMemberRecord;
      signals: AmMemberSignals;
    }

    function SwarmMemberRow(props: SwarmMemberRowProps) {
      const member = props.member;
      const signals = props.signals;
      const lines: Array<[string, string]> = [];
      if (signals.doing) lines.push(['doing', `在做：${signals.doing}`]);
      if (signals.plan) lines.push(['plan', `计划：${signals.plan}`]);
      if (signals.blocked) lines.push(['blocked', signals.blocked]);
      if (signals.waitingFor) lines.push(['waiting', `等 ${signals.waitingFor}`]);
      if (member.lastError) lines.push(['blocked', `错误：${member.lastError}`]);

      return h(
        'div',
        { className: 'am-member' },
        h(
          'div',
          { className: 'am-member-head' },
          h(AgentFace, { adapterId: member.adapterId, size: 18 }),
          h(
            'div',
            { className: 'am-row-text' },
            h(
              'div',
              { className: 'am-row-title' },
              member.name,
              h(
                'span',
                { className: 'am-dim' },
                `d${member.depth} · ${displayAdapterName(member.adapterId)}${
                  member.model ? ` · ${member.model}` : ''
                }`,
              ),
              h(StatusPill, { status: member.state }),
            ),
            ...lines.map(([kind, text], index) =>
              h(
                'div',
                { key: index, className: 'am-line', 'data-kind': kind, title: text },
                text,
              ),
            ),
          ),
        ),
      );
    }

    interface SwarmCardProps {
      detail: SwarmDetailView;
    }

    function SwarmCard(props: SwarmCardProps) {
      const s = useMeshStore();
      const detail = props.detail;
      const swarm = detail.swarm;
      const [post, setPost] = React.useState('');
      const [pending, setPending] = React.useState('');
      const budget = detail.budget || { used: 0, limit: 0, remaining: 0 };
      const percent =
        budget.limit > 0 ? Math.min(100, Math.round((budget.used / budget.limit) * 100)) : 0;
      const warnings = s.swarmWarnings.get(swarm.id) || [];
      const restores = detail.pendingRestores || [];

      const run = async (label: string, action: () => Promise<void>) => {
        if (pending) return;
        setPending(label);
        try {
          await action();
        } catch (error) {
          s.reportError(error, `${label}失败`);
        } finally {
          setPending('');
        }
      };

      const send = () =>
        run('发送', async () => {
          const body = post.trim();
          if (!body) return;
          await s.swarmAction(swarm.id, '/send', { body, mentions: [SWARM_COORDINATOR] });
          setPost('');
        });
      const refill = () =>
        run('补充预算', async () => {
          const result = await s.swarmAction(swarm.id, '/refill', {});
          s.patchSwarm(swarm.id, { budget: result.budget, swarm: result.swarm || swarm });
          s.notify();
        });
      const shutdown = () =>
        run('关闭协同', async () => {
          await s.swarmAction(swarm.id, '/shutdown', {});
          s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm.id);
          const coordId = detail.coordinatorSessionId;
          if (coordId) {
            const linkedDshId = s.findDshSessionByAcpSession(coordId);
            if (!linkedDshId || !isDshSessionOpenable(linkedDshId)) {
              await closeAcpSessionSafe(coordId, { worktree: false });
            }
          }
          s.notify();
        });

      return h(
        'div',
        { className: 'am-swarm-card' },
        h(
          'div',
          { className: 'am-swarm-head' },
          h(
            'div',
            { className: 'am-row-text' },
            h(
              'div',
              { className: 'am-row-title' },
              shorten(swarm.title || swarm.goal || swarm.id, 40),
              h(StatusPill, {
                status: swarm.status,
                title: swarm.attentionReason || STATUS_LABELS[swarm.status] || swarm.status,
              }),
            ),
            h('div', { className: 'am-row-hint', title: swarm.goal || '' }, swarm.goal || ''),
            swarm.charter
              ? h(
                  'div',
                  { className: 'am-row-hint', title: swarm.charter },
                  `共享契约：${shorten(swarm.charter, 100)}`,
                )
              : null,
          ),
          h(
            'div',
            { className: 'am-row-actions' },
            h(
              'span',
              {
                className: 'am-meter',
                title: `唤醒预算 已用 ${budget.used} / 上限 ${budget.limit}，剩余 ${budget.remaining}`,
              },
              h(
                'span',
                { className: 'am-meter-bar' },
                h('span', { className: 'am-meter-fill', style: { width: `${percent}%` } }),
              ),
              h('span', null, `${budget.used}/${budget.limit}`),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                onClick: () =>
                  openRightPane({
                    mode: 'swarm',
                    swarmId: swarm.id,
                    tab: 'graph',
                  }),
              },
              '右侧看板',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                disabled: Boolean(pending),
                onClick: () => void refill(),
              },
              '补充预算',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny danger',
                disabled: Boolean(pending),
                onClick: () => void shutdown(),
              },
              '关闭',
            ),
          ),
        ),
        ...warnings.map((message, index) =>
          h('div', { key: index, className: 'am-notice-row', 'data-severity': 'warning' }, message),
        ),
        h(
          'div',
          { className: 'am-swarm-members' },
          ...(detail.members || []).map((member) =>
            h(SwarmMemberRow, {
              key: member.name,
              member,
              signals: memberSignals(member, detail, s),
            }),
          ),
        ),
        h(SwarmTopology, {
          id: swarm.id,
          members: detail.members || [],
          edges: directedEdges(detail),
        }),
        h(SwarmBoard, { posts: detail.board || [], members: detail.members || [] }),
        restores.length > 0
          ? h(
              'div',
              { className: 'am-restores', title: '协同结束时把这些适配器默认值改回原值' },
              ...restores.map((item) =>
                h(
                  'div',
                  { key: `${item.memberName}-${item.kind}` },
                  `${item.memberName} · ${item.adapterId} ${item.kind}：${
                    item.previousValue ?? '?'
                  } ← ${item.appliedValue}`,
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', width: '100%' } },
          h('input', {
            className: 'am-input',
            style: { flex: '1', minWidth: '120px' },
            value: post,
            placeholder: '向协调者追加一条留言…',
            onChange: (event) => setPost(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
                event.preventDefault();
                if (!pending && post.trim()) void send();
              }
            },
          }),
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny primary',
              disabled: Boolean(pending) || !post.trim(),
              onClick: () => void send(),
            },
            '发送',
          ),
        ),
      );
    }

    function SwarmStartForm() {
      const s = useMeshStore();
      const sessions = s.sessions.filter((view) => view.session?.status !== 'closed');
      const current = appCtx?.get?.('sessions')?.list?.getSnapshot?.()?.current;
      const preferred = s.coordinatorDefault(current);
      const [picked, setPicked] = React.useState('');
      const [excluded, setExcluded] = React.useState<string[]>([]);
      const [draftGoal, setDraftGoal] = React.useState<string | null>(null);
      const [pending, setPending] = React.useState(false);
      const adapters = s.adapters.filter((adapter) => adapter.found && adapter.enabled);
      const defaultAdapterOption = adapters[0] ? `adapter:${adapters[0].id}` : '';
      const coordinatorChoice =
        picked || preferred || sessions[0]?.session?.id || defaultAdapterOption;
      const allowed = adapters
        .map((adapter) => adapter.id)
        .filter((id) => !excluded.includes(id));
      const goal = draftGoal ?? s.lastUserPrompt(current);

      const submit = async () => {
        if (!coordinatorChoice || !goal.trim() || allowed.length === 0 || pending) return;
        setPending(true);
        try {
          const isNewAdapter = coordinatorChoice.startsWith('adapter:');
          const payload = isNewAdapter
            ? {
                coordinatorAdapterId: coordinatorChoice.slice('adapter:'.length),
                ...(resolveSessionCwd(appCtx, current)
                  ? { cwd: resolveSessionCwd(appCtx, current) }
                  : {}),
                goal: goal.trim(),
                allowedAdapters: allowed,
              }
            : {
                coordinatorSessionId: coordinatorChoice,
                goal: goal.trim(),
                allowedAdapters: allowed,
              };
          await s.startSwarm(payload);
          setDraftGoal('');
        } catch (error) {
          s.reportServerError(error, '发起协同失败');
        } finally {
          setPending(false);
        }
      };

      if (sessions.length === 0 && adapters.length === 0) {
        return h(
          'div',
          { className: 'am-empty-card' },
          '尚未检测到可用的 Agent CLI，请先在「智能体」中检查配置。',
        );
      }

      return h(
        'div',
        { className: 'am-swarm-start' },
        h(
          'label',
          { className: 'am-field' },
          '协调者',
          h(
            'select',
            {
              className: 'am-select',
              value: coordinatorChoice,
              title: '统筹这次协同的会话或新建 Agent',
              onChange: (event) => setPicked(event.target.value),
            },
            ...sessions.map((view) =>
              h(
                'option',
                { key: view.session.id, value: view.session.id },
                `${displayAdapterName(view.session.adapterId)} · ${view.session.id.slice(0, 8)}${
                  view.session.id === preferred ? ' · 当前会话' : ''
                }`,
              ),
            ),
            ...adapters.map((adapter) =>
              h(
                'option',
                { key: `adapter:${adapter.id}`, value: `adapter:${adapter.id}` },
                `新建 · ${displayAdapterName(adapter.id, adapter.title)}`,
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'am-field' },
          '允许参与',
          h(
            'div',
            { className: 'am-ctrl-group' },
            ...adapters.map((adapter) =>
              h(
                'button',
                {
                  key: adapter.id,
                  type: 'button',
                  className: 'am-chip-toggle',
                  'data-on': String(!excluded.includes(adapter.id)),
                  title: `${displayAdapterName(adapter.id)} · ${adapter.command || ''}`,
                  onClick: () =>
                    setExcluded((prev) =>
                      prev.includes(adapter.id)
                        ? prev.filter((id) => id !== adapter.id)
                        : [...prev, adapter.id],
                    ),
                },
                displayAdapterName(adapter.id),
              ),
            ),
          ),
        ),
        h(
          'label',
          { className: 'am-field' },
          '目标',
          h('textarea', {
            className: 'am-input am-swarm-goal',
            rows: 3,
            value: goal,
            placeholder: '这次协同要完成什么',
            onChange: (event) => setDraftGoal(event.target.value),
          }),
        ),
        h(
          'div',
          { className: 'am-footer-bar' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn primary',
              disabled: !coordinatorChoice || !goal.trim() || allowed.length === 0 || Boolean(pending),
              title: '默认允许成员在各自工作区内读写文件与执行命令',
              onClick: () => void submit(),
            },
            pending ? '发起中…' : '发起协同',
          ),
        ),
      );
    }

    function SwarmSection() {
      const s = useMeshStore();
      const [forceOpen, setForceOpen] = React.useState(false);
      React.useEffect(() => {
        void s.refreshSwarms();
      }, []);
      const formOpen = forceOpen || s.swarms.length === 0;

      return h(
        'div',
        { className: 'am-swarm' },
        s.swarms.length > 0
          ? h(
              'div',
              { className: 'am-footer-bar' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'am-btn',
                  onClick: () => setForceOpen((value) => !value),
                },
                formOpen ? '收起发起表单' : '发起协同',
              ),
            )
          : null,
        formOpen ? h(SwarmStartForm) : null,
        ...s.swarms.map((detail) => h(SwarmCard, { key: detail.swarm.id, detail })),
      );
    }

    function AgentMeshSettingsPage() {
      useMeshStore();
      const [tab, setTab] = React.useState('config');

      return h(
        'div',
        { className: 'am-page am-root' },
        h(
          'div',
          null,
          h('h2', { className: 'am-h1' }, 'Agent Mesh'),
          h('p', { className: 'am-sub' }, '管理本机已安装的官方 Agent CLI、默认配置与 Skill 同步。'),
        ),
        h(ErrorRow),
        h(
          'div',
          { className: 'am-tabs' },
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'config'), onClick: () => setTab('config') },
            '智能体',
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'defaults'), onClick: () => setTab('defaults') },
            '全局默认',
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'skills'), onClick: () => setTab('skills') },
            'Skill 软链同步',
          ),
        ),
        tab === 'config' ? h(AgentRoster, {}) : null,
        tab === 'defaults' ? h(GlobalDefaultsSection) : null,
        tab === 'skills' ? h(SkillSyncSection) : null,
      );
    }

    function AgentMeshBoardPage() {
      const s = useMeshStore();
      const [tab, setTab] = React.useState('agents');
      const activeSessions = s.sessions.filter((v) => v.session?.status !== 'closed');

      return h(
        'div',
        { className: 'am-board am-root' },
        h(
          'div',
          { className: 'am-head-row' },
          h(
            'div',
            null,
            h('h2', { className: 'am-h1' }, 'Agent 协同'),
            h('p', { className: 'am-sub' }, '连接档案、默认模型与运行中的会话。'),
          ),
        ),
        h(ErrorRow),
        s.pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: s.pendingApprovals }) : null,
        h(
          'div',
          { className: 'am-tabs' },
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'agents'), onClick: () => setTab('agents') },
            '智能体',
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'sessions'), onClick: () => setTab('sessions') },
            `活跃会话 (${activeSessions.length})`,
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'swarm'), onClick: () => setTab('swarm') },
            `协同${s.swarms.length > 0 ? ` (${s.swarms.length})` : ''}`,
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'defaults'), onClick: () => setTab('defaults') },
            '全局默认',
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'skills'), onClick: () => setTab('skills') },
            'Skill 软链同步',
          ),
        ),
        tab === 'agents' ? h(AgentRoster, {}) : null,
        tab === 'sessions' ? h(ActiveSessionsSection) : null,
        tab === 'swarm' ? h(SwarmSection) : null,
        tab === 'defaults' ? h(GlobalDefaultsSection) : null,
        tab === 'skills' ? h(SkillSyncSection) : null,
      );
    }

    module.exports.inject = ['slots', 'locale'];
    module.exports.apply = (ctx) => {
      appCtx = ctx;
      const t = ctx.locale.bind(NS);
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'agent-mesh: locale dictionaries',
      );

      ctx.effect(() => {
        if (typeof document === 'undefined') return undefined;
        const style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, 'agent-mesh: native styles');

      ctx.effect(() => {
        syncTakeover();
        return () => {
          takeoverDispose?.();
          takeoverDispose = null;
          takeoverSignature = '';
        };
      }, 'agent-mesh: composer takeover');

      // Watch DSH session list & workspace archive state so archived/deleted chats immediately release ACP sessions.
      const watchedLists = new Set<AmHostListStore>();
      const bindHostList = (listStore: AmHostListStore | null | undefined) => {
        if (!listStore?.subscribe || watchedLists.has(listStore)) return undefined;
        watchedLists.add(listStore);
        const onHostChange = () => {
          keepRowsVisible();
          pruneDeadBindings();
          store.scheduleNotify();
        };
        const unsub = listStore.subscribe(onHostChange);
        onHostChange();
        return () => {
          watchedLists.delete(listStore);
          if (typeof unsub === 'function') unsub();
        };
      };
      ctx.effect(
        () => bindHostList(ctx.get?.('sessions')?.list),
        'agent-mesh: direct sessions list watcher',
      );
      ctx.effect(
        () => bindHostList(ctx.get?.('workspaces')?.list),
        'agent-mesh: direct workspaces list watcher',
      );
      try {
        ctx.inject?.(['sessions'], (scope) => {
          const sessionsSvc = scope.get?.('sessions') || scope.sessions;
          scope.effect?.(() => {
            injectedSessionsSvc = sessionsSvc || null;
            const unbind = bindHostList(sessionsSvc?.list);
            return () => {
              if (injectedSessionsSvc === sessionsSvc) injectedSessionsSvc = null;
              unbind?.();
            };
          }, 'agent-mesh: sessions list watcher');
        });
        ctx.inject?.(['workspaces'], (scope) => {
          const wsSvc = scope.get?.('workspaces') || scope.workspaces;
          scope.effect?.(() => {
            injectedWorkspacesSvc = wsSvc || null;
            const unbind = bindHostList(wsSvc?.list);
            return () => {
              if (injectedWorkspacesSvc === wsSvc) injectedWorkspacesSvc = null;
              unbind?.();
            };
          }, 'agent-mesh: workspaces list watcher');
        });
        ctx.inject?.(['uiWorkspace'], (scope) => {
          const uiWsSvc = scope.get?.('uiWorkspace') || scope.uiWorkspace;
          scope.effect?.(() => {
            injectedUiWorkspaceSvc = uiWsSvc || null;
            return () => {
              if (injectedUiWorkspaceSvc === uiWsSvc) injectedUiWorkspaceSvc = null;
            };
          }, 'agent-mesh: uiWorkspace binding');
        });
        ctx.inject?.(['layout'], (scope) => {
          const layoutSvc = scope.get?.('layout') || scope.layout;
          scope.effect?.(() => {
            injectedLayoutSvc = layoutSvc || null;
            return () => {
              if (injectedLayoutSvc === layoutSvc) injectedLayoutSvc = null;
            };
          }, 'agent-mesh: layout binding');
        });
      } catch (error) {
        console.warn('[agent-mesh] host session watcher failed:', error);
      }

      // 1. Left sidebar menu + full-canvas board
      try {
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'agent-mesh',
              order: 18,
              label: () => t('panel'),
              locale: NS,
            },
            AgentMeshNavIcon,
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'agent-mesh',
              locale: NS,
              inject: () => ({ ctx }),
            },
            AgentMeshBoardPage,
          ),
        );
      } catch (error) {
        console.warn('[agent-mesh] slot registration failed:', error);
      }

      // 2. Settings section
      try {
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'agent-mesh',
              order: 18,
              label: () => t('nav'),
              locale: NS,
            },
            AgentMeshSettingsPage,
          ),
        );
      } catch (error) {
        console.warn('[agent-mesh] slot registration failed:', error);
      }

      // 3. Workspace session row leading logo
      try {
        ctx.slots.inject('sidebar.session.row.leading', () =>
          ctx.slots.register(
            {
              name: 'sidebar.session.row.leading',
              id: 'agent-mesh-logo',
              order: 1,
              inject: (sessionId) => ({ sessionId }),
            },
            WorkspaceRowLeading,
          ),
        );
      } catch (error) {
        console.warn('[agent-mesh] slot registration failed:', error);
      }

      // 4. The single agent switcher inside the resident composer tool row
      try {
        ctx.slots.inject('conversation.input.left', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.left',
              id: 'agent-mesh-switch',
              order: 5,
              inject: (sessionId) => ({ sessionId }),
            },
            ComposerAgentSwitch,
          ),
        );
      } catch (error) {
        console.warn('[agent-mesh] slot registration failed:', error);
      }

      // 5. Right sidebar tab: dedicated Swarm dock
      try {
        ctx.inject?.(['sidebarRightTabs'], (scope) => {
          const tabs = scope.get?.('sidebarRightTabs');
          const registerTab = tabs?.register;
          if (!registerTab) return;
          scope.effect?.(
            () =>
              registerTab({
                id: RIGHT_TAB_ID,
                kind: RIGHT_TAB_ID,
                patterns: ['agent-mesh://**'],
                priority: 'plugin',
                canOpen: () => true,
                title: () => '协同看板',
              }),
            'agent-mesh: right sidebar tab type',
          );
        });
        ctx.slots.inject('sidebar.right.pane.tab.title', () =>
          ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab.title',
              key: RIGHT_TAB_ID,
              locale: NS,
              inject: (sessionId) => ({ sessionId }),
            },
            RightPaneTabTitle,
          ),
        );
        ctx.slots.inject('sidebar.right.pane.tab', () =>
          ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: RIGHT_TAB_ID,
              locale: NS,
              inject: (sessionId) => ({ ctx, sessionId }),
            },
            RightPaneConversation,
          ),
        );
      } catch (error) {
        console.warn('[agent-mesh] slot registration failed:', error);
      }

      // 6. Optional Better Sidebar tab: Swarm dock in DSH right sidebar launcher
      try {
        ctx.inject?.(['betterSidebar'], (scope) => {
          const sidebar = scope.get?.('betterSidebar');
          const registerTab = sidebar?.registerTab;
          if (!registerTab) return;
          scope.effect?.(
            () =>
              registerTab({
                id: 'agent-mesh',
                title: () => '协同看板',
                description: () => '查看 Swarm 协作图、留言板与成员实时过程',
                icon: (size) => h(AgentMeshNavIcon, { size }),
                order: 35,
                single: true,
                component: (tabProps) =>
                  h(RightPaneConversation, {
                    ctx,
                    sessionId: tabProps?.scope?.sessionId || tabProps?.sessionId,
                  }),
              }),
            'agent-mesh: betterSidebar tab',
          );
        });
      } catch (error) {
        console.warn('[agent-mesh] slot registration failed:', error);
      }
    };

    // Test surface: the invariant suite drives the real store, request wrapper and badge.
    module.exports.__testables = {
      store,
      apiJson,
      describeError,
      StatusPill,
      WorktreeActions,
      loadSessionDiff,
      mergeSession,
      closeAcpSession,
      describeMerge,
      decideApproval,
      runSkillSync,
      saveSettings,
      STATUS_TONES,
      STATUS_LABELS,
      SwarmSection,
      SwarmStartForm,
      SwarmCard,
      SwarmBoard,
      SwarmTopology,
      SwarmMemberRow,
      memberSignals,
      directedEdges,
      AgentSwitch,
      ComposerAgentSwitch,
      WorktreeToggle,
      ModelConfigSwitch,
      PermissionSwitch,
      AgentProfileCard,
      AgentRoster,
      MeshConversation,
      MeshComposer,
      RightPaneSwarm,
      RightPaneConversation,
      SwarmComposerBar,
      AgentSlotPopover,
      matchMentionTrigger,
      resolveSwarmSlots,
      parseMentionedMembers,
      sortMembersTree,
      extractCaps,
      MODE_LABELS,
      PERMISSION_POLICY_OPTIONS,
      setSessionPermissionPolicy,
      pruneDeadBindings,
      isDshSessionArchived,
      isDshSessionOpenable,
      ActiveSessionsSection,
    };

    return module.exports;
  },
});
