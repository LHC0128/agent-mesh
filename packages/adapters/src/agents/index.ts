import type { AdapterDefinition } from '../types.js';
import { antigravityAdapter } from './antigravity.js';
import { claudeAdapter } from './claude.js';
import { codexAdapter } from './codex.js';
import { dshAdapter } from './dsh.js';
import { minimaxAdapter } from './minimax.js';
import { opencodeAdapter } from './opencode.js';
import { piAdapter } from './pi.js';
import { qoderAdapter } from './qoder.js';

export { antigravityAdapter } from './antigravity.js';
export { claudeAdapter } from './claude.js';
export { codexAdapter } from './codex.js';
export { dshAdapter, resolveDshDesktopPatchFile } from './dsh.js';
export { minimaxAdapter } from './minimax.js';
export { opencodeAdapter } from './opencode.js';
export { piAdapter } from './pi.js';
export { qoderAdapter } from './qoder.js';

/**
 * Built-in ACP adapters in presentation order.
 * To add a new built-in agent, create a descriptor in `src/agents/<id>.ts` and append it here.
 */
export const BUILTIN_ADAPTERS: readonly AdapterDefinition[] = Object.freeze([
  dshAdapter,
  qoderAdapter,
  antigravityAdapter,
  codexAdapter,
  claudeAdapter,
  minimaxAdapter,
  opencodeAdapter,
  piAdapter,
]);
