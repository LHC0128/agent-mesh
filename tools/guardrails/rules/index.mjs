/**
 * Rule registry. A new rule goes into the domain file that owns its id prefix (rules/<domain>.mjs);
 * a new domain file is picked up here. Self-test coverage is enforced per rule id, so nothing else
 * needs to list rules.
 */
import apiRules from './api.mjs';
import boundaryRules from './boundary.mjs';
import contractsRules from './contracts.mjs';
import deadcodeRules from './deadcode.mjs';
import docsRules from './docs.mjs';
import dupRules from './dup.mjs';
import hygieneRules from './hygiene.mjs';
import processRules from './process.mjs';
import redlineRules from './redline.mjs';
import structureRules from './structure.mjs';
import testsRules from './tests.mjs';
import typesRules from './types.mjs';
import uiRules from './ui.mjs';

export const RULES = [
  ...boundaryRules,
  ...processRules,
  ...redlineRules,
  ...hygieneRules,
  ...typesRules,
  ...apiRules,
  ...testsRules,
  ...deadcodeRules,
  ...dupRules,
  ...docsRules,
  ...contractsRules,
  ...uiRules,
  ...structureRules,
];

const seen = new Set();
for (const rule of RULES) {
  if (seen.has(rule.id)) throw new Error('duplicate guardrail rule id: ' + rule.id);
  seen.add(rule.id);
}
