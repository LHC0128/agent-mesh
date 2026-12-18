/**
 * attachment and prompt assembly helpers.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmProjectFile, AmProjectFileList, AmPromptCapabilities, AmPromptContent } from './ui-models.js';
import { apiJson, describeError } from './api.js';
import type { AmAttachment, AmPromptBuildResult, AmToolContentSummary } from './ui-composer-types.js';
import { tr } from './i18n/index.js';

export const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;


export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

export const TEXT_LIKE =
  /\.(txt|md|markdown|json|jsonc|ya?ml|toml|ini|cfg|conf|csv|tsv|log|xml|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|sql|graphql|env)$/i;


function shortPath(value: string): string {
  const parts = String(value || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
  return parts.length <= 2 ? String(value || '') : `…/${parts.slice(-2).join('/')}`;
}


export function readFileAsBase64(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(tr('chat.readFileFailed', { name: file.name })));
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}


/** The desktop host installs this bridge on the window; the web host does not. */
interface DshHostPathsBridge {
  pathFor?: (file: File) => string | undefined;
  [key: string]: unknown;
}

declare global {
  /** Desktop DSH only: maps a picked File to its real path. */
  var __DSH_HOST_PATHS__: DshHostPathsBridge | undefined;
}

/** Desktop exposes real paths for picked files; the web host does not. */
export function hostPathFor(file: File): string {
  try {
    const bridge = globalThis.__DSH_HOST_PATHS__;
    const path = bridge?.pathFor?.(file);
    return typeof path === 'string' && path ? path : '';
  } catch (error) {
    console.warn('[agent-mesh] host path lookup failed:', error);
    return '';
  }
}


function toFileUri(filePath: string): string {
  const normalized = String(filePath).replace(/\\/g, '/');
  return `file://${encodeURI(normalized.startsWith('/') ? normalized : `/${normalized}`)}`;
}


function relativeMention(filePath: string, cwd: string): string {
  const norm = (value: string | null | undefined): string =>
    String(value || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const target = norm(filePath);
  const root = norm(cwd);
  if (root && target.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
    return target.slice(root.length + 1);
  }
  return target;
}


export function formatMention(relPath: string): string {
  return /\s/.test(relPath) ? `@"${relPath}"` : `@${relPath}`;
}


export interface AmProjectFileSearchResult {
  files: AmProjectFile[];
  error?: string;
}

export async function searchProjectFiles(
  cwd: string,
  query: string,
): Promise<AmProjectFileSearchResult> {
  if (!cwd) return { files: [] };
  try {
    const params = new URLSearchParams({ cwd, q: query || '', limit: '20' });
    const data = await apiJson<AmProjectFileList>(`/agent-mesh/api/files?${params.toString()}`);
    return { files: Array.isArray(data.files) ? data.files : [] };
  } catch (error) {
    return { files: [], error: describeError(error, tr('chat.searchFilesFailed')) };
  }
}


// Only capabilities the agent explicitly declares unsupported are refused; unknown ones are
// sent and the agent's own error surfaces.
export function buildPromptContent(
  attachments: AmAttachment[],
  promptCaps?: AmPromptCapabilities | null,
): AmPromptBuildResult {
  const blocks: AmPromptContent[] = [];
  const mentions: string[] = [];
  for (const item of attachments) {
    if (item.kind === 'image') {
      if (promptCaps && promptCaps.image !== true) {
        return { error: tr('chat.imageUnsupported') };
      }
      blocks.push({ type: 'image', data: item.data, mimeType: item.mimeType });
      continue;
    }
    if (item.path) {
      blocks.push({
        type: 'resource_link',
        uri: toFileUri(item.path),
        name: item.name,
        ...(item.mimeType ? { mimeType: item.mimeType } : {}),
        ...(item.size ? { size: item.size } : {}),
      });
      mentions.push(formatMention(relativeMention(item.path, item.cwd || '')));
      continue;
    }
    if (item.text !== undefined && (!promptCaps || promptCaps.embeddedContext === true)) {
      blocks.push({
        type: 'resource',
        resource: {
          uri: item.uri,
          ...(item.mimeType ? { mimeType: item.mimeType } : {}),
          text: item.text,
        },
      });
      continue;
    }
    return {
      error: tr('chat.attachUnsupported', { name: item.name }),
    };
  }
  return { blocks, mentions };
}


export function describeToolContent(content: unknown): AmToolContentSummary | null {
  if (!Array.isArray(content) || content.length === 0) return null;
  const summaries = [];
  const parts = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'diff') {
      const oldText = typeof item.oldText === 'string' ? item.oldText : '';
      const newText = typeof item.newText === 'string' ? item.newText : '';
      const delta = newText.split('\n').length - (oldText ? oldText.split('\n').length : 0);
      summaries.push(`${shortPath(item.path)} ${oldText ? tr('chat.diffLines', { sign: delta >= 0 ? '+' : '', delta }) : tr('chat.newFile')}`);
      parts.push(`--- ${item.path}\n${newText.slice(0, 4000)}`);
    } else if (item.type === 'content' && item.content?.type === 'text') {
      summaries.push(tr('chat.toolOutput'));
      parts.push(String(item.content.text || '').slice(0, 4000));
    } else if (item.type === 'terminal') {
      summaries.push(tr('chat.terminalLabel', { id: item.terminalId }));
    }
  }
  if (summaries.length === 0) return null;
  return { summary: summaries.join(' · '), body: parts.join('\n\n') || tr('chat.noTextContent') };
}
