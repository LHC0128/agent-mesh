/**
 * Dictionary typing: zh is the source of truth, every other language is DictShape<typeof zh>.
 * A key missing from (or extra in) a translation is therefore a compile error, not a runtime blank.
 */

/** Same nesting and keys as T, but every leaf is a plain string (translations differ in wording). */
export type DictShape<T> = { readonly [K in keyof T]: T[K] extends string ? string : DictShape<T[K]> };

/** Languages the panel ships complete copy for. */
export type UiLang = 'zh' | 'en';
