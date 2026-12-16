import deepseekIdle from './scenes/DeepSeek-idle.png';
import deepseekThinking from './scenes/DeepSeek-thinking.png';
import deepseekWorking from './scenes/DeepSeek-working.png';
import deepseekWaiting from './scenes/DeepSeek-waiting.png';
import deepseekDone from './scenes/DeepSeek-done.png';
import deepseekError from './scenes/DeepSeek-error.png';
import qoderIdle from './scenes/Qoder-idle.png';
import qoderThinking from './scenes/Qoder-thinking.png';
import qoderWorking from './scenes/Qoder-working.png';
import qoderWaiting from './scenes/Qoder-waiting.png';
import qoderDone from './scenes/Qoder-done.png';
import qoderError from './scenes/Qoder-error.png';
import claudeIdle from './scenes/Claude-idle.png';
import claudeThinking from './scenes/Claude-thinking.png';
import claudeWorking from './scenes/Claude-working.png';
import claudeWaiting from './scenes/Claude-waiting.png';
import claudeDone from './scenes/Claude-done.png';
import claudeError from './scenes/Claude-error.png';
import codexIdle from './scenes/Codex-idle.png';
import codexThinking from './scenes/Codex-thinking.png';
import codexWorking from './scenes/Codex-working.png';
import codexWaiting from './scenes/Codex-waiting.png';
import codexDone from './scenes/Codex-done.png';
import codexError from './scenes/Codex-error.png';
import minimaxIdle from './scenes/MiniMax-idle.png';
import minimaxThinking from './scenes/MiniMax-thinking.png';
import minimaxWorking from './scenes/MiniMax-working.png';
import minimaxWaiting from './scenes/MiniMax-waiting.png';
import minimaxDone from './scenes/MiniMax-done.png';
import minimaxError from './scenes/MiniMax-error.png';
import antigravityIdle from './scenes/Antigravity-idle.png';
import antigravityThinking from './scenes/Antigravity-thinking.png';
import antigravityWorking from './scenes/Antigravity-working.png';
import antigravityWaiting from './scenes/Antigravity-waiting.png';
import antigravityDone from './scenes/Antigravity-done.png';
import antigravityError from './scenes/Antigravity-error.png';

export type PortraitScene = 'idle' | 'thinking' | 'working' | 'waiting' | 'done' | 'error';

const scenes = new Map<string, Record<PortraitScene, string>>([
  ['deepseek', { idle: deepseekIdle, thinking: deepseekThinking, working: deepseekWorking, waiting: deepseekWaiting, done: deepseekDone, error: deepseekError }],
  ['qoder', { idle: qoderIdle, thinking: qoderThinking, working: qoderWorking, waiting: qoderWaiting, done: qoderDone, error: qoderError }],
  ['claude', { idle: claudeIdle, thinking: claudeThinking, working: claudeWorking, waiting: claudeWaiting, done: claudeDone, error: claudeError }],
  ['codex', { idle: codexIdle, thinking: codexThinking, working: codexWorking, waiting: codexWaiting, done: codexDone, error: codexError }],
  ['minimax', { idle: minimaxIdle, thinking: minimaxThinking, working: minimaxWorking, waiting: minimaxWaiting, done: minimaxDone, error: minimaxError }],
  ['antigravity', { idle: antigravityIdle, thinking: antigravityThinking, working: antigravityWorking, waiting: antigravityWaiting, done: antigravityDone, error: antigravityError }],
]);

export function sceneUrl(adapterId: string, scene: PortraitScene): string | undefined {
  const id = adapterId === 'dsh' || adapterId === 'dsh-native' ? 'deepseek' : adapterId;
  return scenes.get(id)?.[scene];
}
