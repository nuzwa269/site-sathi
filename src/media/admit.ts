import { inspect, type Kind, type RejectReason, MIME, containsVideo } from './scan';
import { sha256 } from '../core/hash';

/** Prepared, verified content. The only shape the storage layer accepts as an attachment. */
export interface Admitted { digest: string; bytes: Uint8Array; mime: string; kind: Kind; size: number; image: boolean; ext: string; name: string; stillOnly: boolean; width?: number; height?: number }
export interface Rejected { name: string; reason: RejectReason }
export interface Admission { admitted: Admitted[]; /** kept in memory for the explicit temporary session only */ videos: File[]; rejected: Rejected[] }

export interface StillCodec {
  /** decode fully; throws when the content is not a readable still image */
  size(blob: Blob): Promise<{ width: number; height: number }>;
  toJpeg(blob: Blob): Promise<Uint8Array>;
}
export const MAX_FILE = 200 * 1024 * 1024;

async function finish(bytes: Uint8Array, kind: Kind, name: string, stillOnly: boolean, codec?: StillCodec): Promise<Admitted> {
  const r = inspect(bytes);
  if (!r.ok || r.kind !== kind) throw new Error('corrupt');
  let dim: { width: number; height: number } | undefined;
  if (r.image && codec) dim = await codec.size(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: r.mime }));
  return { digest: `sha_${await sha256(bytes)}`, bytes, mime: MIME[kind], kind, size: bytes.length, image: r.image, ext: r.ext, name, stillOnly, ...dim };
}

/** One policy for every entry point. Mixed selections are separated here, before anything is written. */
export async function admitFiles(files: Iterable<File>, codec?: StillCodec): Promise<Admission> {
  const out: Admission = { admitted: [], videos: [], rejected: [] };
  for (const f of files) {
    if (f.size > MAX_FILE) {
      // Too large to hold for inspection. A video may still be previewed; anything else is refused.
      const head = new Uint8Array(await f.slice(0, 4096).arrayBuffer());
      const h = inspect(head);
      if (!h.ok && h.reason === 'video') out.videos.push(f); else out.rejected.push({ name: f.name, reason: 'corrupt' });
      continue;
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const r = inspect(bytes);
    try {
      if (r.ok) out.admitted.push(await finish(bytes, r.kind, f.name, false, codec));
      else if (r.reason === 'video') out.videos.push(f);
      else if (r.still) out.admitted.push(await finish(r.still.bytes, r.still.kind, f.name, true, codec));
      else if (r.reason === 'needsConversion' && codec) out.admitted.push(await finish(await codec.toJpeg(f), 'jpeg', f.name.replace(/\.\w+$/, '.jpg'), true, codec));
      else out.rejected.push({ name: f.name, reason: r.reason });
    } catch { out.rejected.push({ name: f.name, reason: r.ok || !('reason' in r) ? 'corrupt' : r.reason }); }
  }
  return out;
}

/** Second gate, run by the storage engine on the exact bytes about to be written. */
export function assertStorable(bytes: Uint8Array): { mime: string; kind: Kind } {
  const r = inspect(bytes);
  if (!r.ok || containsVideo(bytes)) throw new Error(`MediaRefused:${r.ok ? 'video' : r.reason}`);
  return { mime: r.mime, kind: r.kind };
}
