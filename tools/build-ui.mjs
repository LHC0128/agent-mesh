#!/usr/bin/env node
/**
 * Bundles the modular panel client into the single-file DSH artifact.
 *
 *   packages/dsh-plugin-agent-mesh/ui/src/index.ts  ->  packages/dsh-plugin-agent-mesh/ui/client.js
 *
 * The output is deterministic: same source -> byte-identical bundle (esbuild prints module
 * headers relative to the repository root, so the artifact does not depend on a checkout path).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), '..');
const uiDir = path.join(root, 'packages', 'dsh-plugin-agent-mesh', 'ui');

export async function buildUi(options = {}) {
  const silent = options.silent === true;
  await build({
    entryPoints: [path.join('packages', 'dsh-plugin-agent-mesh', 'ui', 'src', 'index.ts')],
    outfile: path.join('packages', 'dsh-plugin-agent-mesh', 'ui', 'client.js'),
    absWorkingDir: root,
    bundle: true,
    loader: { '.png': 'dataurl' },
    format: 'iife',
    target: 'es2022',
    platform: 'neutral',
    minify: false,
    keepNames: true,
    charset: 'utf8',
    logLevel: silent ? 'warning' : 'info',
  });
  const relativeOut = path.relative(root, path.join(uiDir, 'client.js'));
  if (!silent) {
    console.log('[build-ui] wrote ' + relativeOut);
  }
  return relativeOut;
}

const isEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntry) {
  await buildUi();
}
