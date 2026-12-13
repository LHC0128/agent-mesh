/**
 * UI proof for verify-agent-mesh, run inside ego-browser:
 *
 *   node .agents/skills/verify-agent-mesh/scripts/verify.mjs ui
 *
 * It opens the plugin diagnostics page of the latest open run, clicks the self-check button,
 * asserts the rendered result, saves a DOM snapshot plus a screenshot into the run directory,
 * and closes only the task space it created. The first screenshot on a fresh page can fail
 * with PageUnresponsiveError; one retry after load is expected and handled here.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..', '..');
const runsDir = path.join(repo, '.tmp', 'verify-agent-mesh', 'runs');

async function latestOpenRun() {
  const names = await fs.readdir(runsDir).catch(() => []);
  for (const name of names.sort().reverse()) {
    try {
      const run = JSON.parse(await fs.readFile(path.join(runsDir, name, 'run.json'), 'utf8'));
      if (!run.closedAt) return run;
    } catch {
      // a failed start leaves a directory without run.json; skip it
    }
  }
  return null;
}

const run = await latestOpenRun();
if (!run) {
  throw new Error('no open verification run; start one with `verify.mjs up` first.');
}

const spaceName = 'verify-agent-mesh-' + run.id + '-' + Date.now().toString(36);
const task = await createTaskSpace(spaceName);
const page = task.page('p1');

const startedAt = new Date().toISOString();
let facts = null;
let screenshot = null;
let screenshotError = null;
let passed = false;

try {
  // The token login is the real auth path: it sets the HttpOnly cookie and redirects to the app.
  await page.goto(run.origin + '/?token=' + encodeURIComponent(run.token));
  await page.goto(run.origin + '/agent-mesh/');
  await page.waitForFunction(
    () => {
      const summary = document.querySelector('#check-summary')?.textContent ?? '';
      const sse = document.querySelector('#sse-status')?.textContent ?? '';
      return (/全部通过|项失败/.test(summary) && /SSE 已连接/.test(sse));
    },
    undefined,
    { timeout: 30000 },
  );
  await page.click('#check-all-btn');
  await page.waitForFunction(
    () => /全部通过（2 项）|项失败/.test(document.querySelector('#check-summary')?.textContent ?? ''),
    undefined,
    { timeout: 30000 },
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  facts = await page.evaluate(() => ({
    title: document.title,
    path: location.pathname,
    summary: document.querySelector('#check-summary')?.textContent ?? '',
    build: document.querySelector('#build-banner')?.textContent ?? '',
    sse: document.querySelector('#sse-status')?.textContent ?? '',
    rows: [...document.querySelectorAll('#check-results .row-between')].map((row) => row.textContent?.trim() ?? ''),
    stateJsonBytes: (document.querySelector('#json-state')?.textContent ?? '').length,
    swarmJsonBytes: (document.querySelector('#json-swarms')?.textContent ?? '').length,
  }));
  passed =
    facts.summary.includes('全部通过（2 项）') &&
    facts.build.includes('运行中代码 = 磁盘代码') &&
    facts.sse.includes('SSE 已连接');
  // A minimized or occluded browser window can refuse to render a frame. Restore it once
  // without stealing focus from the user, then let the screenshot loop retry.
  try {
    const info = await task.cdp('Browser.getWindowForTarget', { targetId: page.targetId });
    if (info?.bounds?.windowState === 'minimized') {
      await task.cdp('Browser.setWindowBounds', { windowId: info.windowId, bounds: { windowState: 'normal' } });
    }
  } catch {
    // window geometry is best-effort; the bitmap is not the authoritative proof
  }
  await fs.writeFile(path.join(run.runDir, 'diag.snapshot.txt'), await page.snapshot(), 'utf8');
  const shotPath = path.join(run.runDir, 'diag.png');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      screenshot = await page.screenshot({ path: shotPath });
      break;
    } catch (error) {
      screenshotError = String(error?.message ?? error);
      if (attempt === 0) {
        try {
          await page.waitForLoadState('load');
        } catch {
          // the retry below still gets its chance
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }
} finally {
  const report = {
    at: startedAt,
    runId: run.id,
    origin: run.origin,
    spaceName,
    passed,
    facts,
    screenshot,
    screenshotError,
  };
  await fs.writeFile(path.join(run.runDir, 'ui-proof.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(report, null, 2));
  try {
    await task.finish({ keep: [] });
  } catch (error) {
    console.error('finish failed: ' + String(error?.message ?? error));
  }
}

if (!passed) {
  console.error('UI proof FAILED: DOM facts do not show a passing self-check');
  process.exitCode = 1;
} else if (!screenshot) {
  console.log('UI proof OK (DOM facts + snapshot); bitmap unavailable: ' + screenshotError);
  console.log('evidence: ' + path.join(run.runDir, 'diag.snapshot.txt'));
} else {
  console.log('UI proof OK: ' + path.join(run.runDir, 'diag.png'));
}
