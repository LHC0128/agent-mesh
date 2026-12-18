/**
 * Discovered skill catalog behind the `/` menu.
 *
 * The composer must list an adapter's skills before any ACP session exists (creating the session
 * is the expensive part of a first turn), so the menu reads a per-`adapterId@cwd` cache built from
 * GET /agent-mesh/api/skills/catalog. The cache is advisory: a backend without the route (HTTP 404)
 * or a failed request degrades to the commands the live session advertised. It never blocks or
 * breaks the input box.
 *
 * Wire contract owned by skill-sync + the plugin HTTP layer (mirrored here because the panel bundle
 * cannot import that Node package):
 *   { adapterId, cwd, updatedAt: ISO | null, advertisesCommands: bool,
 *     skills: [{ rawName, displayName, description, confidence, originScope }] }
 * `rawName` is exactly what the CLI advertises and is inserted verbatim (codex says `$v1-full`);
 * `displayName` is that name with the leading `$`/`/` stripped, used for matching and labels.
 *
 * Three states, never collapsed into one: `updatedAt === null` = not collected yet (offer a
 * refresh); a fresh entry with `advertisesCommands` and no skills = confirmed empty; an adapter
 * that does not advertise commands can only ever be `scan-only`.
 *
 * Swarm stage 1 boundary (deliberate): the menu lists what the current pane's adapter has.
 * Intersecting the skills of every swarm member is stage 2; no adapter-set logic lives here yet.
 */
import { apiJson } from './api.js';
import { h, React } from './runtime.js';
import type { AmNode } from './ui-types.js';
import type { AmAvailableCommand } from './ui-models.js';
import type { AmComposerCommandItem } from './ui-composer-types.js';
import { tr } from './i18n/index.js';


/** Discovery evidence behind one skill: real session notice / zero-inference probe / directory scan. */
export type AmSkillConfidence = 'confirmed' | 'expected' | 'scan-only';

/** Where the skill lives: the CLI's global directory or the open project. */
export type AmSkillScope = 'global' | 'project';


/** One discovered skill; `rawName` is inserted verbatim, `displayName` is what the user types. */
export interface AmSkillCatalogSkill {
  rawName: string;
  displayName: string;
  description?: string;
  inputHint?: string;
  kind?: 'command' | 'skill';
  confidence: AmSkillConfidence;
  /** Only directory scanning proves the location, so a session/probe find may not carry one. */
  originScope?: AmSkillScope;
}


/** GET /agent-mesh/api/skills/catalog payload. */
export interface AmSkillCatalogEntry {
  adapterId: string;
  cwd: string;
  /** null means the cache has no answer yet; it never means "no skills". */
  updatedAt: string | null;
  /** false = the CLI never advertises commands, so its entries stay `scan-only`. */
  advertisesCommands: boolean;
  skills: AmSkillCatalogSkill[];
}


const CATALOG_RETRY_MS = 60_000;

const CONFIDENCE_RANK: Record<AmSkillConfidence, number> = {
  confirmed: 0,
  expected: 1,
  'scan-only': 2,
};

/** Project skills win a tie: the copy the user just edited is the one they mean. */
const SCOPE_RANK: Record<AmSkillScope, number> = { project: 0, global: 1 };

const catalogByKey = new Map<string, AmSkillCatalogEntry>();
const loadingKeys = new Set<string>();
const attemptedAt = new Map<string, number>();
let notifyCatalogChanged: (() => void) | null = null;


/** Wired once by the store: a finished load has to repaint the panel that rendered the menu. */
export function bindSkillCatalogNotifier(fn: () => void): void {
  notifyCatalogChanged = fn;
}


/**
 * Mirrors skill-sync's `catalogKey` normalization: path.resolve(cwd), drive letter upper-case,
 * backslashes, no trailing separator. The browser has no path module, so `.`/`..` are resolved for
 * an absolute path and anything else is kept verbatim; the server stays the source of truth for
 * what it stores, this key only addresses the client cache.
 */
export function normalizeCatalogCwd(cwd: string): string {
  const raw = String(cwd || '').trim();
  if (!raw) return '';
  const slashed = raw.replace(/\//g, '\\');
  const drive = /^[A-Za-z]:\\/.exec(slashed);
  const head = drive ? `${drive[0].charAt(0).toUpperCase()}:\\` : '';
  const parts: string[] = [];
  for (const part of slashed.slice(head.length).split('\\')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join('\\');
  if (head) return `${head}${joined}`;
  return slashed.startsWith('\\') ? `\\${joined}` : joined;
}


export function skillCatalogKey(adapterId: string, cwd: string): string {
  return `${adapterId}@${normalizeCatalogCwd(cwd)}`;
}


/** Cached entry for one adapter@cwd; null while nothing has loaded. */
export function readSkillCatalog(adapterId: string, cwd: string): AmSkillCatalogEntry | null {
  const normalizedCwd = normalizeCatalogCwd(cwd);
  if (!adapterId || !normalizedCwd) return null;
  return catalogByKey.get(skillCatalogKey(adapterId, normalizedCwd)) || null;
}


function catalogUrl(adapterId: string, cwd: string): string {
  const params = new URLSearchParams({ adapterId, cwd });
  return `/agent-mesh/api/skills/catalog?${params.toString()}`;
}


/**
 * Loads the catalog for one adapter@cwd at most once per page; a failure retries after a minute.
 * Never throws: the composer keeps its session-advertised fallback meanwhile.
 */
export async function ensureSkillCatalog(
  adapterId: string,
  cwd: string,
): Promise<AmSkillCatalogEntry | null> {
  const normalizedCwd = normalizeCatalogCwd(cwd);
  if (!adapterId || !normalizedCwd) return null;
  const key = skillCatalogKey(adapterId, normalizedCwd);
  const cached = catalogByKey.get(key);
  // A cached entry with no `updatedAt` is "not collected yet", not an answer: retry it after the
  // window instead of keeping the menu empty for the rest of the page session.
  if (cached && cached.updatedAt !== null) return cached;
  if (loadingKeys.has(key)) return cached ?? null;
  const attempted = attemptedAt.get(key) || 0;
  if (attempted > 0 && Date.now() - attempted < CATALOG_RETRY_MS) return cached ?? null;
  loadingKeys.add(key);
  attemptedAt.set(key, Date.now());
  try {
    const entry = await apiJson<AmSkillCatalogEntry>(catalogUrl(adapterId, normalizedCwd));
    catalogByKey.set(key, entry);
    notifyCatalogChanged?.();
    return entry;
  } catch (error) {
    // Silent for the user on purpose: an older backend without the route (HTTP 404) may only cost
    // the pre-fill, never the menu. The console keeps the reason visible while debugging.
    console.warn('[agent-mesh] skill catalog unavailable:', error);
    return null;
  } finally {
    loadingKeys.delete(key);
  }
}


/** Re-scans one adapter@cwd on the server, then reloads the entry; a failure keeps the old cache. */
export async function refreshSkillCatalog(
  adapterId: string,
  cwd: string,
  options: { probe?: boolean } = {},
): Promise<AmSkillCatalogEntry | null> {
  const normalizedCwd = normalizeCatalogCwd(cwd);
  if (!adapterId || !normalizedCwd) return null;
  const key = skillCatalogKey(adapterId, normalizedCwd);
  loadingKeys.add(key);
  try {
    await apiJson('/agent-mesh/api/skills/catalog/refresh', {
      method: 'POST',
      body: JSON.stringify({
        adapterId,
        cwd: normalizedCwd,
        probe: options.probe !== false,
      }),
    });
    const entry = await apiJson<AmSkillCatalogEntry>(catalogUrl(adapterId, normalizedCwd));
    catalogByKey.set(key, entry);
    attemptedAt.delete(key);
    notifyCatalogChanged?.();
    return entry;
  } catch (error) {
    console.warn('[agent-mesh] skill catalog refresh failed:', error);
    return null;
  } finally {
    loadingKeys.delete(key);
  }
}


/** Loads the catalog once per adapter@cwd and repaints when it lands. */
export function useSkillCatalog(adapterId: string, cwd: string): AmSkillCatalogEntry | null {
  React.useEffect(() => {
    if (!adapterId || !cwd) return;
    void ensureSkillCatalog(adapterId, cwd);
  }, [adapterId, cwd]);
  return readSkillCatalog(adapterId, cwd);
}


/** Mirrors skill-sync's `normalizeSkillName`: drops the `$`/`/` a CLI puts in front of a skill. */
export function stripSkillPrefix(rawName: string): string {
  return String(rawName || '')
    .replace(/^[\s$/]+/, '')
    .trim();
}


/** Menu label: the clean name, never the token that gets inserted. */
export function commandLabel(item: AmComposerCommandItem): string {
  const display = String(item.displayName || '') || stripSkillPrefix(String(item.rawName || ''));
  return display || `/${item.name}`;
}


/**
 * Text a picked entry inserts. An advertisement that already carries its sigil (`$v1-full` from
 * codex) goes in verbatim; adding a `/` is what produced the doubled `/$v1-full`. A bare name
 * (`plan` from codex, `ego-browser` from claude) still needs the `/` the CLI documents, so the
 * rule is name-shaped rather than a per-adapter table.
 */
export function commandInsertText(item: AmComposerCommandItem): string {
  const text = skillInvokeText(String(item.rawName || '')) || `/${item.name}`;
  return `${text} `;
}


/**
 * The token that actually invokes one catalog skill: an advertised name that already carries its
 * sigil (`$v1-full`) is used verbatim, a bare name (`plan`, `ego-browser`) gets the documented
 * slash. Shared by the composer menu and the member board so the two can never disagree.
 */
export function skillInvokeText(rawName: string): string {
  const raw = String(rawName || '').trim();
  if (!raw) return '';
  return /^[$/]/.test(raw) ? raw : `/${raw}`;
}


/** Prefix-stripped, case-insensitive prefix match against both the sign and the shown name. */
export function matchCommandItems(
  items: AmComposerCommandItem[],
  query: string,
): AmComposerCommandItem[] {
  const needle = String(query || '').toLowerCase();
  if (!needle) return items.slice();
  return items.filter((item) => {
    const names = [item.displayName, item.rawName, item.name].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    return names.some((name) => {
      const lower = name.toLowerCase();
      return lower.startsWith(needle) || stripSkillPrefix(name).toLowerCase().startsWith(needle);
    });
  });
}


function commandRank(item: AmComposerCommandItem): number {
  const confidence = item.confidence ? CONFIDENCE_RANK[item.confidence] ?? 3 : 3;
  const scope = item.originScope ? SCOPE_RANK[item.originScope] ?? 0 : 0;
  return confidence * 10 + scope;
}


/** confirmed > expected > scan-only, project before global inside a tier, then by name. */
export function sortCommandItems(items: AmComposerCommandItem[]): AmComposerCommandItem[] {
  return items
    .slice()
    .sort((a, b) => commandRank(a) - commandRank(b) || commandLabel(a).localeCompare(commandLabel(b)));
}


function catalogCommandItem(skill: AmSkillCatalogSkill, advertisesCommands: boolean): AmComposerCommandItem {
  const rawName = String(skill.rawName || '');
  return {
    name: rawName,
    rawName,
    displayName: String(skill.displayName || '') || stripSkillPrefix(rawName),
    description: skill.description || '',
    ...(skill.inputHint ? { inputHint: skill.inputHint } : {}),
    ...(skill.kind ? { kind: skill.kind } : {}),
    source: 'catalog',
    // A CLI that never advertises commands cannot confirm anything; a server bug must not paint
    // a scan-only find as a confirmed skill.
    confidence: advertisesCommands ? skill.confidence : 'scan-only',
    originScope: skill.originScope,
  };
}


function sessionCommandItem(command: AmAvailableCommand): AmComposerCommandItem {
  const rawName = String(command.name || '');
  const inputHint = command.input?.hint ? String(command.input.hint).trim() : '';
  return {
    ...command,
    name: rawName,
    rawName,
    displayName: stripSkillPrefix(rawName),
    ...(inputHint ? { inputHint } : {}),
    ...(rawName.startsWith('$') ? { kind: 'skill' as const } : {}),
    source: 'session',
  };
}


/**
 * Filters command items for the trigger sigil:
 * - `/` shows all plugin commands, CLI commands and skills.
 * - `$` excludes plugin control commands and focuses on skills (`$...`, `kind === 'skill'`, or scanned skills),
 *   falling back to non-plugin session/catalog entries when none are explicitly tagged as skills.
 */
export function filterCommandsBySigil(
  items: AmComposerCommandItem[],
  sigil: '/' | '$',
): AmComposerCommandItem[] {
  if (sigil === '/') return items.slice();
  const nonPlugin = items.filter((item) => item.source !== 'plugin');
  const taggedSkills = nonPlugin.filter(
    (item) =>
      String(item.rawName || '').startsWith('$') ||
      item.kind === 'skill' ||
      Boolean(item.originScope),
  );
  return taggedSkills.length > 0 ? taggedSkills : nonPlugin;
}


/**
 * Slash-menu entries: catalog first (it exists before any session), then whatever the live session
 * advertised that the catalog does not know yet. Deduplicated by raw name.
 */
export function skillComposerCommands(
  entry: AmSkillCatalogEntry | null,
  sessionCommands: AmAvailableCommand[] | null | undefined,
): AmComposerCommandItem[] {
  const items: AmComposerCommandItem[] = [];
  const seen = new Set<string>();
  const advertisesCommands = entry?.advertisesCommands !== false;
  for (const skill of (entry && Array.isArray(entry.skills) ? entry.skills : [])) {
    const item = catalogCommandItem(skill, advertisesCommands);
    const key = String(item.rawName || '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  const merged = sortCommandItems(items);
  for (const command of sessionCommands || []) {
    const key = String(command.name || '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(sessionCommandItem(command));
  }
  return merged;
}


export const SKILL_CONFIDENCE_LABELS: Record<AmSkillConfidence, string> = {
  get confirmed() { return tr('skills.confidenceConfirmed'); },
  get expected() { return tr('skills.confidenceExpected'); },
  get 'scan-only'() { return tr('skills.confidenceScanOnly'); },
};

export const SKILL_SCOPE_LABELS: Record<AmSkillScope, string> = {
  get global() { return tr('skills.scopeGlobal'); },
  get project() { return tr('skills.scopeProject'); },
};

const CONFIDENCE_TONES: Record<AmSkillConfidence, { color: string; border: string; background: string }> = {
  confirmed: { color: '#15803d', border: 'rgba(34,197,94,.45)', background: 'rgba(34,197,94,.12)' },
  expected: { color: '#b45309', border: 'rgba(245,158,11,.50)', background: 'rgba(245,158,11,.12)' },
  'scan-only': { color: '#6b7280', border: 'rgba(128,128,128,.34)', background: 'transparent' },
};


/** Inline until the shared stylesheet owns the menu tags (rebase TODO: move into theme.ts). */
export function skillTagStyle(confidence: AmSkillConfidence): Record<string, string> {
  const tone = CONFIDENCE_TONES[confidence] || CONFIDENCE_TONES['scan-only'];
  return {
    marginLeft: '6px',
    padding: '0 5px',
    borderRadius: '999px',
    border: `0.5px solid ${tone.border}`,
    background: tone.background,
    color: tone.color,
    fontSize: 'var(--am-text-xs)',
    fontWeight: '600',
    lineHeight: '16px',
    flex: 'none',
  };
}


export const SKILL_SCOPE_STYLE: Record<string, string> = {
  marginLeft: '4px',
  fontSize: 'var(--am-text-xs)',
  color: 'var(--dsw-alias-label-tertiary,#6b7280)',
  flex: 'none',
};

const STATUS_ROW_STYLE: Record<string, string> = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
};

const REFRESH_STYLE: Record<string, string> = {
  marginLeft: 'auto',
  fontSize: 'var(--am-text-xs)',
};


/**
 * One status line above the command list. The catalog has three distinct states and only the
 * unknown one is actionable:
 *  - updatedAt === null           -> 未采集 (offer 刷新)
 *  - advertisesCommands === false -> 该 CLI 不通告 ... (never confirmable)
 *  - advertisesCommands, no skills-> 已确认：当前无可用 Skill (a real answer, not a gap)
 */
export function skillCatalogStatusNode(adapterId: string, cwd: string): AmNode {
  const entry = readSkillCatalog(adapterId, cwd);
  if (!entry) return null;
  const count = Array.isArray(entry.skills) ? entry.skills.length : 0;
  if (entry.updatedAt === null) {
    return h(
      'div',
      { className: 'am-pop-empty', style: STATUS_ROW_STYLE },
      h('span', null, tr('skills.catalogNotCollected')),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          style: REFRESH_STYLE,
          onClick: () => void refreshSkillCatalog(adapterId, cwd),
        },
        tr('common.refresh'),
      ),
    );
  }
  if (entry.advertisesCommands === false) {
    return h(
      'div',
      { className: 'am-pop-empty', style: STATUS_ROW_STYLE },
      tr('skills.catalogScanOnly', { count }),
    );
  }
  if (count === 0) {
    return h('div', { className: 'am-pop-empty', style: STATUS_ROW_STYLE }, tr('skills.catalogConfirmedEmpty'));
  }
  return null;
}
