/** Search normalisation. Applied to the index only: stored text is never altered. */
export function normalize(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[يىئ]/g, 'ی').replace(/ك/g, 'ک').replace(/[ةۃهۀ]/g, 'ہ').replace(/ھ/g, 'ہ').replace(/[أإآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ۓ/g, 'ے')
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}
export type Script = 'latin' | 'arabic' | 'other';
/** First strong direction, for per-field dir attributes. */
export function textDir(s: string): 'rtl' | 'ltr' | 'auto' {
  const m = /[\p{L}]/u.exec(s);
  if (!m) return 'auto';
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(m[0]) ? 'rtl' : 'ltr';
}
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
