import * as fs from 'node:fs/promises';
import path from 'node:path';

/** Project file scanning and caching behind `@` mentions. Kept separate from the service so the
 * cache lifecycle (TTL, in-flight de-duplication, root cap) can be reasoned about on its own. */
const IGNORED_PROJECT_DIRS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  '.turbo',
  'coverage',
]);

const MAX_FILE_SCAN = 20_000;
const MAX_FILE_DEPTH = 8;
const FILE_INDEX_TTL_MS = 15_000;
const FILE_INDEX_MAX_ROOTS = 16;
const FILE_SCAN_CONCURRENCY = 16;

export interface ProjectFileEntry {
  /** Path relative to the searched root, always with forward slashes. */
  path: string;
  name: string;
}

interface IndexedProjectFile extends ProjectFileEntry {
  pathLower: string;
  nameLower: string;
}

interface ProjectFileIndex {
  files: IndexedProjectFile[];
  truncated: boolean;
  builtAt: number;
}

const projectFileIndexes = new Map<string, ProjectFileIndex>();
const inFlightFileScans = new Map<string, Promise<ProjectFileIndex>>();

function normalizeIndexRoot(root: string): string {
  return process.platform === 'win32' ? root.toLowerCase() : root;
}

/** Clears cached project file indexes (used by tests or after bulk filesystem changes). */
export function invalidateProjectFileCache(cwd?: string): void {
  if (!cwd) {
    projectFileIndexes.clear();
    return;
  }
  projectFileIndexes.delete(normalizeIndexRoot(path.resolve(cwd)));
}

async function scanProjectFiles(root: string): Promise<ProjectFileIndex> {
  const files: IndexedProjectFile[] = [];
  let truncated = false;
  const queue: Array<{ dir: string; rel: string; depth: number }> = [{ dir: root, rel: '', depth: 0 }];
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < queue.length && !truncated) {
      const current = queue[cursor++];
      if (current === undefined || current.depth > MAX_FILE_DEPTH) continue;
      let entries;
      try {
        entries = await fs.readdir(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (truncated) return;
        if (entry.isDirectory()) {
          if (IGNORED_PROJECT_DIRS.has(entry.name)) continue;
          if (current.depth < MAX_FILE_DEPTH) {
            queue.push({
              dir: path.join(current.dir, entry.name),
              rel: current.rel ? `${current.rel}/${entry.name}` : entry.name,
              depth: current.depth + 1,
            });
          }
          continue;
        }
        if (!entry.isFile()) continue;
        if (files.length >= MAX_FILE_SCAN) {
          truncated = true;
          return;
        }
        const relPath = current.rel ? `${current.rel}/${entry.name}` : entry.name;
        files.push({
          path: relPath,
          name: entry.name,
          pathLower: relPath.toLowerCase(),
          nameLower: entry.name.toLowerCase(),
        });
      }
    }
  };

  await worker();
  if (cursor < queue.length && !truncated) {
    const workers = Array.from(
      { length: Math.min(FILE_SCAN_CONCURRENCY, queue.length - cursor) },
      () => worker(),
    );
    await Promise.all(workers);
  }

  files.sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
  return { files, truncated, builtAt: Date.now() };
}

async function getProjectFileIndex(root: string): Promise<ProjectFileIndex> {
  const key = normalizeIndexRoot(root);
  const cached = projectFileIndexes.get(key);
  if (cached && Date.now() - cached.builtAt < FILE_INDEX_TTL_MS) {
    projectFileIndexes.delete(key);
    projectFileIndexes.set(key, cached);
    return cached;
  }
  const existing = inFlightFileScans.get(key);
  if (existing) return existing;

  const promise = scanProjectFiles(root)
    .then((index) => {
      projectFileIndexes.delete(key);
      projectFileIndexes.set(key, index);
      while (projectFileIndexes.size > FILE_INDEX_MAX_ROOTS) {
        const oldest = projectFileIndexes.keys().next();
        if (oldest.done) break;
        projectFileIndexes.delete(oldest.value);
      }
      return index;
    })
    .finally(() => {
      if (inFlightFileScans.get(key) === promise) {
        inFlightFileScans.delete(key);
      }
    });
  inFlightFileScans.set(key, promise);
  return promise;
}

/** Lists project files under `cwd` for `@` mentions; never follows symlinks or leaves the root. */
export async function listProjectFiles(options: {
  cwd: string;
  query?: string;
  limit?: number;
}): Promise<{ files: ProjectFileEntry[]; truncated: boolean }> {
  const root = path.resolve(options.cwd);
  const key = normalizeIndexRoot(root);
  const cached = projectFileIndexes.get(key);
  if (!cached || Date.now() - cached.builtAt >= FILE_INDEX_TTL_MS) {
    const stat = await fs.stat(root);
    if (!stat.isDirectory()) {
      throw new Error(`Not a directory: ${root}`);
    }
  }

  const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 50)));
  const query = (options.query ?? '').trim().toLowerCase();
  const index = await getProjectFileIndex(root);

  if (!query) {
    const slice = index.files.slice(0, limit).map(({ path: p, name }) => ({ path: p, name }));
    return { files: slice, truncated: index.truncated || index.files.length > limit };
  }

  const ranked: Array<{ rank: number; entry: IndexedProjectFile }> = [];
  for (const entry of index.files) {
    let rank = -1;
    if (entry.nameLower === query) rank = 0;
    else if (entry.nameLower.startsWith(query)) rank = 1;
    else if (entry.nameLower.includes(query)) rank = 2;
    else if (entry.pathLower.includes(query)) rank = 3;
    if (rank >= 0) ranked.push({ rank, entry });
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.entry.path.length - b.entry.path.length ||
      a.entry.path.localeCompare(b.entry.path),
  );
  const files = ranked.slice(0, limit).map(({ entry }) => ({ path: entry.path, name: entry.name }));
  return { files, truncated: index.truncated || ranked.length > limit };
}
