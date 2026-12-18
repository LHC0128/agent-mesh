/** Rule proofs: clean-ui. */
import { ctxFor, PACKAGE, expectViolation, expectClean } from './harness.mjs';

// 5b. clean counterparts for every remaining rule (a rule that fires on safe code is a false positive)
expectClean(
  'process/no-shell-true',
  ctxFor({ src: [{ rel: PACKAGE + 'sh2.ts', text: 'spawn(cmd, { shell: false });\n' }] }),
);
expectClean(
  'redline/env-identity-override',
  ctxFor({ src: [{ rel: PACKAGE + 'env2.ts', text: "const env = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };\n" }] }),
);
expectClean(
  'redline/skill-link-confinement',
  ctxFor({ src: [{ rel: PACKAGE + 'link2.ts', text: 'await fs.unlink(target);\n' }] }),
);
expectClean(
  'hygiene/no-empty-catch',
  ctxFor({ src: [{ rel: PACKAGE + 'c2.ts', text: 'try { run(); } catch (error) { console.warn(error); }\n' }] }),
);
expectClean(
  'api/destructive-boolean-coercion',
  ctxFor({ src: [{ rel: PACKAGE + 'b2.ts', text: "const dryRun = optBool(obj, 'dry_run', true);\n" }] }),
);
expectClean(
  'hygiene/no-process-exit',
  ctxFor({ src: [{ rel: PACKAGE + 'exit2.ts', text: 'process.exitCode = 0;\n' }] }),
);

// 5b2. ui: any / ts-ignore are rejected, narrowed types pass
expectViolation(
  'ui/no-any-escape-hatch',
  ctxFor({ ui: [{ rel: 'packages/demo/ui/client.ts', text: 'const x: any = 1;\n' }] }),
);
expectViolation(
  'ui/no-any-escape-hatch',
  ctxFor({ ui: [{ rel: 'packages/demo/ui/client.ts', text: '// @ts-ignore\nconst x = 1;\n' }] }),
);
expectClean(
  'ui/no-any-escape-hatch',
  ctxFor({
    ui: [{ rel: 'packages/demo/ui/client.ts', text: 'const x: unknown = 1;\nconst y: string = String(x);\n' }],
  }),
);

// 5b2b. ui host slot display: DSH inline styles defeat un-!important display rules
expectViolation(
  'ui/host-slot-display-important',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/theme.ts',
        text: 'const CSS = `[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank)) [data-slot="conversation.session"]{display:none}`;\n',
      },
    ],
  }),
  'real past bug: display:none without !important on conversation.session is overridden by DSH inline display:contents',
);
expectViolation(
  'ui/host-slot-display-important',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/theme.ts',
        text: 'const CSS = `[data-conversation-content]:has(.am-mesh-blank) [data-chain-overlay-fallback="conversation.composer"]{display:contents}`;\n',
      },
    ],
  }),
  'chain overlay fallback also carries inline display and requires !important',
);
expectClean(
  'ui/host-slot-display-important',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/theme.ts',
        text:
          'const CSS = `\n' +
          '/* [data-slot="conversation.session"]{display:none} */\n' +
          '[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank)) [data-slot="conversation.session"]{display:none !important}\n' +
          '[data-conversation-content]:has(.am-mesh-blank) [data-chain-overlay-fallback="conversation.composer"]{display:contents !important}\n' +
          '[data-slot="conversation.session"] > .child{display:none}\n' +
          '.am-box:has([data-slot="x"]){display:none}\n' +
          '`;\n',
      },
    ],
  }),
  '!important host slot rules, child selectors, :has() references, and comments must pass',
);

// 5b2c. ui copy: user-facing CJK literals must live in the zh/en dictionaries
expectViolation(
  'ui/no-cjk-literal',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/components/panel.ts', text: "export const label = h('span', null, '发送');\n" }] }),
  'a hard-coded Chinese string literal must be rejected',
);
expectViolation(
  'ui/no-cjk-literal',
  ctxFor({
    uiSrc: [{ rel: 'packages/demo/ui/src/components/panel.ts', text: 'export const title = (n: number) => `共 ${n} 个成员`;\n' }],
  }),
  'a Chinese half-sentence inside a template literal must be rejected',
);
expectViolation(
  'ui/no-cjk-literal',
  ctxFor({ uiSrc: [{ rel: 'packages/demo/ui/src/i18n/index.ts', text: "export const fallback = '新建会话';\n" }] }),
  'only the zh/en dictionary directories are exempt, not the whole i18n folder',
);
expectClean(
  'ui/no-cjk-literal',
  ctxFor({
    uiSrc: [
      {
        rel: 'packages/demo/ui/src/components/panel.ts',
        text:
          '// 注释里的中文不是界面文案\n' +
          "/** 文档注释同理 */\nexport const label = tr('common.send');\n" +
          "export const weekly = /周|weekly/i;\nexport const glyph = '＋';\n",
      },
      { rel: 'packages/demo/ui/src/i18n/zh/common.ts', text: "export const common = { send: '发送' } as const;\n" },
    ],
  }),
  'comments, regex literals, fullwidth symbols and the zh dictionary must pass',
);
