window.__ModuleLoader__.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: (require) => {
    const module = { exports: {} };
    const React = require('react');
    const h = React.createElement;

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

    // Official provider marks on a 24 grid (same artwork as CrossNode's ui-provider-mark).
    const DEEPSEEK_MARK =
      'M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z';
    const ANTIGRAVITY_MARK =
      'M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z';
    const QODER_WEDGE =
      'M23.376 14.458v-4.056c0-2.304-1.003-4.154-2.748-5.075L11.612.574l-.046.086-.045.086c1.68.886 2.644 2.673 2.644 4.902v4.056a7.928 7.928 0 01-.014.454l-.005.061c-.005.081-.01.164-.018.245a4.897 4.897 0 01-.011.1l-.01.076c-.008.068-.015.135-.025.203l-.018.113-.01.058a9.99 9.99 0 01-.098.513l-.007.03a7.209 7.209 0 01-.074.294l-.024.086c-.027.099-.056.197-.087.296l-.027.085a9.592 9.592 0 01-.111.323l-.033.085-.018.046c-.032.082-.064.166-.098.248-.019.048-.04.096-.061.145l-.007.017a6 6 0 01-.084.187c-.024.056-.05.11-.077.165-.03.061-.058.122-.089.182a9.423 9.423 0 01-.176.332c-.03.056-.062.111-.094.167-.031.053-.062.108-.095.16-.033.055-.066.11-.101.164-.033.053-.065.104-.1.155-.034.055-.07.107-.111.169l-.099.144a15.193 15.193 0 01-.34.457c-.04.05-.08.102-.121.151l-.107.128-.007.008a6.987 6.987 0 01-.262.298l-.149.16-.116.12a9.562 9.562 0 01-.204.198l-.03.03-.072.069a9.05 9.05 0 01-.263.235l-.025.022-.029.026-.042.035a11.7 11.7 0 01-.22.18l-.07.055-.018.013a8.904 8.904 0 01-.194.146c-.029.02-.057.042-.086.063a7.7 7.7 0 01-.22.152l-.057.04a8.865 8.865 0 01-.293.185l-.062.037a10.424 10.424 0 01-.307.173l-.037.02-.196.103-.108.052-.012.006a6.196 6.196 0 01-.315.143c-.065.028-.13.054-.196.08l-.035.014-.086.034c-.07.026-.143.05-.215.075l-.039.014-.064.023a8.056 8.056 0 01-.323.097l-.63.173a7.285 7.285 0 01-.33.08l-.07.015c-.053.012-.104.023-.157.032l-.065.011-.085.015a2.332 2.332 0 01-.194.027l-.085.01a4.715 4.715 0 01-.16.018l-.034.003a4.861 4.861 0 01-.246.016h-.033a2.714 2.714 0 01-.155.005h-.106a3.384 3.384 0 01-.225-.007H4.86l-.15-.012-.066-.006a5.586 5.586 0 01-.187-.02l-.04-.005a5.14 5.14 0 01-.219-.035l-.054-.01a6.943 6.943 0 01-.347-.082l-.03-.008-.038-.01a5.034 5.034 0 01-.269-.086l-.063-.023a4.216 4.216 0 01-.188-.073l-.071-.031-.016-.007a4.959 4.959 0 01-.16-.074l-.026-.013a.164.164 0 00-.014-.007l-.671-.351.486.486h.016l8.995 4.742.093.048.03.014.02.01c.056.026.111.052.169.076l.016.008.073.032.195.076.022.008a.718.718 0 01.03.012l.014.004a4.693 4.693 0 00.323.1l.027.007c.073.02.147.038.22.055l.018.004.027.006.066.013.088.016c.075.014.15.026.226.038l.042.004c.064.009.128.016.193.022l.126.012.06.003.05.002.098.005c.046.002.094.002.14.003h.12c.05 0 .1-.002.161-.005h.033l.07-.004a6.17 6.17 0 00.184-.014l.033-.003a.753.753 0 00.058-.005l.108-.012.081-.01.08-.01.129-.021.082-.014.071-.012c.054-.01.107-.021.16-.033l.066-.013.059-.013c.096-.022.192-.046.287-.073l.63-.172a7.354 7.354 0 00.397-.122l.04-.015c.075-.025.149-.051.222-.078.032-.011.062-.024.093-.037l.03-.012c.067-.027.135-.054.2-.082l.128-.056.195-.09.021-.01.102-.05c.068-.034.135-.069.202-.105l.037-.02.073-.038c.08-.044.16-.092.24-.139l.026-.015a8.086 8.086 0 00.322-.2l.065-.045 1.98.902a1.748 1.748 0 002.472-1.59v-7.33l.004.004z';
    const QODER_RING =
      'M11.617.576a3.904 3.904 0 00-.093-.047c-.016-.009-.033-.016-.05-.024a5.854 5.854 0 00-.166-.077l-.09-.04a4.094 4.094 0 00-.194-.074c-.017-.006-.035-.015-.053-.02l-.013-.005a5.18 5.18 0 00-.277-.088l-.07-.019a4.034 4.034 0 00-.219-.053c-.015-.003-.03-.008-.044-.012L10.253.1l-.057-.011a5.177 5.177 0 00-.225-.036L9.928.047a5.972 5.972 0 00-.191-.022L9.669.02a1.33 1.33 0 00-.058-.005L9.515.009a4.058 4.058 0 00-.111-.005C9.354 0 9.304 0 9.254 0h-.109c-.052 0-.106.004-.16.004L8.884.01A5.32 5.32 0 008.7.022l-.083.006h-.008c-.05.005-.1.013-.15.019l-.12.014c-.056.008-.112.018-.169.028-.037.006-.074.011-.11.018a7.054 7.054 0 00-.572.133l-.63.172c-.111.031-.22.064-.33.1-.037.011-.072.025-.108.037a12.91 12.91 0 00-.345.126c-.067.027-.133.054-.2.083l-.128.055a11.916 11.916 0 00-.318.15 7.376 7.376 0 00-.311.163c-.082.045-.16.092-.24.14a9.424 9.424 0 00-.35.218l-.016.01-.06.04a9.242 9.242 0 00-.51.37 12.54 12.54 0 00-.315.254l-.043.034-.01.007-.045.041c-.09.078-.18.158-.268.24l-.106.101c-.07.067-.139.135-.207.204l-.056.054-.063.067-.153.164-.12.133-.148.17c-.024.03-.049.057-.073.086l-.043.053a5.96 5.96 0 00-.123.155l-.118.151c-.04.053-.08.106-.118.16l-.075.101-.038.056-.107.155-.11.164a9.91 9.91 0 00-.168.265c-.012.02-.023.043-.037.063a12.43 12.43 0 00-.192.335l-.09.168c-.019.034-.04.07-.057.105-.011.022-.02.043-.032.065l-.092.188-.08.167a19.15 19.15 0 00-.083.192c-.017.038-.035.076-.05.115-.008.016-.014.034-.021.051-.035.083-.067.167-.1.253l-.051.134c-.04.11-.077.22-.113.33l-.02.057c0 .002 0 .005-.002.007l-.008.026c-.032.1-.06.2-.09.301l-.023.089c-.027.1-.052.2-.075.301l-.007.03a7.63 7.63 0 00-.057.267l-.008.048c-.015.074-.026.148-.038.223L.082 8.4c-.011.078-.02.156-.029.234-.006.051-.013.103-.017.154a6.57 6.57 0 00-.02.26c-.003.044-.007.086-.009.13-.004.128-.007.257-.007.386v4.056c0 1.478.42 2.741 1.138 3.692A4.75 4.75 0 002.73 18.67l9.015 4.753c-1.656-.874-2.728-2.685-2.73-5.051v-4.056c0-.13.004-.26.01-.39.002-.043.006-.085.01-.128.005-.088.01-.174.019-.261l.017-.155c.01-.077.018-.155.029-.234l.026-.164c.013-.074.025-.15.039-.223.02-.105.04-.21.064-.313l.008-.031c.023-.1.048-.201.075-.301l.023-.088c.028-.1.058-.202.09-.302l.008-.025.021-.063c.036-.11.073-.22.113-.33l.052-.134c.031-.085.065-.169.1-.253.022-.056.047-.111.07-.166a13.856 13.856 0 01.164-.358c.03-.063.06-.126.092-.188l.088-.172a9.22 9.22 0 01.187-.338l.096-.164c.034-.057.069-.112.104-.168l.1-.159a10.49 10.49 0 01.567-.786l.123-.155.116-.139c.05-.057.098-.115.148-.171a14.092 14.092 0 01.272-.297 9.706 9.706 0 01.432-.425c.088-.083.177-.163.268-.241l.054-.048a10.08 10.08 0 01.553-.435l.092-.068c.075-.053.15-.105.226-.156.019-.013.038-.028.06-.04a9.18 9.18 0 01.362-.227c.08-.047.16-.094.241-.139l.11-.058a7.643 7.643 0 01.521-.256l.126-.056a7.509 7.509 0 01.546-.208l.107-.037c.11-.036.22-.069.33-.1l.63-.172c.095-.026.191-.05.287-.072l.097-.02c.062-.014.125-.029.187-.04l.114-.018c.055-.01.11-.02.166-.028.04-.006.08-.01.12-.014.053-.007.105-.014.157-.019l.083-.006c.061-.005.123-.01.184-.013.034-.003.067-.003.101-.004l.16-.006h.11a3.187 3.187 0 01.261.008l.153.01.067.007c.064.006.128.013.192.022l.043.005a5.232 5.232 0 01.281.047l.141.03c.073.016.146.035.218.053l.07.019c.094.026.187.055.278.087l.067.025a4.326 4.326 0 01.449.19l.143.072L11.617.576z';
    const blob = (d, fill, blur) =>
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

    const MARKS = {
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
.am-root{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--dsw-alias-label-primary,#111827)}
.am-root button,.am-root select,.am-root textarea,.am-root input{font-family:inherit}
.am-logo{display:block;flex:none}
.am-logo-fallback{display:inline-flex;align-items:center;justify-content:center;border-radius:999px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.16));color:var(--dsw-alias-label-secondary,#4b5563);font-weight:600;flex:none}

/* takeover: one transcript + one composer, replacing the resident composer */
.am-mesh{display:flex;flex-direction:column;gap:10px;width:min(calc(var(--dsh-chat-content-width,720px) + 32px),100%);margin:0 auto;height:calc(var(--dsh-conversation-viewport-height,70vh) - 20px);min-height:320px}
[data-conversation-content]:has(.am-mesh) [data-slot="conversation.session"]{display:none}
.am-mesh-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 4px;min-height:26px}
.am-mesh-id{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-id .am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-mesh-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding:2px 4px 6px}
.am-empty{margin:auto;font-size:12.5px;color:var(--dsw-alias-label-tertiary,#6b7280);text-align:center}

.am-msg{font-size:13.5px;line-height:1.6;word-break:break-word}
.am-msg.user{align-self:flex-end;max-width:82%;padding:8px 13px;border-radius:16px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,#111827);white-space:pre-wrap}
.am-msg.assistant{max-width:100%;color:var(--dsw-alias-label-primary,#111827)}
.am-msg.error{font-size:12px;color:#dc2626;padding:2px 4px}
.am-md p{margin:0 0 8px}
.am-md p:last-child{margin-bottom:0}
.am-md code{padding:1px 5px;border-radius:5px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));font:12px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}
.am-md pre{margin:0 0 8px;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1));overflow:auto}
.am-md pre code{padding:0;background:transparent;font-size:12px;line-height:1.5}
.am-md a{color:inherit;text-decoration:underline}
.am-think{font-size:12px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-think-toggle{border:0;background:transparent;padding:0;color:inherit;font-weight:500;font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.am-think-body{margin-top:4px;padding:6px 10px;border-left:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));white-space:pre-wrap;font-size:11.5px}
.am-tool{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;padding:1px 2px}
.am-tool[data-status="failed"],.am-tool[data-status="error"]{color:#dc2626}

.am-composer,.am-composer *,.am-status-row{box-sizing:border-box}
.am-composer{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:28px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));padding:8px 0 0;display:flex;flex-direction:column;gap:12px;box-shadow:0 2px 12px rgba(0,0,0,.04)}
.am-textarea{width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:14px;line-height:24px;resize:none;outline:none;min-height:36px;max-height:var(--dsh-composer-text-max-height,336px);padding:4px 14px 0;overflow-y:auto}
.am-bar{display:flex;align-items:center;gap:8px;flex-wrap:nowrap;padding:0 12px 8px;min-height:42px}
.am-bar > .am-ctrl-group{flex-wrap:nowrap;min-width:0;flex:1 1 auto}
.am-bar > .am-ctrl-group:last-child{flex:none;margin-left:auto}
.am-status-row{display:flex;align-items:center;justify-content:center;gap:12px;min-height:24px;padding:0 16px 4px;margin-top:-4px}
.am-ctrl-group{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.am-ghost-select{height:26px;max-width:150px;min-width:56px;flex:0 1 auto;padding:0 6px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500;font-size:11.5px;cursor:pointer;outline:none}
.am-ghost-select:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-send-circle{width:30px;height:30px;border-radius:999px;border:0;background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;font-size:14px}
.am-bar > .am-ctrl-group:last-child{margin-left:auto}
.am-send-circle:disabled{opacity:.3;cursor:not-allowed}

.am-btn{height:28px;padding:0 11px;border-radius:8px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
.am-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-btn:disabled{opacity:.45;cursor:not-allowed}
.am-btn.primary{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-btn.primary:hover:not(:disabled){opacity:.88;background:var(--dsw-alias-label-primary,#111827)}
.am-btn.tiny{height:24px;padding:0 8px;font-size:11.5px;border-radius:6px}
.am-btn.danger{color:#dc2626;border-color:rgba(220,38,38,.35)}
.am-dot{width:7px;height:7px;border-radius:999px;display:inline-block;flex:none;background:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-dot.ok{background:#22c55e}
.am-dot.warn{background:#f59e0b}
.am-notice{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280);word-break:break-all}

/* single agent switcher (composer tool row) */
.am-switch-wrap{position:relative;display:inline-flex}
.am-switch{height:26px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500;font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.am-switch:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-switch-caret{font-size:9px;opacity:.6}
.am-menu{position:absolute;left:0;bottom:calc(100% + 6px);z-index:40;min-width:230px;padding:6px;border-radius:12px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:2px}
.am-menu[data-open="down"]{bottom:auto;top:calc(100% + 6px)}
.am-menu-item{display:flex;align-items:center;gap:8px;width:100%;padding:7px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:12.5px;cursor:pointer;text-align:left}
.am-menu-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-menu-item[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))}
.am-menu-danger{color:#dc2626}
.am-menu-item .am-menu-hint{margin-left:auto;font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-menu-sep{height:0.5px;margin:4px 2px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.18))}
.am-menu-check{display:flex;align-items:center;gap:6px;padding:5px 8px;font-size:12px;color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;user-select:none}

.am-approval-row{border:0.5px solid rgba(245,158,11,.55);border-radius:10px;padding:8px 10px;background:rgba(245,158,11,.06);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px}
.am-diff-box{margin:0;padding:10px 12px;border-radius:10px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04));font:11.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;max-height:220px;overflow:auto;white-space:pre-wrap}

/* board / settings */
.am-page{max-width:780px;padding:8px 0 36px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-board{max-width:1080px;margin:0 auto;padding:24px 28px 48px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-head-row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.am-h1{margin:0;font-size:18px;font-weight:600;line-height:26px}
.am-sub{margin:4px 0 0;font-size:13px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-tabs{display:flex;gap:22px;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));margin-top:2px}
.am-tab{position:relative;border:0;background:transparent;padding:7px 1px 9px;font-weight:500;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer}
.am-tab:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-tab[data-active=true]{color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-tab[data-active=true]::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:2px 2px 0 0;background:var(--dsw-alias-label-primary,#111827)}
.am-group-title{margin:0 0 8px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-list{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:12px;overflow:hidden;background:var(--dsw-alias-bg-layer-1,transparent)}
.am-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-row:first-child{border-top:0}
.am-row-main{display:flex;align-items:center;gap:10px;min-width:0;flex:1}
.am-row-text{min-width:0;flex:1}
.am-row-title{display:flex;align-items:center;gap:6px;font-size:13.5px;font-weight:500;color:var(--dsw-alias-label-primary,#111827)}
.am-row-hint{font-size:12px;color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-row-actions{display:flex;align-items:center;gap:8px;flex:none}
.am-switch-toggle{position:relative;width:32px;height:18px;border-radius:999px;border:0;background:var(--dsw-alias-border-l2,rgba(128,128,128,.35));cursor:pointer;padding:2px;transition:background .15s}
.am-switch-toggle[data-on=true]{background:var(--dsw-alias-label-primary,#111827)}
.am-switch-knob{display:block;width:14px;height:14px;border-radius:999px;background:var(--dsw-alias-bg-base,#fff);transition:transform .15s}
.am-switch-toggle[data-on=true] .am-switch-knob{transform:translateX(14px)}
.am-footer-bar{display:flex;align-items:center;justify-content:flex-end;gap:10px}

/* member profile */
.am-roster{display:grid;grid-template-columns:240px minmax(0,1fr);gap:16px;align-items:start}
@media (max-width:860px){.am-roster{grid-template-columns:1fr}}
.am-roster-list{display:flex;flex-direction:column;gap:6px}
.am-roster-item{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border-radius:12px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:transparent;color:inherit;cursor:pointer;text-align:left}
.am-roster-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.06))}
.am-roster-item[data-selected=true]{border-color:var(--dsw-alias-label-primary,#111827);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06))}
.am-profile{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:14px;background:var(--dsw-alias-bg-layer-1,transparent)}
.am-profile-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.am-profile-id{display:flex;align-items:center;gap:12px;min-width:0}
.am-profile-name{margin:0;font-size:16px;font-weight:600}
.am-profile-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:3px;font-size:12px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:500;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-pill.ok{color:#15803d;border-color:rgba(21,128,61,.35)}
.am-pill.warn{color:#b45309;border-color:rgba(180,83,9,.35)}
.am-defaults{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
.am-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-input,.am-select{height:30px;padding:0 9px;border-radius:8px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,#111827);font-size:12.5px;outline:none}
.am-input:focus,.am-select:focus{border-color:var(--dsw-alias-label-primary,#111827)}
.am-kv{display:grid;grid-template-columns:110px minmax(0,1fr);gap:6px 12px;font-size:12px}
.am-kv dt{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-kv dd{margin:0;color:var(--dsw-alias-label-secondary,#4b5563);word-break:break-all}
.am-row-logo{display:inline-flex;align-items:center;justify-content:center;margin-right:5px;flex:none;vertical-align:middle}

/* pixel mascot: which agent is answering */
.am-mascot{display:inline-block;flex:none;background-repeat:no-repeat;background-size:100% 100%;image-rendering:pixelated}
.am-composer{position:relative}
.am-composer-top{position:absolute;left:12px;top:-12px;display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px 0 3px;border-radius:999px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);max-width:72%}
.am-composer-top .am-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.am-msg.assistant{display:flex;gap:8px;align-items:flex-start}
.am-msg.assistant .am-msg-body{flex:1;min-width:0}
.am-msg.user .am-attach-row{justify-content:flex-end;margin-top:6px}

/* attachments, mention/command menus, queue */
.am-attach-row{display:flex;flex-wrap:wrap;gap:6px}
.am-chip{display:inline-flex;align-items:center;gap:6px;max-width:230px;height:24px;padding:0 5px 0 8px;border-radius:999px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));font-size:11.5px;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-chip img{width:16px;height:16px;border-radius:3px;object-fit:cover;flex:none}
.am-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-chip-x{border:0;background:transparent;color:inherit;cursor:pointer;font-size:12px;line-height:1;padding:0 2px}
.am-drop{outline:1.5px dashed var(--dsw-alias-label-tertiary,#9ca3af);outline-offset:3px}
.am-pop{position:absolute;left:8px;right:8px;bottom:calc(100% + 6px);z-index:40;max-height:230px;overflow-y:auto;padding:5px;border-radius:12px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:1px}
.am-pop-item{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:12px;cursor:pointer;text-align:left}
.am-pop-item[data-active="true"]{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))}
.am-pop-item .am-menu-hint{margin-left:auto;font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-pop-empty{padding:6px 8px;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-queue{display:flex;flex-direction:column;gap:4px}
.am-queue-row{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:10px;border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32));font-size:12px;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-queue-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* plan, notices, tool details, usage meter */
.am-plan{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:12px;padding:8px 10px;font-size:12px;display:flex;flex-direction:column;gap:5px}
.am-plan-head{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;border:0;background:transparent;padding:0;font-weight:600;font-size:12px;color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;text-align:left}
.am-plan-item{display:flex;align-items:flex-start;gap:6px;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-plan-item[data-status="completed"]{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-notice-row{display:flex;align-items:flex-start;gap:8px;padding:6px 9px;border-radius:10px;font-size:12px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));color:var(--dsw-alias-label-secondary,#4b5563)}
.am-notice-row[data-severity="error"]{border-color:rgba(220,38,38,.45);color:#b91c1c}
.am-notice-row[data-severity="warning"]{border-color:rgba(245,158,11,.5);color:#b45309}
.am-notice-body{flex:1;min-width:0}
.am-tool{flex-wrap:wrap}
.am-tool-main{display:flex;align-items:center;gap:6px;min-width:0}
.am-tool-toggle{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:0 2px;text-decoration:underline}
.am-tool-detail{width:100%;margin:2px 0 0 14px;padding:6px 8px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1));font-size:11px;white-space:pre-wrap;max-height:190px;overflow:auto}
.am-meter{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-meter-bar{width:54px;height:4px;border-radius:2px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.22));overflow:hidden;flex:none}
.am-meter-fill{height:100%;background:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-pane{height:100%;min-height:0;width:100%}
.am-error-inline{font-size:11.5px;color:#b91c1c}
`;

    const RIGHT_TAB_ID = 'agent-mesh-chat';

    let appCtx = null;
    let takeoverDispose = null;
    let takeoverSignature = '';
    let warnedMissingStatus = false;

    function AgentLogo(props) {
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
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const mix = (a, b, t) => {
      const to = rgb(b);
      return (
        '#' +
        rgb(a)
          .map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0'))
          .join('')
      );
    };
    const band = (t, steps = 4) =>
      Math.round(Math.max(0, Math.min(1, t)) * (steps - 1)) / (steps - 1);
    const grad = (stops, t) => {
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
    const rect = (x0, y0, x1, y1) => (x, y) => x > x0 && x < x1 + 1 && y > y0 && y < y1 + 1;
    const any = (...masks) => (x, y) => masks.some((m) => m(x, y));

    function paint(n, draw) {
      const grid = Array.from({ length: n }, () => Array(n).fill(null));
      const set = (x, y, colour) => {
        if (x >= 0 && y >= 0 && x < n && y < n) grid[y][x] = colour;
      };
      draw({
        shape(mask, fill, line) {
          const inside = (x, y) => x >= 0 && y >= 0 && x < n && y < n && mask(x + 0.5, y + 0.5);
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
    function fromMask(rows, colour) {
      const n = rows[0].length;
      const top = Math.floor((n - rows.length) / 2);
      return Array.from({ length: n }, (_, y) =>
        [...(rows[y - top] ?? '.'.repeat(n))].map((ch, x) => (ch === '#' ? colour(x, y) : null)),
      );
    }

    const SPRITES = {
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
          const cloud = (x, y) =>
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
            const left = [[2, '#ff5a3a'], [7, '#fbbc04'], [12.5, '#34a853'], [18, '#1a9be0'], [23, '#3b82f6']];
            const right = [[2, '#ff5a3a'], [7, '#ef4444'], [12.5, '#c84aa6'], [18, '#8b5cf6'], [23, '#3b82f6']];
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
          const duck = (x, y) =>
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

    const mascotUrls = new Map();

    function pixelMascotUrl(adapterId) {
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

    function AgentFace(props) {
      const url = pixelMascotUrl(props.adapterId);
      const size = props.size || 20;
      if (!url) return h(AgentLogo, { adapterId: props.adapterId, size });
      return h('span', {
        className: `am-mascot${props.className ? ` ${props.className}` : ''}`,
        title: props.title || displayAdapterName(props.adapterId),
        style: { width: size, height: size, backgroundImage: `url(${url})` },
      });
    }

    function AgentMeshNavIcon(props) {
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

    function displayAdapterName(id, title) {
      if (id === 'qoder') return 'Qoder CLI';
      if (id === 'antigravity') return 'Antigravity';
      if (id === 'dsh') return 'DeepSeek Harness';
      return title || id;
    }

    const MODE_LABELS = {
      default: '默认',
      auto: '自动',
      plan: '计划模式',
      'accept-edits': '接受编辑',
      acceptedits: '接受编辑',
      dontask: '不询问',
      yolo: '全权自动',
      'read-only': '只读',
      readonly: '只读',
      architect: '架构',
      ask: '每次询问',
    };
    const EFFORT_LABELS = {
      off: '关闭',
      none: '关闭',
      minimal: '最低',
      low: '低',
      medium: '中',
      high: '高',
      max: '最高',
      xhigh: '极高',
    };

    function localizeOption(map, id, fallback) {
      const key = String(id || '');
      return map[key] || map[key.toLowerCase()] || fallback || key;
    }

    function extractCaps(adapter, liveSession) {
      const caps = liveSession
        ? {
            models: liveSession.models,
            modes: liveSession.modes,
            configOptions: liveSession.configOptions,
          }
        : adapter?.capabilities;

      if (!caps) return { models: null, efforts: null, modes: null };

      let models = null;
      const modelCfg = (caps.configOptions || []).find(
        (o) => o.category === 'model' || o.id === 'model',
      );
      if (modelCfg && Array.isArray(modelCfg.options) && modelCfg.options.length > 0) {
        models = {
          source: 'config',
          configId: modelCfg.id,
          currentId: String(modelCfg.currentValue || ''),
          options: modelCfg.options.map((o) => ({
            id: String(o.value),
            label: o.name || String(o.value),
          })),
        };
      } else if (caps.models?.availableModels?.length) {
        models = {
          source: 'models',
          currentId: caps.models.currentModelId || '',
          options: caps.models.availableModels.map((m) => ({
            id: m.modelId,
            label: m.name || m.modelId,
          })),
        };
      }

      let efforts = null;
      const effortCfg = (caps.configOptions || []).find(
        (o) => o.category === 'thought_level' || /reason|thought|effort/i.test(o.id),
      );
      if (effortCfg && Array.isArray(effortCfg.options) && effortCfg.options.length > 0) {
        efforts = {
          configId: effortCfg.id,
          label: effortCfg.name || '思考强度',
          currentId: String(effortCfg.currentValue || ''),
          options: effortCfg.options.map((o) => ({
            id: String(o.value),
            label: o.name || String(o.value),
          })),
        };
      }

      let modes = null;
      if (caps.modes?.availableModes?.length) {
        modes = {
          currentId: caps.modes.currentModeId || '',
          options: caps.modes.availableModes.map((m) => ({
            id: m.id,
            label: m.name || m.id,
          })),
        };
      }

      return { models, efforts, modes };
    }

    const store = {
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
      busyPairs: new Set(),
      diffByPair: new Map(),
      probingIds: new Set(),
      autoProbedOnce: new Set(),
      nudgedIds: new Set(),
      seenInList: new Set(),
      commandsByPair: new Map(),
      usageByPair: new Map(),
      tokenTotalsByPair: new Map(),
      planByPair: new Map(),
      noticesByPair: new Map(),
      queueByPair: new Map(),
      statsByPair: new Map(),
      splitSessionId: null,
      listeners: new Set(),
      refCount: 0,
      es: null,

      notify() {
        for (const fn of this.listeners) {
          try {
            fn();
          } catch {}
        }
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
          void this.refreshState();
          this.connectSse();
        }
      },

      release() {
        this.refCount = Math.max(0, this.refCount - 1);
        if (this.refCount === 0 && this.es) {
          this.es.close();
          this.es = null;
        }
      },

      applySnapshot(data) {
        this.adapters = data.adapters || [];
        this.settings = data.settings || this.settings;
        this.sessions = data.sessions || [];
        this.pendingApprovals = data.pendingApprovals || [];
        if (data.bindings) {
          this.bindings = data.bindings;
          for (const id of Object.keys(this.targetBySession)) {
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
          const res = await fetch('/agent-mesh/api/state');
          if (!res.ok) return;
          this.applySnapshot(await res.json());
        } catch {}
      },

      async refreshSkills(scope = 'global', projectDir = '') {
        try {
          const params = new URLSearchParams({ scope });
          if (projectDir) params.set('projectDir', projectDir);
          const res = await fetch(`/agent-mesh/api/skills/status?${params.toString()}`);
          if (!res.ok) return;
          this.skillsReport = await res.json();
          this.notify();
        } catch {}
      },

      async probeAdapter(adapterId, cwd = '') {
        if (this.probingIds.has(adapterId)) return null;
        this.probingIds.add(adapterId);
        this.notify();
        try {
          const res = await fetch(`/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(cwd ? { cwd } : {}),
          });
          const report = await res.json().catch(() => null);
          await this.refreshState();
          return report;
        } finally {
          this.probingIds.delete(adapterId);
          this.notify();
        }
      },

      ensureProbed(adapterId) {
        if (!adapterId || adapterId === 'dsh') return;
        const adapter = this.adapters.find((a) => a.id === adapterId);
        if (!adapter || !adapter.found || !adapter.enabled) return;
        if (adapter.capabilities || this.autoProbedOnce.has(adapterId)) return;
        this.autoProbedOnce.add(adapterId);
        void this.probeAdapter(adapterId);
      },

      connectSse() {
        if (typeof EventSource === 'undefined' || this.es) return;
        const es = new EventSource('/agent-mesh/api/events');
        this.es = es;
        es.onmessage = (msg) => {
          try {
            const ev = JSON.parse(msg.data);
            if (ev.type === 'snapshot') {
              this.applySnapshot(ev);
              return;
            }
            if (ev.type === 'bindings_updated') {
              this.applySnapshot({ bindings: ev.bindings || {} });
              return;
            }
            if (ev.type === 'approval_requested') {
              if (!this.pendingApprovals.some((a) => a.id === ev.approval.id)) {
                this.pendingApprovals = [...this.pendingApprovals, ev.approval];
                this.notify();
              }
              return;
            }
            if (ev.type === 'approval_resolved') {
              this.pendingApprovals = this.pendingApprovals.filter(
                (a) => a.id !== ev.approvalId,
              );
              this.notify();
              return;
            }
            if (ev.type === 'turn_event') {
              this.appendTurnEvent(ev.sessionId, ev.event);
              return;
            }
            if (
              ev.type === 'session_spawned' ||
              ev.type === 'session_status' ||
              ev.type === 'session_closed' ||
              ev.type === 'session_merged' ||
              ev.type === 'config_updated'
            ) {
              void this.refreshState();
            }
          } catch {}
        };
      },

      findPairByBoundSession(acpSessionId) {
        for (const [pair, sid] of this.boundSessionByPair.entries()) {
          if (sid === acpSessionId) return pair;
        }
        return null;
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
        this.notify();
      },

      appendTurnEvent(acpSessionId, te) {
        const pair = this.findPairByBoundSession(acpSessionId);
        if (!pair || !te) return;
        if (te.type === 'thought_delta') {
          this.appendMessage(pair, { role: 'thought', text: te.text, streaming: true });
        } else if (te.type === 'text_delta') {
          this.appendMessage(pair, { role: 'assistant', text: te.text, streaming: true });
        } else if (te.type === 'tool_call') {
          this.appendMessage(pair, {
            role: 'tool',
            text: te.title,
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
            this.notify();
          }
        } else if (te.type === 'permission_requested') {
          this.appendMessage(pair, { role: 'tool', text: `等待授权：${te.title}`, status: 'pending' });
        } else if (te.type === 'commands_update') {
          this.commandsByPair.set(pair, te.commands || []);
          this.notify();
        } else if (te.type === 'usage') {
          this.usageByPair.set(pair, {
            used: te.used,
            size: te.size,
            cost: te.cost ?? null,
            updatedAt: new Date().toISOString(),
          });
          this.notify();
        } else if (te.type === 'plan') {
          this.planByPair.set(pair, te.entries || []);
          this.notify();
        } else if (te.type === 'plan_cleared') {
          this.planByPair.delete(pair);
          this.notify();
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
          this.notify();
        } else if (te.type === 'config_update') {
          void this.refreshState();
        }
      },

      targetFor(sessionId) {
        return this.targetBySession.get(sessionId) || 'dsh';
      },

      isExternal(sessionId) {
        return this.targetFor(sessionId) !== 'dsh';
      },

      externalIds() {
        const ids = [];
        for (const [id, adapterId] of this.targetBySession.entries()) {
          if (adapterId && adapterId !== 'dsh') ids.push(id);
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

      async setTarget(sessionId, adapterId) {
        if (!sessionId || sessionId === '__hero__') return;
        if (adapterId === 'dsh') {
          this.targetBySession.delete(sessionId);
          syncTakeover();
          this.notify();
          try {
            await fetch(`/agent-mesh/api/bindings/${encodeURIComponent(sessionId)}`, {
              method: 'DELETE',
            });
          } catch {}
          await this.refreshState();
          return;
        }
        const cwd = resolveSessionCwd(appCtx, sessionId);
        this.targetBySession.set(sessionId, adapterId);
        syncTakeover();
        this.notify();
        await persistBinding(sessionId, adapterId, {
          title: displayAdapterName(adapterId),
          cwd,
          workspaceMode: this.getWorkspaceMode(sessionId),
        });
        if (this.messageCount(sessionId) === 0) {
          await renameDshSession(sessionId, displayAdapterName(adapterId));
        }
        await this.refreshState();
      },
    };

    function useMeshStore() {
      const [, setTick] = React.useState(0);
      React.useEffect(() => store.subscribe(() => setTick((n) => n + 1)), []);
      return store;
    }

    function resolveSessionCwd(ctx, sessionId) {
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
      } catch {}
      return store.settings?.defaultCwd || '';
    }

    function pruneDeadBindings() {
      const sessions = appCtx?.get?.('sessions');
      const snap = sessions?.list?.getSnapshot?.();
      if (!snap || snap.phase !== 'ready') return;
      const byId = snap.byId || {};
      for (const id of store.externalIds()) {
        if (byId[id]) {
          store.seenInList.add(id);
          continue;
        }
        if (!store.seenInList.has(id)) continue;
        store.seenInList.delete(id);
        store.targetBySession.delete(id);
        const binding = store.bindings[id];
        if (binding?.acpSessionId) {
          const isolated = binding.workspaceMode === 'worktree';
          fetch(`/agent-mesh/api/sessions/${encodeURIComponent(binding.acpSessionId)}/close`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ removeWorktree: isolated, deleteBranch: isolated, force: true }),
          }).catch(() => {});
        }
        fetch(`/agent-mesh/api/bindings/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(
          () => {},
        );
      }
    }

    function keepRowsVisible() {
      const sessions = appCtx?.get?.('sessions');
      if (!sessions?.handleSessionStatus) {
        if (!warnedMissingStatus) {
          warnedMissingStatus = true;
          console.warn('[agent-mesh] sessions.handleSessionStatus unavailable; bound rows stay hidden');
        }
        return;
      }
      const byId = sessions.list?.getSnapshot?.()?.byId || {};
      for (const id of store.externalIds()) {
        if (store.nudgedIds.has(id)) continue;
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
    function syncTakeover() {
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

    async function renameDshSession(sessionId, title) {
      const sessions = appCtx?.get?.('sessions');
      if (!sessions || !title) return;
      try {
        if (sessions.using) {
          await sessions.using(sessionId, { source: 'agent-mesh' }, (reference) =>
            reference.binding.session.rename(title),
          );
          return;
        }
        const binding = sessions.binding?.(sessionId);
        await binding?.session?.rename?.(title);
      } catch (error) {
        console.warn('[agent-mesh] rename failed:', error);
      }
    }

    function openDshSession(sessionId) {
      try {
        appCtx?.get?.('uiWorkspace')?.openSession?.(sessionId);
      } catch (error) {
        console.warn('[agent-mesh] open session failed:', error);
      }
    }

    async function createDshSession(cwd) {
      const sessions = appCtx?.get?.('sessions');
      if (!sessions?.create) return null;
      const workspaces = appCtx?.get?.('workspaces')?.list?.getSnapshot?.();
      const match = Array.isArray(workspaces?.items)
        ? workspaces.items.find((w) => w.path && cwd && w.path.toLowerCase() === cwd.toLowerCase())
        : undefined;
      if (match?.workspaceId) return sessions.create({ workspaceId: match.workspaceId });
      return sessions.create(cwd ? { cwd } : {});
    }

    async function persistBinding(dshSessionId, adapterId, extra) {
      if (!dshSessionId || dshSessionId === '__hero__') return;
      const pair = `${dshSessionId}:${adapterId}`;
      const msgs = (store.messagesByPair.get(pair) || []).map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
      }));
      try {
        await fetch(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            adapterId,
            messages: msgs,
            ...extra,
          }),
        });
      } catch {}
    }

    async function startConversation(options) {
      const { adapterId, baseSessionId, workspaceMode, workspaceId } = options;
      let cwd = options.cwd || '';
      let sessionId = null;
      try {
        if (workspaceId) {
          const items = appCtx?.get?.('workspaces')?.list?.getSnapshot?.()?.items || [];
          const workspace = items.find((w) => w.workspaceId === workspaceId);
          cwd = workspace?.path || cwd;
          sessionId = await appCtx.get('sessions').create({ workspaceId });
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
      await persistBinding(sessionId, adapterId, {
        title: displayAdapterName(adapterId),
        cwd,
        workspaceMode: mode,
      });
      await renameDshSession(sessionId, displayAdapterName(adapterId));
      await store.refreshState();
      return sessionId;
    }

    async function sendToExternalAgent(opts) {
      const { sessionKey, adapterId, prompt, cwd, content, attachments } = opts;
      const pair = `${sessionKey}:${adapterId}`;
      const boundSessionId = store.boundSessionByPair.get(pair);
      const wsMode = store.getWorkspaceMode(sessionKey);
      const adapter = store.adapters.find((a) => a.id === adapterId);
      const modelId = store.selectedModelByPair.get(pair) || adapter?.defaultModelId;
      const reasoningEffort =
        store.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort;
      const modeId = store.selectedModeByPair.get(pair) || adapter?.defaultModeId;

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
        const res = await fetch('/agent-mesh/api/ask', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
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
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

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
        });
        if (isFirstTurn) await renameDshSession(sessionKey, title);

        await store.refreshState();
      } catch (err) {
        store.appendMessage(pair, {
          role: 'error',
          text: err instanceof Error ? err.message : String(err),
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

    async function flushQueue(sessionKey, adapterId, cwd) {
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

    async function steerQueuedItem(opts) {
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

      const boundSessionId = store.boundSessionByPair.get(pair);
      if (boundSessionId) {
        await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/cancel`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        }).catch(() => {});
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

    /** Small markdown subset: fenced code, inline code, bold, links, paragraphs. */
    function renderInline(text, keyPrefix) {
      const nodes = [];
      const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
      let last = 0;
      let match;
      let index = 0;
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) nodes.push(text.slice(last, match.index));
        const token = match[0];
        if (token.startsWith('`')) {
          nodes.push(h('code', { key: `${keyPrefix}-${index++}` }, token.slice(1, -1)));
        } else if (token.startsWith('**')) {
          nodes.push(h('strong', { key: `${keyPrefix}-${index++}` }, token.slice(2, -2)));
        } else {
          const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
          nodes.push(
            h('a', { key: `${keyPrefix}-${index++}`, href: link[2], target: '_blank', rel: 'noreferrer' }, link[1]),
          );
        }
        last = match.index + token.length;
      }
      if (last < text.length) nodes.push(text.slice(last));
      return nodes;
    }

    function Markdown(props) {
      const blocks = [];
      const lines = String(props.text || '').split('\n');
      let buffer = [];
      let fence = null;
      let fenceLines = [];
      const flushParagraph = (key) => {
        if (buffer.length === 0) return;
        const paragraphs = buffer.join('\n').split(/\n{2,}/);
        for (const [pIndex, para] of paragraphs.entries()) {
          const pieces = para.split('\n');
          blocks.push(
            h(
              'p',
              { key: `${key}-p${pIndex}` },
              ...pieces.map((piece, lineIndex) =>
                lineIndex === 0
                  ? renderInline(piece, `${key}-p${pIndex}-${lineIndex}`)
                  : h(React.Fragment, { key: `${key}-p${pIndex}-${lineIndex}` }, h('br'), ...renderInline(piece, `${key}-p${pIndex}-${lineIndex}`)),
              ),
            ),
          );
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
            blocks.push(
              h('pre', { key: `code-${lineIndex}` }, h('code', null, fenceLines.join('\n'))),
            );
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
        blocks.push(h('pre', { key: 'code-open' }, h('code', null, fenceLines.join('\n'))));
      }
      flushParagraph('tail');
      return h('div', { className: 'am-md' }, ...blocks);
    }

    function ThoughtBlock(props) {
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
    }

    const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
    const TEXT_LIKE =
      /\.(txt|md|markdown|json|jsonc|ya?ml|toml|ini|cfg|conf|csv|tsv|log|xml|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|sql|graphql|env)$/i;

    function shortPath(value) {
      const parts = String(value || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean);
      return parts.length <= 2 ? String(value || '') : `…/${parts.slice(-2).join('/')}`;
    }

    function readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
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
    function hostPathFor(file) {
      try {
        const path = globalThis.__DSH_HOST_PATHS__?.pathFor?.(file);
        return typeof path === 'string' && path ? path : '';
      } catch {
        return '';
      }
    }

    function toFileUri(filePath) {
      const normalized = String(filePath).replace(/\\/g, '/');
      return `file://${encodeURI(normalized.startsWith('/') ? normalized : `/${normalized}`)}`;
    }

    function relativeMention(filePath, cwd) {
      const norm = (value) => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '');
      const target = norm(filePath);
      const root = norm(cwd);
      if (root && target.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
        return target.slice(root.length + 1);
      }
      return target;
    }

    function formatMention(relPath) {
      return /\s/.test(relPath) ? `@"${relPath}"` : `@${relPath}`;
    }

    async function searchProjectFiles(cwd, query) {
      if (!cwd) return [];
      try {
        const params = new URLSearchParams({ cwd, q: query || '', limit: '20' });
        const res = await fetch(`/agent-mesh/api/files?${params.toString()}`);
        if (!res.ok) return [];
        const data = await res.json().catch(() => ({}));
        return Array.isArray(data.files) ? data.files : [];
      } catch {
        return [];
      }
    }

    // Only capabilities the agent explicitly declares unsupported are refused; unknown ones are
    // sent and the agent's own error surfaces.
    function buildPromptContent(attachments, promptCaps) {
      const blocks = [];
      const mentions = [];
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
          mentions.push(formatMention(relativeMention(item.path, item.cwd)));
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

    function describeToolContent(content) {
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

    function ToolRow(props) {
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
    }

    function PlanBlock(props) {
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

    function NoticeRows(props) {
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

    function UsageMeter(props) {
      const fmt = (value) => {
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
      return h(
        'span',
        { className: 'am-meter', title: `该 Agent 未上报上下文用量（ACP usage_update）${totalText}` },
        h('span', null, parts.length ? `用量未上报 · ${parts.join(' · ')}` : '用量未上报'),
      );
    }

    function TranscriptView(props) {
      const bottomRef = React.useRef(null);
      React.useEffect(() => {
        bottomRef.current?.scrollIntoView?.({ block: 'end' });
      }, [props.messages.length, props.messages[props.messages.length - 1]?.text]);

      return h(
        'div',
        { className: props.className || 'am-mesh-body' },
        ...props.messages.map((m) => {
          if (m.role === 'thought') return h(ThoughtBlock, { key: m.id, text: m.text });
          if (m.role === 'tool') return h(ToolRow, { key: m.id, message: m });
          if (m.role === 'user') {
            return h(
              'div',
              { key: m.id, className: 'am-msg user' },
              m.text,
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
        h('div', { ref: bottomRef }),
      );
    }

    function ApprovalQueueRows(props) {
      const approvals = props.approvals || [];
      if (approvals.length === 0) return null;
      const decide = async (approvalId, payload) => {
        await fetch(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => {});
        await store.refreshState();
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

    /** The one agent switcher: same control in the native composer and in the takeover composer. */
    function AgentSwitch(props) {
      const s = useMeshStore();
      const [open, setOpen] = React.useState(false);
      const wrapRef = React.useRef(null);
      const external = s.adapters.filter((a) => a.found && a.enabled && a.id !== 'dsh');
      const current = props.current || 'dsh';
      const worktree = props.worktree === true;

      React.useEffect(() => {
        if (!open) return undefined;
        const onDoc = (event) => {
          if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
        };
        const onKey = (event) => {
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
        { id: 'dsh', title: 'DeepSeek Harness', hint: '本机主控' },
        ...external.map((a) => ({ id: a.id, title: displayAdapterName(a.id, a.title), hint: 'ACP v1' })),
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
                  h('span', null, opt.title),
                  h('span', { className: 'am-menu-hint' }, opt.hint),
                ),
              ),
              h('div', { className: 'am-menu-sep' }),
              h(
                'label',
                { className: 'am-menu-check' },
                h('input', {
                  type: 'checkbox',
                  checked: worktree,
                  onChange: (event) => props.onWorktreeChange?.(event.target.checked),
                }),
                '新会话使用独立工作树',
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
                        onClick: () => {
                          setOpen(false);
                          props.onEnd();
                        },
                      },
                      h('span', null, '结束外部会话'),
                      h('span', { className: 'am-menu-hint' }, '关闭进程并清理工作树'),
                    ),
                  )
                : null,
            )
          : null,
      );
    }

    function MeshComposer(props) {
      const { sessionId, adapterId, busy, cwd, promptCaps } = props;
      const [draft, setDraft] = React.useState('');
      const [attachments, setAttachments] = React.useState([]);
      const [menu, setMenu] = React.useState(null);
      const [error, setError] = React.useState('');
      const [dragging, setDragging] = React.useState(false);
      const textareaRef = React.useRef(null);
      const fileInputRef = React.useRef(null);
      const searchTimer = React.useRef(null);

      React.useEffect(() => {
        textareaRef.current?.focus?.();
      }, [sessionId, adapterId]);
      React.useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
      }, [draft]);
      React.useEffect(
        () => () => {
          if (searchTimer.current) clearTimeout(searchTimer.current);
        },
        [],
      );

      const addFiles = async (fileList) => {
        const next = [];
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

      const openFileMenu = (query, start) => {
        setMenu({ kind: 'file', query, start, items: [], index: 0, loading: true });
        if (searchTimer.current) clearTimeout(searchTimer.current);
        searchTimer.current = setTimeout(async () => {
          const files = await searchProjectFiles(cwd, query);
          setMenu((prev) =>
            prev && prev.kind === 'file' && prev.query === query
              ? { ...prev, items: files, index: 0, loading: false }
              : prev,
          );
        }, 160);
      };

      const handleChange = (event) => {
        const value = event.target.value;
        setDraft(value);
        const caret = event.target.selectionStart ?? value.length;
        const before = value.slice(0, caret);
        const mention = /(?:^|\s)@([^\s@]*)$/.exec(before);
        if (mention) {
          openFileMenu(mention[1], caret - mention[1].length - 1);
          return;
        }
        const command = /^\/([\w:.-]*)$/.exec(before);
        if (command && props.commands.length > 0) {
          const query = command[1].toLowerCase();
          setMenu({
            kind: 'command',
            query,
            index: 0,
            items: props.commands.filter((entry) => entry.name.toLowerCase().startsWith(query)),
          });
          return;
        }
        setMenu(null);
      };

      const applyMention = (file) => {
        if (!menu) return;
        const caret = textareaRef.current?.selectionStart ?? draft.length;
        const mention = formatMention(file.path);
        setDraft(`${draft.slice(0, menu.start)}${mention} ${draft.slice(caret)}`);
        setMenu(null);
        requestAnimationFrame(() => textareaRef.current?.focus?.());
      };

      const applyCommand = (command) => {
        setDraft(`/${command.name} `);
        setMenu(null);
        requestAnimationFrame(() => textareaRef.current?.focus?.());
      };

      const submit = () => {
        const text = draft.trim();
        if (!text && attachments.length === 0) return;
        const built = buildPromptContent(attachments, promptCaps);
        if (built.error) {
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
        setDraft('');
        setAttachments([]);
        setMenu(null);
        if (busy) {
          props.onQueue({ id: uid(), text: prompt, content: built.blocks, attachments: display });
          return;
        }
        props.onSend(prompt, built.blocks, display);
      };

      const onKeyDown = (event) => {
        if (menu && menu.items.length > 0) {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setMenu((prev) => ({ ...prev, index: (prev.index + 1) % prev.items.length }));
            return;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setMenu((prev) => ({
              ...prev,
              index: (prev.index - 1 + prev.items.length) % prev.items.length,
            }));
            return;
          }
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            const item = menu.items[menu.index];
            if (menu.kind === 'file') applyMention(item);
            else applyCommand(item);
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            setMenu(null);
            return;
          }
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          submit();
        }
      };

      const renderMenu = () =>
        h(
          'div',
          { className: 'am-pop' },
          menu.loading
            ? h('div', { className: 'am-pop-empty' }, '搜索项目文件…')
            : menu.items.length === 0
              ? h(
                  'div',
                  { className: 'am-pop-empty' },
                  menu.kind === 'file'
                    ? cwd
                      ? '没有匹配的项目文件'
                      : '当前会话没有工作目录'
                    : '没有可用命令',
                )
              : menu.items.map((item, index) =>
                  h(
                    'button',
                    {
                      key: menu.kind === 'file' ? item.path : item.name,
                      type: 'button',
                      className: 'am-pop-item',
                      'data-active': String(index === menu.index),
                      onMouseEnter: () => setMenu((prev) => ({ ...prev, index })),
                      onClick: () => (menu.kind === 'file' ? applyMention(item) : applyCommand(item)),
                    },
                    menu.kind === 'file'
                      ? h('span', null, item.path)
                      : h(
                          React.Fragment,
                          null,
                          h('span', null, `/${item.name}`),
                          h(
                            'span',
                            { className: 'am-menu-hint' },
                            item.description || item.input?.hint || '',
                          ),
                        ),
                  ),
                ),
        );

      return h(
        React.Fragment,
        null,
        h(
          'div',
          {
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
        h(
          'div',
          { className: 'am-composer-top' },
          h(AgentFace, { adapterId, size: 20 }),
          h('span', null, displayAdapterName(adapterId, props.adapterTitle)),
          cwd ? h('span', { className: 'am-dim', title: cwd }, `· ${shortPath(cwd)}`) : null,
        ),
        menu ? renderMenu() : null,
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
        h('textarea', {
          ref: textareaRef,
          className: 'am-textarea',
          rows: 1,
          value: draft,
          placeholder: busy
            ? 'Agent 正在处理：Enter 加入队列，Shift+Enter 换行'
            : `向 ${displayAdapterName(adapterId, props.adapterTitle)} 发送消息（@ 引用文件，/ 触发命令）`,
          onChange: handleChange,
          onKeyDown,
          onPaste: (event) => {
            const files = Array.from(event.clipboardData?.files || []);
            if (files.length > 0) {
              event.preventDefault();
              void addFiles(files);
            }
          },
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
                className: 'am-btn tiny',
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
        props.meter ? h('div', { className: 'am-status-row' }, props.meter) : null,
      );
    }

    function MeshConversation(props) {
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

      const currentModelId =
        s.selectedModelByPair.get(pair) || adapter?.defaultModelId || caps.models?.currentId || '';
      const currentEffortId =
        s.selectedEffortByPair.get(pair) ||
        adapter?.defaultReasoningEffort ||
        caps.efforts?.currentId ||
        '';
      const currentModeId =
        s.selectedModeByPair.get(pair) || adapter?.defaultModeId || caps.modes?.currentId || '';

      const handleModelChange = async (nextModel) => {
        s.selectedModelByPair.set(pair, nextModel);
        s.notify();
        if (boundSessionId) {
          await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/model`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ modelId: nextModel }),
          }).catch(() => {});
          await s.refreshState();
        }
      };

      const handleEffortChange = async (nextEffort) => {
        s.selectedEffortByPair.set(pair, nextEffort);
        s.notify();
        if (boundSessionId && caps.efforts?.configId) {
          await fetch(
            `/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/config-option`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ configId: caps.efforts.configId, value: nextEffort }),
            },
          ).catch(() => {});
          await s.refreshState();
        }
      };

      const handleModeChange = async (nextMode) => {
        s.selectedModeByPair.set(pair, nextMode);
        s.notify();
        if (boundSessionId) {
          await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/mode`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ modeId: nextMode }),
          }).catch(() => {});
          await s.refreshState();
        }
      };

      const cancelTurn = async () => {
        if (!boundSessionId) return;
        await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/cancel`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        }).catch(() => {});
      };

      const loadDiff = async () => {
        if (!boundSessionId) return;
        const res = await fetch(
          `/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/diff`,
        );
        const data = await res.json().catch(() => ({}));
        s.diffByPair.set(
          pair,
          res.ok
            ? `branch: ${data.branch || '(detached)'}\n${data.diffText || '(暂无代码变更)'}`
            : `Diff 失败: ${data.error || res.status}`,
        );
        setDiffOpen(true);
        s.notify();
      };

      const mergeWorktree = async (dryRun) => {
        if (!boundSessionId) return;
        const res = await fetch(
          `/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/merge`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ dryRun }),
          },
        );
        const data = await res.json().catch(() => ({}));
        s.appendMessage(pair, {
          role: 'tool',
          text: res.ok
            ? `${dryRun ? 'Dry-Run 预检' : '已合并'}: ${data.merged ? '成功' : data.message || JSON.stringify(data)}`
            : `合并失败: ${data.error || res.status}`,
        });
      };

      const closeConversation = async () => {
        if (boundSessionId) {
          await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(boundSessionId)}/close`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              removeWorktree: Boolean(liveView?.worktree),
              deleteBranch: Boolean(liveView?.worktree),
              force: true,
            }),
          }).catch(() => {});
        }
        await s.setTarget(sessionId, 'dsh');
      };

      const relatedApprovals = s.pendingApprovals.filter(
        (a) => a.sessionId === boundSessionId || a.adapterId === active,
      );

      const pickAgent = (adapterId) => {
        if (adapterId === active) return;
        if (s.messageCount(sessionId) === 0) {
          void s.setTarget(sessionId, adapterId);
          return;
        }
        void startConversation({ adapterId, baseSessionId: sessionId, workspaceMode: wsMode });
      };

      const openSplit = () => {
        if (!sessionId || sessionId === '__hero__') return;
        store.splitSessionId = sessionId;
        const right = appCtx?.get?.('sidebarRight');
        const params = { dshSessionId: sessionId };
        try {
          if (typeof right?.openTab === 'function') {
            right.openTab(RIGHT_TAB_ID, { params });
            setSplitError('');
            return;
          }
          if (typeof right?.openTabIn === 'function') {
            right.openTabIn(sessionId, RIGHT_TAB_ID, { params });
            setSplitError('');
            return;
          }
          setSplitError('当前界面没有可用的右侧面板（sidebarRight 服务不可用）。');
        } catch (error) {
          setSplitError(
            `打开右侧面板失败：${error instanceof Error ? error.message : String(error)}`,
          );
        }
      };

      const composerControls = h(
        React.Fragment,
        null,
        h(AgentSwitch, {
          current: active,
          worktree: wsMode === 'worktree',
          onWorktreeChange: (checked) =>
            s.setWorkspaceMode(sessionId, checked ? 'worktree' : 'inherit'),
          onPick: pickAgent,
          onEnd: () => void closeConversation(),
        }),
        caps.models && caps.models.options.length > 0
          ? h(
              'select',
              {
                className: 'am-ghost-select',
                value: currentModelId,
                title: '模型选择',
                onChange: (e) => void handleModelChange(e.target.value),
              },
              ...caps.models.options.map((m) => h('option', { key: m.id, value: m.id }, m.label)),
            )
          : isProbing
            ? h('span', { className: 'am-notice' }, '读取模型中…')
            : null,
        caps.efforts && caps.efforts.options.length > 0
          ? h(
              'select',
              {
                className: 'am-ghost-select',
                value: currentEffortId,
                title: caps.efforts.label,
                onChange: (e) => void handleEffortChange(e.target.value),
              },
              ...caps.efforts.options.map((o) =>
                h(
                  'option',
                  { key: o.id, value: o.id },
                  `思考: ${localizeOption(EFFORT_LABELS, o.id, o.label)}`,
                ),
              ),
            )
          : null,
        caps.modes && caps.modes.options.length > 0
          ? h(
              'select',
              {
                className: 'am-ghost-select',
                value: currentModeId,
                title: '运行模式',
                onChange: (e) => void handleModeChange(e.target.value),
              },
              ...caps.modes.options.map((m) =>
                h(
                  'option',
                  { key: m.id, value: m.id },
                  `模式: ${localizeOption(MODE_LABELS, m.id, m.label)}`,
                ),
              ),
            )
          : null,
        !boundSessionId
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                onClick: () =>
                  s.setWorkspaceMode(sessionId, wsMode === 'worktree' ? 'inherit' : 'worktree'),
              },
              wsMode === 'worktree' ? '独立工作树' : '当前目录',
            )
          : null,
      );

      return h(
        'div',
        { className: `am-mesh am-root${props.inPane ? ' am-mesh-pane' : ''}` },
        h(
          'div',
          { className: 'am-mesh-head' },
          h(
            'span',
            { className: 'am-mesh-id' },
            h(AgentFace, { adapterId: active, size: 18 }),
            h('span', null, displayAdapterName(active, adapter?.title)),
            h(
              'span',
              { className: 'am-dim', title: cwd },
              liveView?.worktree
                ? `· ${liveView.worktree.branch}`
                : cwd
                  ? `· ${shortPath(cwd)}`
                  : '',
            ),
          ),
          h(
            'div',
            { className: 'am-ctrl-group' },
            liveView?.worktree
              ? h(
                  'button',
                  { type: 'button', className: 'am-btn tiny', onClick: () => void loadDiff() },
                  diffOpen ? '刷新 Diff' : 'Diff',
                )
              : null,
            liveView?.worktree
              ? h(
                  'button',
                  { type: 'button', className: 'am-btn tiny', onClick: () => void mergeWorktree(true) },
                  '预检',
                )
              : null,
            liveView?.worktree
              ? h(
                  'button',
                  { type: 'button', className: 'am-btn tiny primary', onClick: () => void mergeWorktree(false) },
                  '合并',
                )
              : null,
            props.inPane
              ? null
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    title: '在右侧面板并排打开这个会话',
                    onClick: openSplit,
                  },
                  '右侧并排',
                ),
          ),
        ),
        plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
        splitError ? h('div', { className: 'am-error-inline' }, splitError) : null,
        h(NoticeRows, { notices, onDismiss: (id) => s.dismissNotice(pair, id) }),
        messages.length > 0
          ? h(TranscriptView, { messages, adapterId: active })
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
          busy,
          cwd,
          promptCaps,
          commands,
          queue,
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

    function RightPaneTabTitle(props) {
      const s = useMeshStore();
      const sessionId = store.splitSessionId || props.sessionId || Object.keys(s.bindings)[0];
      const adapterId = sessionId ? s.targetFor(sessionId) : 'dsh';
      return h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h(AgentFace, { adapterId, size: 16 }),
        h('span', null, s.bindings[sessionId]?.title || displayAdapterName(adapterId)),
      );
    }

    function RightPaneConversation(props) {
      const s = useMeshStore();
      const sessionId = store.splitSessionId || props.sessionId;
      if (!sessionId) {
        return h('div', { className: 'am-empty am-root' }, '在对话里点「右侧并排」打开一个会话。');
      }
      if (!s.isExternal(sessionId)) {
        return h(
          'div',
          { className: 'am-empty am-root' },
          '这个会话由 DeepSeek Harness 主持，没有外部 Agent 可并排显示。',
        );
      }
      return h(MeshConversation, { sessionId, inPane: true });
    }

    /** Native composer tool row: the only agent switcher while DSH owns the conversation. */
    function ComposerAgentSwitch(props) {
      const s = useMeshStore();
      const sessionId = props.sessionId;
      const blank = props.useSession ? props.useSession((snapshot) => snapshot.blank) : true;
      if (!sessionId) return null;

      const pickAgent = (adapterId) => {
        if (adapterId === 'dsh') {
          void s.setTarget(sessionId, 'dsh');
          return;
        }
        if (blank && s.messageCount(sessionId) === 0) {
          void s.setTarget(sessionId, adapterId);
          return;
        }
        void startConversation({
          adapterId,
          baseSessionId: sessionId,
          workspaceMode: s.getWorkspaceMode(sessionId),
        });
      };

      return h(AgentSwitch, {
        current: s.targetFor(sessionId),
        worktree: s.getWorkspaceMode(sessionId) === 'worktree',
        onWorktreeChange: (checked) => s.setWorkspaceMode(sessionId, checked ? 'worktree' : 'inherit'),
        onPick: pickAgent,
        openDirection: 'up',
      });
    }

    function WorkspaceRowLeading(props) {
      const s = useMeshStore();
      const adapterId = props.sessionId ? s.targetFor(props.sessionId) : 'dsh';
      if (!props.sessionId || adapterId === 'dsh') return null;
      return h(
        'span',
        { className: 'am-row-logo', title: `${displayAdapterName(adapterId)} (ACP v1)` },
        h(AgentLogo, { adapterId, size: 14 }),
      );
    }

    function AgentProfileCard(props) {
      const s = useMeshStore();
      const adapter = props.adapter;
      const [draft, setDraft] = React.useState({});
      const [saveMsg, setSaveMsg] = React.useState('');
      const caps = extractCaps(adapter, null);
      const isProbing = s.probingIds.has(adapter.id);
      const current = { ...(s.settings?.adapters?.[adapter.id] || {}), ...draft };

      const patch = (key, value) => setDraft((prev) => ({ ...prev, [key]: value }));

      const save = async () => {
        setSaveMsg('保存中…');
        try {
          const res = await fetch('/agent-mesh/api/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              adapters: {
                ...(s.settings?.adapters || {}),
                [adapter.id]: {
                  ...(s.settings?.adapters?.[adapter.id] || {}),
                  ...draft,
                },
              },
            }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          setDraft({});
          setSaveMsg('已保存');
          await s.refreshState();
          setTimeout(() => setSaveMsg(''), 2000);
        } catch (error) {
          setSaveMsg(`失败: ${error instanceof Error ? error.message : String(error)}`);
        }
      };

      const statusPill = !adapter.found
        ? { tone: 'warn', text: '未检测到 CLI' }
        : adapter.enabled === false
          ? { tone: 'warn', text: '已停用' }
          : { tone: 'ok', text: '本机就绪' };

      const parts = ['ACP v1'];
      if (caps.models) parts.push(`${caps.models.options.length} 模型`);
      if (caps.modes) parts.push(`${caps.modes.options.length} 模式`);
      if (caps.efforts) parts.push('支持思考强度');

      return h(
        'div',
        { className: 'am-profile' },
        h(
          'div',
          { className: 'am-profile-head' },
          h(
            'div',
            { className: 'am-profile-id' },
            h(AgentLogo, { adapterId: adapter.id, size: 34 }),
            h(
              'div',
              null,
              h('h3', { className: 'am-profile-name' }, displayAdapterName(adapter.id, adapter.title)),
              h(
                'div',
                { className: 'am-profile-meta' },
                h('span', { className: `am-pill ${statusPill.tone}` }, statusPill.text),
                h('span', null, parts.join(' · ')),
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
                disabled: !adapter.found || adapter.enabled === false || isProbing,
                onClick: () => void s.probeAdapter(adapter.id),
              },
              isProbing ? '探测中…' : '重新探测',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-switch-toggle',
                'data-on': String(adapter.enabled !== false),
                title: adapter.enabled !== false ? '已启用' : '已停用',
                onClick: () => patch('enabled', adapter.enabled === false),
              },
              h('span', { className: 'am-switch-knob' }),
            ),
          ),
        ),
        h('div', { className: 'am-mono' }, `${adapter.command} ${(adapter.args || []).join(' ')}`.trim()),
        h(
          'div',
          null,
          h('p', { className: 'am-group-title' }, '新会话默认值'),
          h(
            'div',
            { className: 'am-defaults' },
            h(
              'label',
              { className: 'am-field' },
              '模型',
              caps.models
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: current.defaultModelId || '',
                      onChange: (e) => patch('defaultModelId', e.target.value),
                    },
                    h('option', { value: '' }, '跟随 CLI 默认'),
                    ...caps.models.options.map((m) => h('option', { key: m.id, value: m.id }, m.label)),
                  )
                : h('input', {
                    className: 'am-input',
                    value: current.defaultModelId || '',
                    placeholder: '探测后可选',
                    onChange: (e) => patch('defaultModelId', e.target.value),
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              '思考强度',
              caps.efforts
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: current.defaultReasoningEffort || '',
                      onChange: (e) => patch('defaultReasoningEffort', e.target.value),
                    },
                    h('option', { value: '' }, '跟随 CLI 默认'),
                    ...caps.efforts.options.map((o) =>
                      h(
                        'option',
                        { key: o.id, value: o.id },
                        localizeOption(EFFORT_LABELS, o.id, o.label),
                      ),
                    ),
                  )
                : h('input', {
                    className: 'am-input',
                    value: current.defaultReasoningEffort || '',
                    placeholder: '探测后可选',
                    onChange: (e) => patch('defaultReasoningEffort', e.target.value),
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              '运行模式',
              caps.modes
                ? h(
                    'select',
                    {
                      className: 'am-select',
                      value: current.defaultModeId || '',
                      onChange: (e) => patch('defaultModeId', e.target.value),
                    },
                    h('option', { value: '' }, '跟随 CLI 默认'),
                    ...caps.modes.options.map((m) =>
                      h(
                        'option',
                        { key: m.id, value: m.id },
                        localizeOption(MODE_LABELS, m.id, m.label),
                      ),
                    ),
                  )
                : h('input', {
                    className: 'am-input',
                    value: current.defaultModeId || '',
                    placeholder: '探测后可选',
                    onChange: (e) => patch('defaultModeId', e.target.value),
                  }),
            ),
            h(
              'label',
              { className: 'am-field' },
              '权限策略',
              h(
                'select',
                {
                  className: 'am-select',
                  value: current.permissionPolicy || '',
                  onChange: (e) => patch('permissionPolicy', e.target.value),
                },
                h('option', { value: '' }, '跟随全局默认'),
                h('option', { value: 'ask_user' }, '人工审批'),
                h('option', { value: 'auto_allow' }, '自动允许'),
                h('option', { value: 'read_only' }, '仅允许只读'),
                h('option', { value: 'deny_all' }, '全部拒绝'),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              '工作区模式',
              h(
                'select',
                {
                  className: 'am-select',
                  value: current.workspaceMode || '',
                  onChange: (e) => patch('workspaceMode', e.target.value),
                },
                h('option', { value: '' }, '跟随全局默认'),
                h('option', { value: 'worktree' }, '独立工作树'),
                h('option', { value: 'inherit' }, '当前目录'),
              ),
            ),
            h(
              'label',
              { className: 'am-field' },
              '可执行文件覆盖',
              h('input', {
                className: 'am-input',
                value: current.command || '',
                placeholder: '留空自动发现',
                onChange: (e) => patch('command', e.target.value),
              }),
            ),
          ),
        ),
        h(
          'div',
          { className: 'am-footer-bar' },
          props.startControl || null,
          saveMsg ? h('span', { className: 'am-notice' }, saveMsg) : null,
          adapter.found && adapter.enabled !== false && props.onStart
            ? h(
                'button',
                { type: 'button', className: 'am-btn', onClick: () => props.onStart(adapter.id) },
                '新建会话',
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn primary',
              disabled: Object.keys(draft).length === 0,
              onClick: () => void save(),
            },
            '保存档案',
          ),
        ),
      );
    }

    function AgentRoster(props) {
      const s = useMeshStore();
      const adapters = s.adapters;
      const [selectedId, setSelectedId] = React.useState(null);
      const [workspaceId, setWorkspaceId] = React.useState('');
      const selected = adapters.find((a) => a.id === selectedId) || adapters[0];
      const workspaces = appCtx?.get?.('workspaces')?.list?.getSnapshot?.()?.items || [];
      const listSnap = appCtx?.get?.('sessions')?.list?.getSnapshot?.();
      const currentSessionId = listSnap?.current;
      const currentWorkspaceId = workspaces.find(
        (w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(currentSessionId),
      )?.workspaceId;
      let recentSessionId;
      let recentAt = -1;
      for (const [id, row] of Object.entries(listSnap?.byId || {})) {
        const at = row?.updatedAt ?? 0;
        if (at > recentAt) {
          recentAt = at;
          recentSessionId = id;
        }
      }
      const recentWorkspaceId = workspaces.find(
        (w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(recentSessionId),
      )?.workspaceId;
      const effectiveWorkspaceId =
        workspaceId || currentWorkspaceId || recentWorkspaceId || workspaces[0]?.workspaceId || '';

      if (adapters.length === 0) {
        return h('div', { className: 'am-notice' }, '尚未发现任何本机 ACP CLI。');
      }

      const startControl = props.onStart
        ? h(
            'select',
            {
              className: 'am-select',
              style: { maxWidth: '220px' },
              title: '新会话所在工作区',
              value: effectiveWorkspaceId,
              onChange: (e) => setWorkspaceId(e.target.value),
            },
            ...workspaces.map((w) =>
              h('option', { key: w.workspaceId, value: w.workspaceId }, w.title || w.path),
            ),
          )
        : null;

      return h(
        'div',
        { className: 'am-roster' },
        h(
          'div',
          { className: 'am-roster-list' },
          ...adapters.map((a) =>
            h(
              'button',
              {
                key: a.id,
                type: 'button',
                className: 'am-roster-item',
                'data-selected': String(selected?.id === a.id),
                onClick: () => setSelectedId(a.id),
              },
              h(AgentLogo, { adapterId: a.id, size: 20 }),
              h(
                'div',
                { className: 'am-row-text' },
                h('div', { className: 'am-row-title' }, displayAdapterName(a.id, a.title)),
                h(
                  'div',
                  { className: 'am-row-hint' },
                  a.found ? (a.enabled === false ? '已停用' : a.command) : '未检测到',
                ),
              ),
              h('span', { className: `am-dot ${a.found && a.enabled !== false ? 'ok' : ''}` }),
            ),
          ),
        ),
        selected
          ? h(AgentProfileCard, {
              adapter: selected,
              startControl,
              onStart: (adapterId) => props.onStart(adapterId, effectiveWorkspaceId),
            })
          : null,
      );
    }

    function ActiveSessionsSection() {
      const s = useMeshStore();
      const [diffText, setDiffText] = React.useState('');
      const activeSessions = s.sessions.filter((v) => v.session?.status !== 'closed');

      const closeSession = async (view) => {
        await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(view.session.id)}/close`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            removeWorktree: Boolean(view.worktree),
            deleteBranch: Boolean(view.worktree),
            force: true,
          }),
        }).catch(() => {});
        await s.refreshState();
      };

      const loadDiff = async (sid) => {
        const res = await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(sid)}/diff`);
        const data = await res.json().catch(() => ({}));
        setDiffText(
          res.ok
            ? `branch: ${data.branch || '(detached)'}\n${data.diffText || '(暂无差异)'}`
            : `加载失败: ${data.error || res.status}`,
        );
      };

      const mergeSession = async (sid, dryRun) => {
        const res = await fetch(`/agent-mesh/api/sessions/${encodeURIComponent(sid)}/merge`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ dryRun }),
        });
        const data = await res.json().catch(() => ({}));
        setDiffText(JSON.stringify(data, null, 2));
        await s.refreshState();
      };

      if (activeSessions.length === 0) {
        return h('div', { className: 'am-notice' }, '当前没有运行中的外部 Agent 会话。');
      }

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
        h(
          'div',
          { className: 'am-list' },
          ...activeSessions.map((v) =>
            h(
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
                    `${displayAdapterName(v.session.adapterId)} · ${v.session.status}`,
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
                v.worktree
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn tiny', onClick: () => void loadDiff(v.session.id) },
                      'Diff',
                    )
                  : null,
                v.worktree
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn tiny', onClick: () => void mergeSession(v.session.id, true) },
                      '预检',
                    )
                  : null,
                v.worktree
                  ? h(
                      'button',
                      { type: 'button', className: 'am-btn tiny primary', onClick: () => void mergeSession(v.session.id, false) },
                      '合并',
                    )
                  : null,
                h(
                  'button',
                  { type: 'button', className: 'am-btn tiny danger', onClick: () => void closeSession(v) },
                  '关闭',
                ),
              ),
            ),
          ),
        ),
        diffText ? h('pre', { className: 'am-diff-box' }, diffText) : null,
      );
    }

    function SkillSyncSection() {
      const s = useMeshStore();
      const [statusMsg, setStatusMsg] = React.useState('');

      React.useEffect(() => {
        if (!s.skillsReport) void s.refreshSkills('global');
      }, []);

      const runSync = async (dryRun) => {
        setStatusMsg(dryRun ? '预演中…' : '同步中…');
        try {
          const res = await fetch('/agent-mesh/api/skills/sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ scope: 'global', dryRun }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
          s.skillsReport = data.inspectionAfter;
          const count = (data.actions || []).filter(
            (a) => a.action === 'linked' || a.action === 'would_link',
          ).length;
          setStatusMsg(dryRun ? `预演完成：待同步 ${count} 项` : `同步完成：新建 ${count} 项链接`);
          s.notify();
        } catch (err) {
          setStatusMsg(`失败: ${err instanceof Error ? err.message : String(err)}`);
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
                    { className: 'am-notice' },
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
      const [draft, setDraft] = React.useState(null);
      const [saveMsg, setSaveMsg] = React.useState('');

      React.useEffect(() => {
        if (s.settings && !draft) setDraft(structuredClone(s.settings));
      }, [s.settings]);

      const settings = draft || s.settings;
      if (!settings) return null;

      const save = async () => {
        setSaveMsg('保存中…');
        try {
          const res = await fetch('/agent-mesh/api/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(settings),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          setDraft(structuredClone(data.settings));
          setSaveMsg('已保存');
          await s.refreshState();
          setTimeout(() => setSaveMsg(''), 2000);
        } catch (error) {
          setSaveMsg(`失败: ${error instanceof Error ? err.message : String(error)}`);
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
              h('div', { className: 'am-row-hint' }, '外部 Agent 请求改文件或执行命令时的处理方式'),
            ),
            h(
              'select',
              {
                className: 'am-select',
                value: settings.defaultPermissionPolicy,
                onChange: (e) => setDraft({ ...settings, defaultPermissionPolicy: e.target.value }),
              },
              h('option', { value: 'ask_user' }, '人工审批'),
              h('option', { value: 'auto_allow' }, '自动允许'),
              h('option', { value: 'read_only' }, '仅允许只读'),
              h('option', { value: 'deny_all' }, '全部拒绝'),
            ),
          ),
          h(
            'div',
            { className: 'am-row' },
            h(
              'div',
              { className: 'am-row-text' },
              h('div', { className: 'am-row-title' }, '默认工作区模式'),
              h('div', { className: 'am-row-hint' }, '并行任务推荐独立 Git Worktree'),
            ),
            h(
              'select',
              {
                className: 'am-select',
                value: settings.defaultWorkspaceMode,
                onChange: (e) => setDraft({ ...settings, defaultWorkspaceMode: e.target.value }),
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
              h('div', { className: 'am-row-hint' }, '留空则跟随当前会话所在项目'),
            ),
            h('input', {
              className: 'am-input',
              style: { width: '240px' },
              placeholder: '自动跟随当前项目',
              value: settings.defaultCwd,
              onChange: (e) => setDraft({ ...settings, defaultCwd: e.target.value }),
            }),
          ),
          h(
            'div',
            { className: 'am-row' },
            h(
              'div',
              { className: 'am-row-text' },
              h('div', { className: 'am-row-title' }, '默认挂载协作看板'),
              h('div', { className: 'am-row-hint' }, '多 Agent 并行时共享状态与接口契约'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-switch-toggle',
                'data-on': String(Boolean(settings.defaultEnableCollabBoard)),
                onClick: () =>
                  setDraft({
                    ...settings,
                    defaultEnableCollabBoard: !settings.defaultEnableCollabBoard,
                  }),
              },
              h('span', { className: 'am-switch-knob' }),
            ),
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
          h('p', { className: 'am-sub' }, '通过标准 ACP v1 连接本机官方 CLI。'),
        ),
        h(
          'div',
          { className: 'am-tabs' },
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'config'), onClick: () => setTab('config') },
            '成员档案',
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

      const startFromBoard = (adapterId, workspaceId) => {
        const current = appCtx?.get?.('sessions')?.list?.getSnapshot?.()?.current;
        void startConversation({
          adapterId,
          baseSessionId: current,
          workspaceId,
          workspaceMode: s.settings?.defaultWorkspaceMode || 'inherit',
        });
      };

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
            h('p', { className: 'am-sub' }, '每家 Agent 的连接档案、默认模型与运行中的会话。'),
          ),
        ),
        s.pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: s.pendingApprovals }) : null,
        h(
          'div',
          { className: 'am-tabs' },
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'agents'), onClick: () => setTab('agents') },
            '成员档案',
          ),
          h(
            'button',
            { type: 'button', className: 'am-tab', 'data-active': String(tab === 'sessions'), onClick: () => setTab('sessions') },
            `活跃会话 (${activeSessions.length})`,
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
        tab === 'agents' ? h(AgentRoster, { onStart: startFromBoard }) : null,
        tab === 'sessions' ? h(ActiveSessionsSection) : null,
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
      } catch {}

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
      } catch {}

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
      } catch {}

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
      } catch {}

      // 5. Right sidebar tab: side-by-side conversation, opened only from the takeover header
      try {
        ctx.inject?.(['sidebarRightTabs'], (scope) => {
          const tabs = scope.get?.('sidebarRightTabs');
          if (!tabs?.register) return;
          scope.effect?.(
            () =>
              tabs.register({
                id: RIGHT_TAB_ID,
                kind: RIGHT_TAB_ID,
                patterns: ['agent-mesh://**'],
                priority: 'plugin',
                canOpen: () => true,
                title: () => 'Agent 对话',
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
      } catch {}

      // 6. Optional Better Sidebar tab
      try {
        ctx.inject?.(['betterSidebar'], (scope) => {
          const sidebar = scope.get?.('betterSidebar');
          if (!sidebar?.registerTab) return;
          scope.effect?.(
            () =>
              sidebar.registerTab({
                id: 'agent-mesh',
                title: () => t('panel'),
                order: 35,
                single: true,
                component: () => h(AgentMeshBoardPage, { ctx }),
              }),
            'agent-mesh: betterSidebar tab',
          );
        });
      } catch {}
    };

    return module.exports;
  },
});
