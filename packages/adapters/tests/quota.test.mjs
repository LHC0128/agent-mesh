import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  fetchAdapterQuota,
  parseAntigravityUsageJson,
  parseClaudeAcpQuotaResult,
  parseClaudeAuthStatusJson,
  parseCodexRateLimitsResult,
  parseMinimaxCodingPlanRemainsJson,
  parseOpencodeUsageLimitsJson,
  parseQoderStatusJson,
} from '../dist/index.js';

async function createFakeCliShim(dir, name, jsBody) {
  const scriptPath = path.join(dir, `${name}.mjs`);
  await fs.writeFile(scriptPath, `#!/usr/bin/env node\n${jsBody}\n`, 'utf8');
  if (process.platform === 'win32') {
    const cmdPath = path.join(dir, `${name}.cmd`);
    await fs.writeFile(cmdPath, `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`, 'utf8');
    return cmdPath;
  }
  await fs.chmod(scriptPath, 0o755);
  return scriptPath;
}

test('parseAntigravityUsageJson normalizes multi-group buckets, limited state, unauthenticated, and errors', () => {
  const sample = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            description: 'Gemini models',
            buckets: [
              {
                id: 'gemini-weekly',
                name: 'Weekly Limit Remaining',
                window: 'weekly',
                remaining_fraction: 0.7656,
                reset_time: '2026-12-20T01:40:30Z',
              },
              {
                id: 'gemini-5h',
                name: 'Five Hour Limit Remaining',
                window: '5h',
                remaining_fraction: 0.6207,
                reset_time: '2026-12-14T05:53:41Z',
              },
            ],
          },
          {
            name: 'Claude and GPT models',
            buckets: [
              {
                id: '3p-weekly',
                name: 'Weekly Limit Remaining',
                window: 'weekly',
                remaining_fraction: 0.4821,
                reset_time: '2026-12-16T08:00:47Z',
              },
              {
                id: '3p-5h',
                name: 'Five Hour Limit Remaining',
                window: '5h',
                remaining_fraction: 1,
              },
            ],
          },
        ],
      },
    },
  });

  const ok = parseAntigravityUsageJson(sample, { plan: 'Google AI Pro', durationMs: 320 });
  assert.equal(ok.adapterId, 'antigravity');
  assert.equal(ok.support, 'full');
  assert.equal(ok.status, 'ok');
  assert.equal(ok.plan, 'Google AI Pro');
  assert.equal(ok.groups.length, 2);
  assert.equal(ok.groups[0].buckets[0].remainingPercent, 77);
  assert.equal(ok.groups[0].buckets[0].usedPercent, 23);
  assert.equal(ok.groups[0].buckets[1].remainingPercent, 62);
  assert.equal(ok.groups[1].buckets[1].remainingPercent, 100);
  assert.equal(ok.groups[1].buckets[1].resetAt, undefined);

  const limitedSample = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [{ id: 'g-5h', window: '5h', remaining_fraction: 0 }],
          },
        ],
      },
    },
  });
  const limited = parseAntigravityUsageJson(limitedSample);
  assert.equal(limited.status, 'limited');
  assert.equal(limited.groups[0].buckets[0].remainingPercent, 0);
  assert.equal(limited.groups[0].buckets[0].usedPercent, 100);

  const unauth = parseAntigravityUsageJson('', { stderr: 'Not logged in. Please login first.' });
  assert.equal(unauth.status, 'unauthenticated');

  const bad = parseAntigravityUsageJson('not-json', { exitCode: 2 });
  assert.equal(bad.status, 'error');
  assert.match(bad.note, /not-json|退出码 2/);
});

test('parseCodexRateLimitsResult maps windows, credits, unauthenticated, apiKey, and strips PII', () => {
  const accountResult = {
    account: {
      type: 'chatgpt',
      email: 'secret-user@example.com',
      planType: 'plus',
      workspaceName: 'Secret Workspace',
    },
    userId: 'user-secret-123',
    requiresOpenaiAuth: true,
    workspaceRouting: { chatgptAccountId: 'acct-secret-456' },
  };
  const rateLimitsResult = {
    ordinaryUsageAllowed: false,
    accountId: 'acct-secret-456',
    rateLimits: {
      limitId: 'codex',
      limitName: null,
      primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1797231361 },
      secondary: { usedPercent: 16, windowDurationMins: 10080, resetsAt: 1797818161 },
      credits: { hasCredits: false, unlimited: false, balance: '0' },
      planType: 'plus',
      rateLimitReachedType: 'rate_limit_reached',
    },
    rateLimitsByLimitId: {
      codex: {
        limitId: 'codex',
        limitName: null,
        primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1797231361 },
        secondary: { usedPercent: 16, windowDurationMins: 10080, resetsAt: 1797818161 },
        credits: { hasCredits: false, unlimited: false, balance: '0' },
        planType: 'plus',
        rateLimitReachedType: 'rate_limit_reached',
      },
    },
  };

  const snap = parseCodexRateLimitsResult(accountResult, rateLimitsResult);
  assert.equal(snap.adapterId, 'codex');
  assert.equal(snap.support, 'full');
  assert.equal(snap.status, 'limited');
  assert.equal(snap.plan, 'ChatGPT Plus');
  assert.equal(snap.groups.length, 1);
  assert.equal(snap.groups[0].buckets[0].window, '5h');
  assert.equal(snap.groups[0].buckets[0].remainingPercent, 0);
  assert.equal(snap.groups[0].buckets[0].usedPercent, 100);
  assert.equal(snap.groups[0].buckets[1].window, 'weekly');
  assert.equal(snap.groups[0].buckets[1].remainingPercent, 84);
  assert.deepEqual(snap.credits, { hasCredits: false, unlimited: false, balance: '0' });

  const serialized = JSON.stringify(snap);
  assert.equal(serialized.includes('secret-user@example.com'), false);
  assert.equal(serialized.includes('user-secret-123'), false);
  assert.equal(serialized.includes('acct-secret-456'), false);
  assert.equal(serialized.includes('Secret Workspace'), false);

  const unauth = parseCodexRateLimitsResult({ account: null, requiresOpenaiAuth: true }, {});
  assert.equal(unauth.status, 'unauthenticated');

  const apiKey = parseCodexRateLimitsResult({ account: { type: 'apiKey' }, requiresOpenaiAuth: false }, {});
  assert.equal(apiKey.status, 'account_only');
  assert.equal(apiKey.plan, 'OpenAI API Key');
});

test('parseQoderStatusJson and parseClaudeAuthStatusJson extract plan/auth state without PII', () => {
  const qoderRaw = JSON.stringify({
    logged_in: true,
    user_type: 'teams',
    account_type: 'user',
    username: 'secret-name',
    email: 'qoder-secret@example.com',
    org_id: 'org-secret-999',
    avatar_url: 'https://example.com/avatar.png',
  });
  const qoderSnap = parseQoderStatusJson(qoderRaw);
  assert.equal(qoderSnap.status, 'account_only');
  assert.equal(qoderSnap.plan, 'Qoder Teams');
  const qoderJson = JSON.stringify(qoderSnap);
  assert.equal(qoderJson.includes('secret-name'), false);
  assert.equal(qoderJson.includes('qoder-secret@example.com'), false);
  assert.equal(qoderJson.includes('org-secret-999'), false);
  assert.equal(qoderJson.includes('avatar.png'), false);

  assert.equal(parseQoderStatusJson(JSON.stringify({ logged_in: false })).status, 'unauthenticated');

  const claudeOut = parseClaudeAuthStatusJson(JSON.stringify({ loggedIn: false, authMethod: 'none' }));
  assert.equal(claudeOut.status, 'unauthenticated');

  const claudeIn = parseClaudeAuthStatusJson(
    JSON.stringify({
      loggedIn: true,
      subscriptionType: 'max',
      email: 'claude-secret@example.com',
      orgId: 'org-claude-secret',
    }),
  );
  assert.equal(claudeIn.status, 'account_only');
  assert.equal(claudeIn.plan, 'Claude Max');
  const claudeJson = JSON.stringify(claudeIn);
  assert.equal(claudeJson.includes('claude-secret@example.com'), false);
  assert.equal(claudeJson.includes('org-claude-secret'), false);
});

test('fetchAdapterQuota runs end-to-end with fake read-only CLI shims and cleans up on timeout', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-quota-test-'));
  try {
    const agyShim = await createFakeCliShim(
      dir,
      'fake-agy',
      `
      if (process.argv[2] === 'usage' && process.argv[3] === '--json') {
        console.log(JSON.stringify({
          status: 'SUCCESS',
          command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'g-5h', window: '5h', remaining_fraction: 0.85 }] }] } }
        }));
      }
      `,
    );
    const agySnap = await fetchAdapterQuota('antigravity', {
      commandOverride: agyShim,
      cachedPlan: 'Google AI Pro',
      cwd: dir,
    });
    assert.equal(agySnap.status, 'ok');
    assert.equal(agySnap.plan, 'Google AI Pro');
    assert.equal(agySnap.groups[0].buckets[0].remainingPercent, 85);

    const codexShim = await createFakeCliShim(
      dir,
      'fake-codex',
      `
      import readline from 'node:readline';
      const rl = readline.createInterface({ input: process.stdin });
      rl.on('line', (line) => {
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { serverInfo: { name: 'fake-codex' } } }));
        } else if (msg.method === 'account/read') {
          console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { account: { type: 'chatgpt', planType: 'pro', email: 'drop@me' }, requiresOpenaiAuth: true } }));
        } else if (msg.method === 'account/rateLimits/read') {
          console.log(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              ordinaryUsageAllowed: true,
              rateLimits: {
                limitId: 'codex',
                primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1797231361 },
                secondary: { usedPercent: 10, windowDurationMins: 10080, resetsAt: 1797818161 }
              }
            }
          }));
        }
      });
      `,
    );
    const codexSnap = await fetchAdapterQuota('codex', { commandOverride: codexShim, cwd: dir });
    assert.equal(codexSnap.status, 'ok');
    assert.equal(codexSnap.plan, 'ChatGPT Pro');
    assert.equal(codexSnap.groups[0].buckets[0].remainingPercent, 75);
    assert.equal(JSON.stringify(codexSnap).includes('drop@me'), false);

    // claude-agent-acp JSON-RPC flow: initialize -> auth/status -> session/new -> quota/status.
    const claudeAcpShim = await createFakeCliShim(
      dir,
      'fake-claude-acp',
      `
      import readline from 'node:readline';
      const rl = readline.createInterface({ input: process.stdin });
      rl.on('line', (line) => {
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          console.log(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { agentCapabilities: { quota: {} } }
          }));
        } else if (msg.method === 'auth/status') {
          console.log(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              state: 'authenticated',
              accounts: [{
                label: 'Claude Pro',
                active: true,
                email: 'claude-drop@example.com',
                organization: 'Secret Org',
                _meta: { claudeCode: { kind: 'account', plan: 'pro' } }
              }]
            }
          }));
        } else if (msg.method === 'session/new') {
          console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-1' } }));
        } else if (msg.method === 'quota/status') {
          console.log(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              pools: [
                {
                  poolId: 'plan',
                  label: 'Plan usage',
                  state: 'available',
                  meters: [
                    { meterId: 'five_hour', label: '5-hour limit', usedPercent: 12.4, window: 'PT5H', resetsAt: '2026-12-17T20:20:00.000Z' },
                    { meterId: 'seven_day', label: 'Weekly limit', usedPercent: 64.6, window: 'P7D', resetsAt: '2026-12-21T13:00:00.000Z' }
                  ]
                }
              ]
            }
          }));
        }
      });
      `,
    );
    const claudeSnap = await fetchAdapterQuota('claude', { commandOverride: claudeAcpShim, cwd: dir });
    assert.equal(claudeSnap.status, 'ok');
    assert.equal(claudeSnap.plan, 'Claude Pro');
    assert.equal(claudeSnap.groups.length, 1);
    assert.equal(claudeSnap.groups[0].buckets[0].window, '5h');
    assert.equal(claudeSnap.groups[0].buckets[0].remainingPercent, 88);
    assert.equal(claudeSnap.groups[0].buckets[1].window, 'weekly');
    assert.equal(claudeSnap.groups[0].buckets[1].remainingPercent, 35);
    assert.equal(JSON.stringify(claudeSnap).includes('claude-drop@example.com'), false);
    assert.equal(JSON.stringify(claudeSnap).includes('Secret Org'), false);

    // MiniMax managed-login quota flow with isolated fake HOME + fetchImpl.
    const fakeMinimaxHome = path.join(dir, 'minimax-home');
    const minimaxAuthDir = path.join(fakeMinimaxHome, '.minimax', 'auth', 'prod', 'cn', 'mcode-public');
    await fs.mkdir(minimaxAuthDir, { recursive: true });
    await fs.writeFile(
      path.join(minimaxAuthDir, 'auth-state.json'),
      JSON.stringify({ status: 'authenticated', region: 'cn', buildEnv: 'prod', expiresAtMs: Date.now() + 60_000 }),
      'utf8',
    );
    await fs.writeFile(
      path.join(minimaxAuthDir, 'auth.json'),
      JSON.stringify({
        schemaVersion: 1,
        records: {
          rec1: { accessToken: 'secret-minimax-token-xyz', expiresAtMs: Date.now() + 60_000 },
        },
      }),
      'utf8',
    );
    let requestedUrl = '';
    const minimaxSnap = await fetchAdapterQuota('minimax', {
      contextOverrides: { homeDir: fakeMinimaxHome },
      fetchImpl: async (input) => {
        requestedUrl = String(input);
        return new Response(
          JSON.stringify({
            base_resp: { status_code: 0, status_msg: 'success' },
            model_remains: [
              {
                model_name: 'general',
                end_time: 1797541200000,
                weekly_end_time: 1797782400000,
                current_interval_status: 1,
                current_interval_remaining_percent: 92,
                current_weekly_status: 1,
                current_weekly_remaining_percent: 78,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });
    assert.match(requestedUrl, /^https:\/\/www\.minimaxi\.com\/v1\/api\/openplatform\/coding_plan\/remains/);
    assert.equal(minimaxSnap.status, 'ok');
    assert.equal(minimaxSnap.support, 'full');
    assert.equal(minimaxSnap.groups.length, 1);
    assert.equal(minimaxSnap.groups[0].buckets[0].window, '5h');
    assert.equal(minimaxSnap.groups[0].buckets[0].remainingPercent, 92);
    assert.equal(minimaxSnap.groups[0].buckets[1].window, 'weekly');
    assert.equal(minimaxSnap.groups[0].buckets[1].remainingPercent, 78);
    assert.equal(JSON.stringify(minimaxSnap).includes('secret-minimax-token-xyz'), false);

    const minimaxUnauth = await fetchAdapterQuota('minimax', {
      contextOverrides: { homeDir: path.join(dir, 'empty-home') },
    });
    assert.equal(minimaxUnauth.status, 'unauthenticated');

    const slowShim = await createFakeCliShim(
      dir,
      'fake-slow',
      `setTimeout(() => console.log('{}'), 10000);`,
    );
    const timeoutSnap = await fetchAdapterQuota('antigravity', {
      commandOverride: slowShim,
      cwd: dir,
      timeoutMs: 150,
    });
    assert.equal(timeoutSnap.status, 'error');
    assert.match(timeoutSnap.note, /超时/);

    const dshSnap = await fetchAdapterQuota('dsh');
    assert.equal(dshSnap.status, 'unsupported');
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

test('parseClaudeAcpQuotaResult and parseMinimaxCodingPlanRemainsJson cover limited, unauthenticated, and error states', () => {
  const claudeUnauth = parseClaudeAcpQuotaResult({ state: 'unauthenticated' }, { pools: [] });
  assert.equal(claudeUnauth.status, 'unauthenticated');

  const claudeLimited = parseClaudeAcpQuotaResult(
    {
      state: 'authenticated',
      accounts: [{ label: 'Claude Max', active: true, email: 'hidden@example.com', _meta: { claudeCode: { plan: 'max' } } }],
    },
    {
      pools: [
        {
          poolId: 'plan',
          state: 'exhausted',
          meters: [
            { meterId: 'five_hour', usedPercent: 100, window: 'PT5H', status: 'exceeded', resetsAt: '2026-12-17T20:20:00.000Z' },
            { meterId: 'seven_day', usedPercent: 40, window: 'P7D', resetsAt: '2026-12-21T13:00:00.000Z' },
          ],
        },
        {
          poolId: 'extra_usage',
          state: 'available',
          meters: [{ meterId: 'monthly_cap', used: 2.5, limit: 20, unit: 'USD' }],
        },
      ],
    },
  );
  assert.equal(claudeLimited.status, 'limited');
  assert.equal(claudeLimited.plan, 'Claude Max');
  assert.equal(claudeLimited.groups[0].buckets[0].remainingPercent, 0);
  assert.equal(claudeLimited.groups[0].buckets[1].remainingPercent, 60);
  assert.deepEqual(claudeLimited.credits, { hasCredits: true, unlimited: false, balance: '17.50 USD' });
  assert.equal(JSON.stringify(claudeLimited).includes('hidden@example.com'), false);

  const minimaxExpired = parseMinimaxCodingPlanRemainsJson({
    base_resp: { status_code: 1000048, status_msg: 'token expired' },
  });
  assert.equal(minimaxExpired.status, 'unauthenticated');

  const minimaxLimited = parseMinimaxCodingPlanRemainsJson({
    base_resp: { status_code: 0, status_msg: 'success' },
    model_remains: [
      { model_name: 'video', current_interval_status: 3, current_interval_remaining_percent: 100 },
      {
        model_name: 'general',
        current_interval_status: 1,
        current_interval_remaining_percent: 0,
        end_time: 1797541200000,
        current_weekly_status: 1,
        current_weekly_remaining_percent: 55,
        weekly_end_time: 1797782400000,
      },
    ],
  });
  assert.equal(minimaxLimited.status, 'limited');
  assert.equal(minimaxLimited.groups[0].buckets[0].window, '5h');
  assert.equal(minimaxLimited.groups[0].buckets[0].remainingPercent, 0);
  assert.equal(minimaxLimited.groups[0].buckets[1].window, 'weekly');
  assert.equal(minimaxLimited.groups[0].buckets[1].remainingPercent, 55);
});

test('parseOpencodeUsageLimitsJson maps Go meters, limited, signed-out, no-Go and errors without workspace PII', () => {
  const payload = (go) =>
    JSON.stringify({
      location: { directory: 'C:/private/project' },
      data: {
        workspace: { id: 'wrk_secret', name: 'Private Name', usageURL: 'https://opencode.ai/workspace/wrk_secret/go' },
        ...(go ? { go } : {}),
        budgets: [],
      },
    });

  const ok = parseOpencodeUsageLimitsJson(
    payload({
      rolling: { percent: 0, limited: false, resetsAt: 1797595217000 },
      weekly: { percent: 41, limited: false, resetsAt: 1797811200000 },
      monthly: { percent: 20.4, limited: false, resetsAt: 1799826582000 },
    }),
    { fetchedAt: '2026-12-18T00:00:00.000Z', durationMs: 5 },
  );
  assert.equal(ok.status, 'ok');
  assert.equal(ok.plan, 'OpenCode Go');
  assert.deepEqual(
    ok.groups[0].buckets.map((b) => [b.window, b.usedPercent, b.remainingPercent]),
    [['5h', 0, 100], ['weekly', 41, 59], ['monthly', 20, 80]],
  );
  assert.equal(ok.groups[0].buckets[1].resetAt, new Date(1797811200000).toISOString());
  const text = JSON.stringify(ok);
  for (const secret of ['wrk_secret', 'Private Name', 'C:/private/project']) {
    assert.equal(text.includes(secret), false, `snapshot must not carry ${secret}`);
  }

  // `limited` from the server wins even below 100% used.
  const limited = parseOpencodeUsageLimitsJson(
    payload({
      rolling: { percent: 97, limited: true, resetsAt: 1797595217000 },
      weekly: { percent: 50, limited: false, resetsAt: 1797811200000 },
      monthly: { percent: 30, limited: false, resetsAt: 1799826582000 },
    }),
  );
  assert.equal(limited.status, 'limited');

  const signedOut = parseOpencodeUsageLimitsJson(JSON.stringify({ location: { directory: '/x' }, data: null }));
  assert.equal(signedOut.status, 'unauthenticated');
  assert.match(signedOut.note ?? '', /opencode auth login/);

  const noGo = parseOpencodeUsageLimitsJson(payload(undefined));
  assert.equal(noGo.status, 'account_only');
  assert.deepEqual(noGo.groups, []);

  const failed = parseOpencodeUsageLimitsJson('', { stderr: 'HTTP 500 Internal Server Error\nstack', exitCode: 1 });
  assert.equal(failed.status, 'error');
  assert.equal(failed.note, 'HTTP 500 Internal Server Error');
});

test('fetchAdapterQuota reads OpenCode Go limits only through the read-only opencode api call', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-opencode-quota-'));
  try {
    const shim = await createFakeCliShim(
      dir,
      'fake-opencode',
      `
      if (process.argv[2] === 'api' && process.argv[3] === 'experimental.usage.limits' && process.argv.length === 4) {
        console.log(JSON.stringify({
          location: { directory: process.cwd() },
          data: {
            workspace: { id: 'wrk', usageURL: 'https://example.invalid' },
            go: {
              rolling: { percent: 10, limited: false, resetsAt: 1797595217000 },
              weekly: { percent: 41, limited: false, resetsAt: 1797811200000 },
              monthly: { percent: 20, limited: false, resetsAt: 1799826582000 }
            },
            budgets: []
          }
        }));
      } else {
        console.error('unexpected argv ' + process.argv.slice(2).join(' '));
        process.exit(2);
      }
      `,
    );
    const snap = await fetchAdapterQuota('opencode', { commandOverride: shim, cwd: dir });
    assert.equal(snap.status, 'ok', snap.note);
    assert.equal(snap.source, 'opencode api experimental.usage.limits');
    assert.equal(snap.groups[0].buckets[0].remainingPercent, 90);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});
