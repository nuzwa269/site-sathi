import type { Lang } from '../core/schema';
import { ur } from './ur';
export type Vars = Record<string, string | number>;
/** English text is the key, so English mode can never show anything untranslated. */
export function tr(lang: Lang, key: string, v?: Vars): string { let s = lang === 'ur' ? (ur[key] ?? key) : key; if (v) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m)); return s; }
