#!/usr/bin/env node
import { probeAcpAgent, type AcpProbeReport } from '@agent-mesh/acp-core';
import { discoverAllAdapters, type DiscoveredAcpAdapter } from './discover.js';

function printHumanReport(report: AcpProbeReport) {
  const status = report.ok ? 'OK' : 'FAIL';
  console.log(`\n[${status}] ${report.id} (${report.title}) - ${report.durationMs}ms`);
  console.log(`  command: ${report.command} ${report.args.join(' ')}`);
  if (!report.ok) {
    console.log(`  error:   ${report.error?.code !== undefined ? `[${report.error.code}] ` : ''}${report.error?.message}`);
    if (report.stderrTail) {
      console.log(`  stderr:  ${report.stderrTail.slice(-400)}`);
    }
    return;
  }
  console.log(`  proto:   v${report.protocolVersion ?? '?'}`);
  if (report.agentInfo) {
    console.log(
      `  agent:   ${report.agentInfo.name ?? ''} ${report.agentInfo.version ?? ''} (${report.agentInfo.title ?? ''})`.trim(),
    );
  }
  if (report.agentCapabilities) {
    const caps = report.agentCapabilities;
    console.log(
      `  caps:    loadSession=${Boolean(caps.loadSession)} sessionCaps=${Object.keys(caps.sessionCapabilities ?? {}).join(',') || 'none'} prompt=${JSON.stringify(caps.promptCapabilities ?? {})} mcp=${JSON.stringify(caps.mcpCapabilities ?? {})}`,
    );
  }
  if (report.modes) {
    const modeList = report.modes.availableModes?.map((m) => m.id).join(', ') ?? '';
    console.log(`  modes:   current=${report.modes.currentModeId} available=[${modeList}]`);
  }
  if (report.models?.availableModels) {
    console.log(
      `  models:  current=${report.models.currentModelId ?? '?'} count=${report.models.availableModels.length}`,
    );
  }
  if (report.configOptions?.length) {
    const summary = report.configOptions
      .map((opt) => `${opt.id}(${opt.category ?? '?'}=${opt.currentValue})`)
      .join(', ');
    console.log(`  config:  ${summary}`);
  }
  if (report.availableCommands) {
    console.log(
      `  cmds:    ${report.availableCommands.length} [${report.availableCommands
        .slice(0, 10)
        .map((c) => c.name)
        .join(', ')}${report.availableCommands.length > 10 ? ', ...' : ''}]`,
    );
  }
}

async function main() {
  const args = process.argv.slice(2);
  const jsonOutput = args.includes('--json');
  const positional = args.filter((a) => a !== '--json');
  const target = positional[0] ?? 'primary';

  const all = discoverAllAdapters();
  let selected: DiscoveredAcpAdapter[];
  if (target === 'all') {
    selected = all.filter((a) => a.found);
  } else if (target === 'primary') {
    selected = all.filter((a) => a.primary);
  } else {
    selected = all.filter((a) => a.id === target);
  }

  if (selected.length === 0) {
    console.error(`Unknown or unavailable probe target: ${target}`);
    process.exitCode = 1;
    return;
  }

  const reports: AcpProbeReport[] = await Promise.all(
    selected.map(async (adapter): Promise<AcpProbeReport> => {
      if (!adapter.found || !adapter.spec) {
        return {
          id: adapter.id,
          title: adapter.title,
          tier: adapter.tier,
          command: adapter.searchedPaths[0] ?? adapter.id,
          args: [],
          cwd: '',
          ok: false,
          durationMs: 0,
          error: { code: 'NOT_FOUND', message: `Executable not found in: ${adapter.searchedPaths.join(', ')}` },
        };
      }
      return probeAcpAgent(adapter.spec, { commandWaitMs: 800, timeoutMs: 25_000 });
    }),
  );

  if (jsonOutput) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    for (const report of reports) {
      printHumanReport(report);
    }
  }

  if (reports.some((r) => !r.ok)) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
