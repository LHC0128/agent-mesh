/**
 * Panel copy: tr(key, params) over the zh/en dictionaries in ./zh and ./en.
 *
 * Language source, read on every call so the next render always shows the current choice:
 *   1. the host locale service (`ctx.locale.getLocale().active`, DSH dsh-client-locale);
 *   2. a probe key registered in the host namespace (hosts that only expose bind());
 *   3. in a browser: `<html lang>`, then `navigator.language`;
 *   4. zh.
 * Any non-Chinese language maps to en (the host's own fallback chain also ends at en).
 * Placeholders are named (`{name}`); the parameter object is type-checked against the zh template.
 */
import { appCtx } from '../host.js';
import type { DictShape, UiLang } from './types.js';
import { en } from './en/index.js';
import { zh } from './zh/index.js';

export type { UiLang } from './types.js';

/** Host locale namespace for the few labels the host itself renders (nav, settings section). */
export const NS = 'agentMesh';

/** Key registered in the host namespace whose value is the language id of that dictionary. */
export const LANG_PROBE_KEY = '__agentMeshLang';

type Messages = typeof zh;
type Domain = keyof Messages & string;

/** Every translatable key, `domain.name`. */
export type MsgKey = { [D in Domain]: `${D}.${keyof Messages[D] & string}` }[Domain];

type TemplateOf<K extends MsgKey> = K extends `${infer D}.${infer N}`
  ? D extends Domain
    ? N extends keyof Messages[D]
      ? Messages[D][N]
      : never
    : never
  : never;

type PlaceholdersOf<S> = S extends `${string}{${infer P}}${infer Rest}` ? P | PlaceholdersOf<Rest> : never;

/** A placeholder value is stringified exactly like a template-literal substitution would be. */
export type MsgParamValue = string | number | boolean | null | undefined;

/** Named parameters a key's template requires. */
export type MsgParams<K extends MsgKey> = Record<PlaceholdersOf<TemplateOf<K>>, MsgParamValue>;

/** Keys whose template has no placeholder: safe to store in lookup tables and translate later. */
export type PlainMsgKey = { [K in MsgKey]: [PlaceholdersOf<TemplateOf<K>>] extends [never] ? K : never }[MsgKey];

type ParamArgs<K extends MsgKey> = [PlaceholdersOf<TemplateOf<K>>] extends [never] ? [] : [params: MsgParams<K>];

type Table = Readonly<Record<string, Readonly<Record<string, string>>>>;

const DICTIONARIES: Readonly<Record<UiLang, DictShape<Messages>>> = { zh, en };

function tableFor(lang: UiLang): Table {
  return DICTIONARIES[lang];
}

/** Maps any BCP 47-ish tag onto a shipped language; empty/unknown input yields null. */
export function normalizeLang(value: unknown): UiLang | null {
  if (typeof value !== 'string') return null;
  const tag = value.trim().toLowerCase();
  if (!tag) return null;
  return tag === 'zh' || tag.startsWith('zh-') || tag.startsWith('zh_') ? 'zh' : 'en';
}

function hostLang(): UiLang | null {
  const locale = appCtx?.locale;
  if (!locale) return null;
  try {
    const snapshot = typeof locale.getLocale === 'function' ? locale.getLocale() : null;
    const active = normalizeLang(snapshot?.active);
    if (active) return active;
    if (typeof locale.bind !== 'function') return null;
    const probed = locale.bind(NS)(LANG_PROBE_KEY);
    return probed === LANG_PROBE_KEY ? null : normalizeLang(probed);
  } catch (error) {
    console.warn('[agent-mesh] host locale lookup failed; falling back to the document language:', error);
    return null;
  }
}

function documentLang(): UiLang | null {
  // Only a real browser page: node (tests, tooling) also has `navigator`, but no document.
  if (typeof document === 'undefined') return null;
  const fromDocument = normalizeLang(document.documentElement?.lang);
  if (fromDocument) return fromDocument;
  return typeof navigator === 'undefined' ? null : normalizeLang(navigator.language);
}

/** The language the panel renders in right now. */
export function currentLang(): UiLang {
  return hostLang() ?? documentLang() ?? 'zh';
}

/** BCP 47 tag for Intl formatting in the current language. */
export function intlLocale(): string {
  return currentLang() === 'zh' ? 'zh-CN' : 'en-US';
}

function interpolate(template: string, params: Readonly<Record<string, MsgParamValue>> | undefined): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

/** Raw template of a key in a language (tests and tooling; components use tr()). */
export function templateFor(lang: UiLang, key: string): string | undefined {
  const dot = key.indexOf('.');
  if (dot <= 0) return undefined;
  return tableFor(lang)[key.slice(0, dot)]?.[key.slice(dot + 1)];
}

/** Translates a key into the current language, filling `{name}` placeholders from params. */
export function tr<K extends MsgKey>(key: K, ...args: ParamArgs<K>): string {
  const params: Readonly<Record<string, MsgParamValue>> | undefined = args[0];
  const template = templateFor(currentLang(), key) ?? templateFor('zh', key) ?? key;
  return interpolate(template, params);
}

/** Dictionaries the host registers under NS: its own labels plus the language probe. */
export function hostDictionaries(): { zh: Record<string, string>; en: Record<string, string> } {
  return {
    zh: { ...zh.host, [LANG_PROBE_KEY]: 'zh' },
    en: { ...en.host, [LANG_PROBE_KEY]: 'en' },
  };
}

/** Every dictionary, for key-parity and placeholder tests. */
export const dictionaries: Readonly<Record<UiLang, Table>> = { zh: tableFor('zh'), en: tableFor('en') };
