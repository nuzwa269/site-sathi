import type { Lang } from '../core/schema';
/** One description of a printable document. The screen preview, PDF, CSV and XLSX are all made from it. */
export interface Col { label: string; align?: 'start' | 'end' | 'center'; w: number; num?: boolean }
export type Block =
  | { t: 'h'; text: string } | { t: 'p'; text: string; muted?: boolean } | { t: 'banner'; text: string } | { t: 'kv'; rows: [string, string][] }
  | { t: 'table'; name: string; cols: Col[]; rows: string[][]; foot?: [string, string][] }
  | { t: 'img'; bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; width: number; height: number; caption?: string; maxH?: number }
  | { t: 'imgs'; items: { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; width: number; height: number; caption: string }[] }
  | { t: 'svg'; w: number; h: number; rects: { x: number; y: number; w: number; h: number; label: string; fill: boolean }[]; caption: string }
  | { t: 'sign'; labels: string[] };
export interface Doc { title: string; lang: Lang; subtitle?: string; head: string[]; logo?: { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; width: number; height: number }; blocks: Block[]; foot: string; page: (n: number, of: number) => string; landscape?: boolean }
export const docText = (d: Doc): string => [d.title, d.subtitle ?? '', ...d.head, d.foot, ...d.blocks.flatMap((b) => (b.t === 'h' || b.t === 'p' || b.t === 'banner' ? [b.text] : b.t === 'kv' ? b.rows.flat() : b.t === 'table' ? [...b.cols.map((c) => c.label), ...b.rows.flat(), ...(b.foot ?? []).flat()] : b.t === 'sign' ? b.labels : b.t === 'img' ? [b.caption ?? ''] : b.t === 'imgs' ? b.items.map((i) => i.caption) : b.t === 'svg' ? [b.caption, ...b.rects.map((r) => r.label)] : []))].join('\n');
