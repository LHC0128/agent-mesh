import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CollabMcpEnvVar {
  name: string;
  value: string;
}

/**
 * ACP-compatible stdio McpServer entry shape (`McpServerStdio` in `@agentclientprotocol/sdk`).
 */
export interface CollabMcpServerEntry {
  name: string;
  command: string;
  args: string[];
  env: CollabMcpEnvVar[];
}

export interface CreateCollabMcpServerEntryOptions {
  boardFile: string;
  agentName: string;
  serverName?: string;
}

/**
 * Resolves the built `dist/cli.js` path relative to `import.meta.url`.
 */
export function resolveCollabMcpCliPath(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, '..', 'dist', 'cli.js');
}

/**
 * Builds an ACP-compatible stdio `McpServer` entry pointing to the collab MCP CLI.
 */
export function createCollabMcpServerEntry(
  options: CreateCollabMcpServerEntryOptions,
): CollabMcpServerEntry {
  if (!options.boardFile || !options.boardFile.trim()) {
    throw new Error('boardFile must be a non-empty path');
  }
  if (!options.agentName || !options.agentName.trim()) {
    throw new Error('agentName must be a non-empty string');
  }

  return {
    name: options.serverName ?? 'agent-mesh-collab',
    command: process.execPath,
    args: [
      resolveCollabMcpCliPath(),
      '--board',
      options.boardFile,
      '--agent',
      options.agentName,
    ],
    env: [],
  };
}
