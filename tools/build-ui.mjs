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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uiDir = path.join(root, 'packages', 'dsh-plugin-agent-mesh', 'ui');

await build({
  entryPoints: [path.join('packages', 'dsh-plugin-agent-mesh', 'ui', 'src', 'index.ts')],
  outfile: path.join('packages', 'dsh-plugin-agent-mesh', 'ui', 'client.js'),
  absWorkingDir: root,
  bundle: true,
  format: 'iife',
  target: 'es2022',
  platform: 'neutral',
  minify: false,
  keepNames: true,
  charset: 'utf8',
  logLevel: 'info',
});

console.log('[build-ui] wrote ' + path.relative(root, path.join(uiDir, 'client.js')));
