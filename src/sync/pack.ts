/** The file that carries one device's records in Drive: a fixed first line, the SHA-256 of what follows, then gzipped JSON. A cut or changed file is recognised before anything in it is used. */
import { gunzipSync, gzipSync } from 'fflate';
import { contentHash, type Row, rowShapeOk, type Vec } from '../core/schema';
import { PREFIX, typeOfId } from '../core/id';
import { sha256 } from '../core/hash';

export const PACK_FORMAT = 1;
export type DeviceKind = 'phone' | 'computer';
/** Travels beside the records and is not one of them. */
export interface PackExtra { kind: DeviceKind; name: string; licence?: unknown }
export interface Pack { app: 'sitesathi'; format: number; schema: number; dev: string; seq: number; know: Vec; at: string; extra: PackExtra; rows: Row[] }
export class PackError extends Error { constructor(public code: 'damaged' | 'newer') { super(`Pack:${code}`); this.name = 'PackError'; } }
const MAGIC = 'SITESATHI1\n', HEAD = MAGIC.length + 65;

export async function writePack(p: Pack): Promise<Uint8Array> {
  const body = gzipSync(new TextEncoder().encode(JSON.stringify(p)), { level: 6 }), head = new TextEncoder().encode(`${MAGIC}${await sha256(body)}\n`), out = new Uint8Array(head.length + body.length);
  out.set(head); out.set(body, head.length); return out;
}
export async function readPack(b: Uint8Array, schema: number): Promise<Pack> {
  const head = new TextDecoder().decode(b.subarray(0, HEAD));
  if (!head.startsWith('SITESATHI')) throw new PackError('damaged');
  if (!head.startsWith(MAGIC)) throw new PackError('newer');
  const body = b.slice(HEAD); if ((await sha256(body)) !== head.slice(MAGIC.length, MAGIC.length + 64)) throw new PackError('damaged');
  let p: Pack; try { p = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(gunzipSync(body))) as Pack; } catch { throw new PackError('damaged'); }
  if (p.app !== 'sitesathi' || !Array.isArray(p.rows)) throw new PackError('damaged');
  if (p.format > PACK_FORMAT || p.schema > schema) throw new PackError('newer');
  if (!/^[0-9a-f]{12}$/.test(p.dev) || !Number.isSafeInteger(p.seq) || !p.know || typeof p.know !== 'object') throw new PackError('damaged');
  const ids = new Set<string>();
  for (const r of p.rows) { if (!rowShapeOk(r) || !(r.type in PREFIX) || typeOfId(r.id) !== r.type || ids.has(r.id) || !r.v || contentHash(r) !== r.h) throw new PackError('damaged'); ids.add(r.id); }
  return p;
}
