// Runs every benchmark and writes one comparable JSON artifact.
//   node bench/run-all.mjs            -> skips b2 (real CLI cold start, ~5 min)
//   node bench/run-all.mjs --with-b2  -> includes b2
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const withB2 = process.argv.includes('--with-b2');
const scripts = ['b1-discover.mjs', 'b3-store.mjs', 'b4-orchestration.mjs', 'b5-reattach.mjs', 'b6-pool-viability.mjs'];
if (withB2) scripts.splice(1, 0, 'b2-coldstart.mjs');

function run(script) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(here, script)], {
      cwd: path.join(here, '..'),
      windowsHide: true,
    });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (out += chunk));
    child.on('close', (code) => resolve({ script, code, out }));
  });
}

const results = {};
for (const script of scripts) {
  const { code, out } = await run(script);
  const line = out.split('\n').find((entry) => entry.startsWith('##RESULT## '));
  if (line) {
    // The payload may contain spaces (Windows paths), so split on the first one only.
    const rest = line.slice('##RESULT## '.length);
    const cut = rest.indexOf(' ');
    const name = cut === -1 ? rest : rest.slice(0, cut);
    try {
      results[name] = JSON.parse(cut === -1 ? '{}' : rest.slice(cut + 1));
    } catch (error) {
      results[script] = { failed: true, parseError: String(error), raw: rest.slice(0, 400) };
    }
  } else {
    results[script] = { failed: true, exitCode: code, tail: out.slice(-800) };
  }
  console.log(`${script}: ${line ? 'ok' : `FAILED (exit ${code})`}`);
}

const dir = path.join(here, 'results');
await fs.mkdir(dir, { recursive: true });
const file = path.join(dir, `baseline-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
await fs.writeFile(file, `${JSON.stringify({ at: new Date().toISOString(), results }, null, 2)}\n`, 'utf8');
console.log(`written: ${file}`);
