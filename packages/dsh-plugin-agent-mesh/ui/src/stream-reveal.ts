/**
 * Paced reveal for streamed assistant text.
 *
 * The transport delivers model tokens in bursts: an adapter may hand over one character at a
 * time, a whole line, or a paragraph after a pause, and the SSE broadcaster coalesces whatever
 * arrives inside one 16 ms window. Painting each burst the moment it lands is what reads as
 * streaming jitter: long silences, then a sudden wall of text.
 *
 * This module keeps the received text as the target and reveals it on a time-based clock with a
 * smoothed velocity. A burst is spread over the following frames instead of appearing at once,
 * and when the transport pauses the tail of the queue keeps the cursor moving. Revealing never
 * runs ahead of what actually arrived, and it always stops on a grapheme boundary so an emoji or
 * a combining mark is never split across two frames.
 */

/** The smallest animation unit; only the numbers that matter for the feel are configurable. */
export interface AmRevealModel {
  /** Everything received from the transport so far. */
  target: string;
  /** How many code units are on screen (always a grapheme boundary). */
  shown: number;
  /** Smoothed reveal speed in code units per second. */
  velocity: number;
  /** Fractional code units that did not fit into the previous frame. */
  carry: number;
  /** Timestamp of the previous animation frame; 0 before the first one. */
  lastTickAt: number;
}

export interface AmRevealOptions {
  /** A full backlog is drained over roughly this window. */
  catchupMs?: number;
  /** How fast the displayed velocity may follow a new target velocity. */
  velocityTauMs?: number;
  minCps?: number;
  maxCps?: number;
  /** Bursts larger than burstBacklog may drain faster than maxCps. */
  burstBacklog?: number;
  burstCps?: number;
  /** A dump this large is painted at once: typing it out would only add latency. */
  snapBacklog?: number;
  /** Long tabs/pauses must not turn into one giant jump. */
  maxFrameMs?: number;
  /** Reveal everything immediately, for reduced-motion users. */
  reducedMotion?: boolean;
}

interface ResolvedRevealOptions {
  catchupMs: number;
  velocityTauMs: number;
  minCps: number;
  maxCps: number;
  burstBacklog: number;
  burstCps: number;
  snapBacklog: number;
  maxFrameMs: number;
  reducedMotion: boolean;
}

const DEFAULT_OPTIONS: ResolvedRevealOptions = {
  catchupMs: 180,
  velocityTauMs: 90,
  minCps: 26,
  maxCps: 260,
  burstBacklog: 60,
  burstCps: 520,
  snapBacklog: 1200,
  maxFrameMs: 64,
  reducedMotion: false,
};

/** One frame at a 60 Hz display, used for the very first tick and for manual test ticks. */
const FIRST_FRAME_MS = 1000 / 60;

const EXTENDING_MARK = /\p{M}/u;
const REGIONAL_INDICATOR_START = 0x1f1e6;
const REGIONAL_INDICATOR_END = 0x1f1ff;
const ZWJ = 0x200d;


function codePointSize(cp: number): number {
  return cp > 0xffff ? 2 : 1;
}


function isRegionalIndicator(cp: number): boolean {
  return cp >= REGIONAL_INDICATOR_START && cp <= REGIONAL_INDICATOR_END;
}


function isExtendingCodePoint(cp: number): boolean {
  // Emoji skin tones, tag sequences (subdivision flags) and the variation selectors join the
  // preceding glyph; marks (Mn/Mc/Me) cover accents, keycaps and everything else.
  if (cp === ZWJ) return true;
  if (cp >= 0x1f3fb && cp <= 0x1f3ff) return true;
  if (cp >= 0xe0020 && cp <= 0xe007f) return true;
  return EXTENDING_MARK.test(String.fromCodePoint(cp));
}


/** The code point ending at `index`, reading a full surrogate pair when one is present. */
function codePointBefore(text: string, index: number): number {
  const low = text.charCodeAt(index - 1);
  if (low >= 0xdc00 && low <= 0xdfff && index >= 2) {
    const high = text.charCodeAt(index - 2);
    if (high >= 0xd800 && high <= 0xdbff) {
      return (high - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000;
    }
  }
  return low;
}


/** How many regional indicators end exactly at `index`; an odd count means a flag needs its pair. */
function regionalIndicatorsBefore(text: string, index: number): number {
  let count = 0;
  let cursor = index;
  while (cursor >= 2) {
    const pairStart = text.charCodeAt(cursor - 2);
    const pairEnd = text.charCodeAt(cursor - 1);
    if (pairStart < 0xd800 || pairStart > 0xdbff || pairEnd < 0xdc00 || pairEnd > 0xdfff) break;
    const cp = (pairStart - 0xd800) * 0x400 + (pairEnd - 0xdc00) + 0x10000;
    if (!isRegionalIndicator(cp)) break;
    count += 1;
    cursor -= 2;
  }
  return count;
}


/**
 * Moves `index` forward to the next grapheme boundary: never between a surrogate pair, never
 * between a base character and the marks/ZWJ sequence that belongs to it, and never inside a
 * regional-indicator flag. Indices that are already safe are returned unchanged.
 */
export function safeRevealIndex(text: string, index: number): number {
  const limit = text.length;
  let cursor = Math.max(0, Math.min(index, limit));
  while (cursor > 0 && cursor < limit) {
    const previousCode = text.charCodeAt(cursor - 1);
    if (previousCode >= 0xd800 && previousCode <= 0xdbff) {
      cursor += 1;
      continue;
    }
    const nextCodePoint = text.codePointAt(cursor);
    if (nextCodePoint === undefined) break;
    if (previousCode === ZWJ) {
      cursor += codePointSize(nextCodePoint);
      continue;
    }
    if (isExtendingCodePoint(nextCodePoint)) {
      cursor += codePointSize(nextCodePoint);
      continue;
    }
    const previousCodePoint = codePointBefore(text, cursor);
    if (
      isRegionalIndicator(previousCodePoint) &&
      isRegionalIndicator(nextCodePoint) &&
      regionalIndicatorsBefore(text, cursor) % 2 === 1
    ) {
      cursor += codePointSize(nextCodePoint);
      continue;
    }
    break;
  }
  return cursor;
}


function resolveOptions(options?: AmRevealOptions): ResolvedRevealOptions {
  if (!options) return DEFAULT_OPTIONS;
  return {
    catchupMs: options.catchupMs ?? DEFAULT_OPTIONS.catchupMs,
    velocityTauMs: options.velocityTauMs ?? DEFAULT_OPTIONS.velocityTauMs,
    minCps: options.minCps ?? DEFAULT_OPTIONS.minCps,
    maxCps: options.maxCps ?? DEFAULT_OPTIONS.maxCps,
    burstBacklog: options.burstBacklog ?? DEFAULT_OPTIONS.burstBacklog,
    burstCps: options.burstCps ?? DEFAULT_OPTIONS.burstCps,
    snapBacklog: options.snapBacklog ?? DEFAULT_OPTIONS.snapBacklog,
    maxFrameMs: options.maxFrameMs ?? DEFAULT_OPTIONS.maxFrameMs,
    reducedMotion: options.reducedMotion ?? DEFAULT_OPTIONS.reducedMotion,
  };
}


/** A settled model: everything in `text` is already on screen. */
export function createRevealModel(text = ''): AmRevealModel {
  const target = String(text ?? '');
  return { target, shown: target.length, velocity: 0, carry: 0, lastTickAt: 0 };
}


/**
 * Registers the newest authoritative text. Append-only growth keeps the current position; a
 * replacement (a restored transcript or a retried answer) settles immediately instead of
 * replaying content that was already visible.
 */
export function revealPush(model: AmRevealModel, text: string): void {
  const target = String(text ?? '');
  if (target === model.target) return;
  if (!target.startsWith(model.target)) {
    model.target = target;
    model.shown = target.length;
    model.velocity = 0;
    model.carry = 0;
    return;
  }
  model.target = target;
}


export function revealBacklog(model: AmRevealModel): number {
  return Math.max(0, model.target.length - model.shown);
}


export function revealText(model: AmRevealModel): string {
  return model.target.slice(0, model.shown);
}


/**
 * Advances the reveal for one animation frame and returns how many code units were added.
 *
 * The target velocity is proportional to what is queued (`backlog / catchupMs`), so a burst is
 * drained quickly enough to avoid lag while a small trailing chunk still glides instead of
 * snapping. The displayed velocity approaches it exponentially, which is what makes the motion
 * continuous: no frame starts or stops abruptly, and the last character of a burst eases out.
 */
export function revealAdvance(
  model: AmRevealModel,
  now: number,
  options?: AmRevealOptions,
): number {
  const resolved = resolveOptions(options);
  const backlog = revealBacklog(model);
  if (backlog === 0) {
    model.velocity = 0;
    model.carry = 0;
    model.lastTickAt = now;
    return 0;
  }
  const frameMs = model.lastTickAt === 0 ? FIRST_FRAME_MS : now - model.lastTickAt;
  model.lastTickAt = now;
  if (resolved.reducedMotion || backlog >= resolved.snapBacklog) {
    const reveal = model.target.length - model.shown;
    model.shown = model.target.length;
    model.velocity = 0;
    model.carry = 0;
    return reveal;
  }
  const dt = Math.max(0, Math.min(frameMs, resolved.maxFrameMs));
  if (dt <= 0) return 0;
  const backlogPerSecond = (backlog / resolved.catchupMs) * 1000;
  const ceiling = backlog >= resolved.burstBacklog ? resolved.burstCps : resolved.maxCps;
  const targetVelocity = Math.max(resolved.minCps, Math.min(ceiling, backlogPerSecond));
  model.velocity += (targetVelocity - model.velocity) * (1 - Math.exp(-dt / resolved.velocityTauMs));
  model.carry += (model.velocity * dt) / 1000;
  const whole = Math.floor(model.carry);
  if (whole <= 0) {
    // A queued pair must never sit still while the cursor waits for the next fractional step:
    // one character per frame is the floor that keeps the line moving between irregular chunks.
    if (backlog >= 2) {
      model.carry = 0;
      const next = safeRevealIndex(model.target, model.shown + 1);
      const advanced = next - model.shown;
      model.shown = next;
      return advanced;
    }
    return 0;
  }
  model.carry -= whole;
  const next = safeRevealIndex(model.target, Math.min(model.target.length, model.shown + whole));
  const advanced = next - model.shown;
  model.shown = next;
  return advanced;
}


interface AmRevealEntry {
  model: AmRevealModel;
  subscribers: Set<() => void>;
}

const revealEntries = new Map<string, AmRevealEntry>();
let frameRequest: number | null = null;
let lastFrameNow = 0;

/** Settled entries are kept for cheap remounts; the oldest unwatched one is pruned past this cap. */
const MAX_REVEAL_ENTRIES = 256;


function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches === true
  );
}


function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true;
}


function entryFor(scope: string): AmRevealEntry {
  const existing = revealEntries.get(scope);
  if (existing) return existing;
  if (revealEntries.size >= MAX_REVEAL_ENTRIES) {
    for (const [key, entry] of revealEntries) {
      if (entry.subscribers.size > 0) continue;
      revealEntries.delete(key);
      if (revealEntries.size < MAX_REVEAL_ENTRIES) break;
    }
  }
  const created: AmRevealEntry = { model: createRevealModel(''), subscribers: new Set() };
  revealEntries.set(scope, created);
  return created;
}


function settle(entry: AmRevealEntry): void {
  entry.model.shown = entry.model.target.length;
  entry.model.velocity = 0;
  entry.model.carry = 0;
}


function hasWatchedBacklog(entry: AmRevealEntry): boolean {
  return entry.subscribers.size > 0 && revealBacklog(entry.model) > 0;
}


function scheduleRevealFrame(): void {
  if (frameRequest !== null) return;
  if (typeof requestAnimationFrame !== 'function') return;
  frameRequest = requestAnimationFrame((now) => {
    frameRequest = null;
    tickStreamReveal(now);
  });
}


/** Drives every watched stream for one frame; exported for tests and for the rAF loop. */
export function tickStreamReveal(now: number = Date.now()): void {
  // A tab that was hidden for a while must not replay minutes of backlog at once.
  const frameNow = now <= lastFrameNow ? lastFrameNow + FIRST_FRAME_MS : now;
  lastFrameNow = frameNow;
  for (const entry of revealEntries.values()) {
    if (!hasWatchedBacklog(entry)) continue;
    const advanced = revealAdvance(entry.model, frameNow, {
      reducedMotion: prefersReducedMotion(),
    });
    if (advanced === 0) continue;
    for (const listener of [...entry.subscribers]) listener();
  }
  if (typeof requestAnimationFrame === 'function') {
    for (const entry of revealEntries.values()) {
      if (hasWatchedBacklog(entry)) {
        scheduleRevealFrame();
        return;
      }
    }
  }
}


/** Feeds the newest authoritative text for a stream; subscribers receive progress next frame. */
export function pushStreamText(scope: string, text: string): void {
  if (!scope) return;
  const entry = entryFor(scope);
  const previous = entry.model.target;
  revealPush(entry.model, text);
  const replaced = !entry.model.target.startsWith(previous);
  if (replaced || entry.subscribers.size === 0 || prefersReducedMotion() || pageHidden()) {
    settle(entry);
    return;
  }
  if (revealBacklog(entry.model) >= DEFAULT_OPTIONS.snapBacklog) {
    settle(entry);
    return;
  }
  scheduleRevealFrame();
}


/** Makes the current authoritative text known without animating a backlog (mount/remount). */
export function seedStreamText(scope: string, text: string): void {
  if (!scope) return;
  const raw = String(text ?? '');
  const entry = entryFor(scope);
  if (raw === entry.model.target) return;
  if (!raw.startsWith(entry.model.target)) {
    entry.model = createRevealModel(raw);
    return;
  }
  entry.model.target = raw;
  if (entry.subscribers.size === 0) {
    settle(entry);
  } else if (hasWatchedBacklog(entry)) {
    scheduleRevealFrame();
  }
}


export function readStreamText(scope: string): string {
  const entry = revealEntries.get(scope);
  if (!entry) return '';
  return revealText(entry.model);
}


export function streamBacklog(scope: string): number {
  const entry = revealEntries.get(scope);
  return entry ? revealBacklog(entry.model) : 0;
}


/** Subscribes to per-frame progress of one stream; returning the pane closes the clock. */
export function subscribeStream(scope: string, listener: () => void): () => void {
  if (!scope) return () => undefined;
  const entry = entryFor(scope);
  entry.subscribers.add(listener);
  if (hasWatchedBacklog(entry)) scheduleRevealFrame();
  return () => {
    entry.subscribers.delete(listener);
    if (entry.subscribers.size === 0) {
      // Nobody watches: freeze the cursor at the text that already arrived so reopening the pane
      // shows it immediately instead of replaying a backlog. The entry is kept (bounded above)
      // because a quick remount, or StrictMode's subscribe/cleanup/subscribe, must never retype
      // text that is already on screen.
      settle(entry);
    }
  };
}


/** Test seam: drop every clock and subscription. */
export function resetStreamReveal(): void {
  revealEntries.clear();
  lastFrameNow = 0;
  if (frameRequest !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(frameRequest);
  }
  frameRequest = null;
}


/** One object for the client test surface; the named exports stay the real API. */
export const streamReveal = {
  create: createRevealModel,
  push: revealPush,
  advance: revealAdvance,
  text: revealText,
  backlog: revealBacklog,
  safeIndex: safeRevealIndex,
  tick: tickStreamReveal,
  pushText: pushStreamText,
  seed: seedStreamText,
  read: readStreamText,
  streamBacklog,
  subscribe: subscribeStream,
  reset: resetStreamReveal,
};
