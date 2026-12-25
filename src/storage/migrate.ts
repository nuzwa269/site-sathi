import { type Row, SCHEMA_VERSION } from '../core/schema';
import { contentHash } from '../core/schema';
/** Step n turns schema n into n+1. Steps work on copies; the original store is kept until the result validates. */
export type Migration = (r: Row) => Row | null;
export const MIGRATIONS: Record<number, Migration> = {};
export function migrateRows(rows: Row[], from: number, to = SCHEMA_VERSION, steps = MIGRATIONS): Row[] {
  if (from === to) return rows;
  if (from > to) throw new Error('NewerSchema');
  let out = rows;
  for (let v = from; v < to; v++) {
    const step = steps[v];
    if (!step) throw new Error(`NoMigration:${v}`);
    out = out.flatMap((r) => { const n = step(structuredClone(r)); return n ? [{ ...n, h: contentHash(n) }] : []; });
  }
  return out;
}
