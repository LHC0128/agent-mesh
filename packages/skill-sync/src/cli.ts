#!/usr/bin/env node
import { inspectSkillSync, syncSkills } from './sync.js';
import type { SkillSyncScope } from './targets.js';
import { errorMessage } from '@agent-mesh/wire';

function parseArgs(argv: string[]) {
  const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'status';
  const rest = argv[0] && !argv[0].startsWith('-') ? argv.slice(1) : argv;

  let scope: SkillSyncScope = 'global';
  let projectDir: string | undefined;
  let sourceDir: string | undefined;
  let targets: string[] | undefined;
  let dryRun = true;
  let prune = false;
  let includeOptional = false;
  let json = false;

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    const value = rest[i + 1];
    if (arg === '--apply') dryRun = false;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--prune') prune = true;
    else if (arg === '--include-optional') includeOptional = true;
    else if (arg === '--json') json = true;
    else if (arg === '--scope' && value) {
      i += 1;
      scope = value === 'project' ? 'project' : 'global';
    } else if (arg === '--project' && value) {
      i += 1;
      projectDir = value;
      scope = 'project';
    } else if (arg === '--source' && value) {
      i += 1;
      sourceDir = value;
    } else if (arg === '--targets' && value) {
      i += 1;
      targets = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  return { command, scope, projectDir, sourceDir, targets, dryRun, prune, includeOptional, json };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const common = {
    scope: opts.scope,
    ...(opts.projectDir ? { projectDir: opts.projectDir } : {}),
    ...(opts.sourceDir ? { sourceDir: opts.sourceDir } : {}),
    ...(opts.targets ? { targets: opts.targets } : {}),
    includeOptional: opts.includeOptional,
  };

  if (opts.command === 'sync') {
    const result = await syncSkills({
      ...common,
      dryRun: opts.dryRun,
      prune: opts.prune,
    });
    if (opts.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      return;
    }
    console.log(
      `[skill-sync] source=${result.sourceDir} skills=${result.skills.length} dryRun=${result.dryRun}`,
    );
    for (const warning of result.warnings) {
      console.warn(`[skill-sync] warning: ${warning}`);
    }
    for (const act of result.actions) {
      const note = act.reason ? ` (${act.reason})` : '';
      console.log(`  - [${act.targetId}] ${act.skillName}: ${act.action}${note}`);
    }
    return;
  }

  const report = await inspectSkillSync(common);
  if (opts.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return;
  }
  console.log(
    `[skill-sync] scope=${report.scope} source=${report.sourceDir} exists=${report.sourceExists} skills=${report.skills.length}`,
  );
  for (const warning of report.warnings) {
    console.warn(`[skill-sync] warning: ${warning}`);
  }
  for (const issue of report.issues) {
    console.log(`  ! ${issue.name}: ${issue.code} — ${issue.detail}`);
  }
  for (const t of report.targets) {
    const c = t.counts;
    const nativeMark = t.target.native ? ' [native source, no links needed]' : '';
    console.log(
      `  * ${t.target.id} (${t.target.targetDir}) [exists=${t.exists}]${nativeMark} -> linked=${c.linked} native=${c.native} missing=${c.missing} redundant=${c.redundant} conflict=${c.conflict} dangling=${c.dangling}`,
    );
    for (const entry of t.entries) {
      if (entry.state !== 'linked') {
        console.log(`      - ${entry.name}: ${entry.state}${entry.reason ? ` (${entry.reason})` : ''}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(errorMessage(error));
  process.exit(1);
});
