#!/usr/bin/env node
import { CollabMcpServer } from './server.js';
import { CollabBoardStore } from './store.js';

interface CliArgs {
  boardFile?: string;
  agentName?: string;
}

function parseArgs(argv: readonly string[]): CliArgs {
  let boardFile: string | undefined;
  let agentName: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--board' && i + 1 < argv.length) {
      boardFile = argv[++i];
    } else if (arg.startsWith('--board=')) {
      boardFile = arg.slice('--board='.length);
    } else if (arg === '--agent' && i + 1 < argv.length) {
      agentName = argv[++i];
    } else if (arg.startsWith('--agent=')) {
      agentName = arg.slice('--agent='.length);
    }
  }

  return {
    boardFile: boardFile ?? process.env.AGENT_MESH_BOARD_FILE,
    agentName: agentName ?? process.env.AGENT_MESH_AGENT_NAME,
  };
}

async function main(): Promise<void> {
  const { boardFile, agentName } = parseArgs(process.argv.slice(2));

  if (!boardFile || !boardFile.trim()) {
    process.stderr.write(
      'Missing required --board <path> argument (or AGENT_MESH_BOARD_FILE environment variable).\n',
    );
    process.exit(1);
  }

  const resolvedAgent = agentName && agentName.trim() ? agentName.trim() : 'agent';
  const store = new CollabBoardStore(boardFile);
  const server = new CollabMcpServer({
    store,
    agentName: resolvedAgent,
  });

  await server.run();
  // Exit normally: process.exit(0) would truncate buffered stdout responses.
  process.exitCode = 0;
}

main().catch((err) => {
  process.stderr.write(
    `[agent-mesh-collab-mcp] Fatal error: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`,
  );
  process.exit(1);
});
