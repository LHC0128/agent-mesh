/** Rule proofs: hygiene-api. */
import { state, ctxFor, PACKAGE, expectViolation, expectClean } from './harness.mjs';

// 4. silent failure hygiene
expectViolation(
  'hygiene/no-empty-catch',
  ctxFor({ src: [{ rel: PACKAGE + 'c.ts', text: 'try { run(); } catch {}\n' }] }),
);
expectViolation(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p.ts', text: 'p.catch(() => {});\n' }] }),
);
expectViolation(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p3.ts', text: "emitter.on('error', () => {});\n" }] }),
  'an empty event handler swallows failures just like an empty catch',
);
expectClean(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p2.ts', text: 'p.catch((error) => report(error));\n' }] }),
);
expectClean(
  'hygiene/no-silent-rejection',
  ctxFor({ src: [{ rel: PACKAGE + 'p4.ts', text: "emitter.on('error', (error) => console.warn(error));\n" }] }),
);
expectViolation(
  'hygiene/no-process-exit',
  ctxFor({ src: [{ rel: PACKAGE + 'exit.ts', text: 'process.exit(0);\n' }] }),
);
expectViolation(
  'hygiene/no-process-exit',
  ctxFor({ src: [{ rel: 'packages/demo/src/lib.ts', text: 'process.exit(1);\n' }] }),
);

// 5. API fail-closed defaults
expectViolation(
  'api/destructive-boolean-coercion',
  ctxFor({ src: [{ rel: PACKAGE + 'b.ts', text: 'const dryRun = Boolean(obj.dry_run);\n' }] }),
);
expectViolation(
  'api/permission-policy-fail-open',
  ctxFor({ src: [{ rel: PACKAGE + 'pol.ts', text: "const p = opts.permissionPolicy ?? 'auto_allow';\n" }] }),
);
expectViolation(
  'api/permission-policy-fail-open',
  ctxFor({
    src: [{ rel: PACKAGE + 'pol2.ts', text: "const p = body.permission === 'read_only' ? 'read_only' : 'auto_allow';\n" }],
  }),
);
expectClean(
  'api/permission-policy-fail-open',
  ctxFor({
    src: [{ rel: PACKAGE + 'pol3.ts', text: "const p = options.permissionPolicy ?? 'deny_all';\n" }],
  }),
);

expectViolation(
  'api/guarded-api-entry',
  ctxFor({
    src: [{ rel: PACKAGE + 'web.ts', text: "ctx.webServer.register({ kind: 'prefix', path: '/agent-mesh/api', handler: handleApi });\n" }],
  }),
  'the API prefix registered with a raw handler skips the Host/Origin/Content-Type guard',
);
expectViolation(
  'api/guarded-api-entry',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'web2.ts',
        text: "webServer.register({ kind: 'exact', path: '/agent-mesh/api/hook', handler: async (req, res) => run(req, res) });\n",
      },
    ],
  }),
  'a side-door exact route under /agent-mesh/api bypasses the single guarded entry',
);
expectViolation(
  'api/guarded-api-entry',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'web3.ts',
        text: "const API = '/agent-mesh/api';\nregister({ kind: 'prefix', path: API, handler: raw });\n",
      },
    ],
  }),
  'a const-held path must not hide the registration',
);
expectClean(
  'api/guarded-api-entry',
  ctxFor({
    src: [
      {
        rel: PACKAGE + 'web4.ts',
        text:
          "ctx.webServer.register({ kind: 'prefix', path: '/agent-mesh/api', handler: createApiHandler({ routes, trustedHosts }) });\n" +
          "ctx.webServer.register({ kind: 'exact', path: '/agent-mesh/app.js', handler: (req, res) => serve(req, res) });\n" +
          "const routes = [{ method: 'GET', path: '/agent-mesh/api/state', handler: ({ res }) => send(res) }];\n",
      },
    ],
  }),
  'the guarded entry, static assets and route-table entries',
);
