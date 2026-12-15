/** The en dictionary; DictShape<typeof zh> makes a missing or extra key a compile error. */
import type { DictShape } from '../types.js';
import type { zh } from '../zh/index.js';
import { chat } from './chat.js';
import { common } from './common.js';
import { host } from './host.js';
import { quota } from './quota.js';
import { settings } from './settings.js';
import { skills } from './skills.js';
import { swarm } from './swarm.js';

export const en: DictShape<typeof zh> = {
  chat,
  common,
  host,
  quota,
  settings,
  skills,
  swarm,
};
