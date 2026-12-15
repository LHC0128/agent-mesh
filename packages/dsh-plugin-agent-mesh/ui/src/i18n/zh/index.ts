/** The zh dictionary is the source of truth: its shape types every other language. */
import { chat } from './chat.js';
import { common } from './common.js';
import { host } from './host.js';
import { quota } from './quota.js';
import { settings } from './settings.js';
import { skills } from './skills.js';
import { swarm } from './swarm.js';

export const zh = {
  chat,
  common,
  host,
  quota,
  settings,
  skills,
  swarm,
} as const;
