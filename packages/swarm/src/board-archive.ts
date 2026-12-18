import { randomUUID } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import { parseBoardLog, serializeEntry } from './board-log.js';
import type { SwarmBoardLogEntry } from './store-types.js';
import { errorMessage } from '@agent-mesh/wire';

const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_MAX_ATTEMPTS = 8;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; attempt <= RENAME_MAX_ATTEMPTS; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!code || !TRANSIENT_FS_CODES.has(code) || attempt === RENAME_MAX_ATTEMPTS) {
        await fs.rm(from, { force: true }).catch((cleanupError: unknown) => {
          // The rename error below is the actionable failure; a failed cleanup must still be visible.
          console.warn(
            `[agent-mesh-swarm] failed to remove temporary file ${from}: ${
              errorMessage(cleanupError)
            }`,
          );
        });
        throw error;
      }
      await sleep(25 * attempt);
    }
  }
}

export async function writeFileAtomically(filePath: string, payload: string): Promise<void> {
  const tmp = `${filePath}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  await fs.writeFile(tmp, payload, 'utf8');
  await renameWithRetry(tmp, filePath);
}

export async function writeBoardLogAtomically(
  boardLogPath: string,
  entries: SwarmBoardLogEntry[],
): Promise<void> {
  const payload = entries.map(serializeEntry).join('');
  await writeFileAtomically(boardLogPath, payload);
}

function archiveEndsWithNewline(archivePath: string, size: number): boolean {
  const fd = fsSync.openSync(archivePath, 'r');
  try {
    const tail = Buffer.alloc(1);
    const read = fsSync.readSync(fd, tail, 0, 1, size - 1);
    return read === 1 && tail[0] === 0x0a;
  } finally {
    fsSync.closeSync(fd);
  }
}

/**
 * Rotation appends straight to the archive, so a tail left by an interrupted rotation must be
 * healed first or the new chunk would be glued onto a half record. Healing never happens on the
 * read path: a reader must not truncate an append that is still in flight.
 */
export function healArchiveTailBeforeAppend(
  archivePath: string,
  onWarning: (message: string) => void,
): void {
  let size: number;
  try {
    size = fsSync.statSync(archivePath).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (size === 0) return;
  if (archiveEndsWithNewline(archivePath, size)) return;

  const parsed = parseBoardLog(fsSync.readFileSync(archivePath, 'utf8'), archivePath);
  for (const warning of parsed.warnings) onWarning(warning);
  if (parsed.truncateToBytes !== null) {
    fsSync.truncateSync(archivePath, parsed.truncateToBytes);
  } else if (parsed.missingTrailingNewline) {
    fsSync.appendFileSync(archivePath, '\n', 'utf8');
  }
}

export async function appendArchiveChunk(archivePath: string, payload: string): Promise<void> {
  await fs.appendFile(archivePath, payload, 'utf8');
}
