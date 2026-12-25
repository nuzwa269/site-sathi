import type { Client } from '../storage/client';
import type { AssetRow } from '../storage/driver';
import type { BootStatus, Marks } from '../storage/engine';
import { type DataMap, IMMUTABLE, type Row, SETTINGS_ID, contentHash, DEFAULT_SETTINGS, refsOf, type Settings, WITH_HISTORY, type Clip, type Project } from '../core/schema';
import { newId, type RecType } from '../core/id';
import { canonical } from '../core/hash';
import { normalize } from '../core/text';

const now = () => new Date().toISOString();
export class RuleError extends Error { constructor(public code: string, public info: Record<string, string | number> = {}) { super(code); this.name = 'RuleError'; } }

/** In-memory view of the active dataset. Reads are synchronous; writes go through one atomic commit and appear here only afterwards. */
export class Repo {
  rows = new Map<string, Row>(); #types = new Map<RecType, Map<string, Row>>(); #hay = new Map<string, string>(); #subs = new Set<() => void>(); #lists = new Map<string, unknown>();
  version = 0; marks: Marks = { changes: 0 }; datasetId = ''; status: BootStatus | null = null; pending = 0;
  constructor(public client: Client) {
    client.subscribe((e) => { if (e.t === 'changed') { this.#apply(e.rows, e.dels); this.marks = { ...this.marks, changes: e.changes }; this.#emit(); } else if (e.t === 'reset') void this.load(); });
  }
  async load() {
    const s = await this.client.snapshot();
    this.rows.clear(); this.#types.clear(); this.#hay.clear();
    this.#apply(s.rows, []); this.marks = s.marks; this.datasetId = s.datasetId; this.#emit();
  }
  #apply(rows: Row[], dels: string[]) {
    for (const r of rows) {
      const old = this.rows.get(r.id); if (old && old.rev > r.rev) continue;
      this.rows.set(r.id, r); let m = this.#types.get(r.type); if (!m) this.#types.set(r.type, (m = new Map())); m.set(r.id, r); this.#hay.delete(r.id);
    }
    for (const id of dels) { const r = this.rows.get(id); if (r) { this.rows.delete(id); this.#types.get(r.type)?.delete(id); this.#hay.delete(id); } }
  }
  #emit() { this.version++; this.#lists.clear(); for (const s of [...this.#subs]) s(); }
  subscribe = (f: () => void) => { this.#subs.add(f); return () => { this.#subs.delete(f); }; };
  getVersion = () => this.version;
  async refreshMarks() { this.marks = await this.client.marks(); this.#emit(); }

  get<T extends RecType>(type: T, id: string | undefined | null): Row<T> | undefined { const r = id ? this.rows.get(id) : undefined; return r && r.type === type ? (r as Row<T>) : undefined; }
  live<T extends RecType>(type: T, id: string | undefined | null): Row<T> | undefined { const r = this.get(type, id); return r && !r.deletedAt ? r : undefined; }
  /** Live records of a type. Stable between changes, so it is safe to use directly while rendering. */
  list<T extends RecType>(type: T, projectId?: string): Row<T>[] {
    const k = `${type}|${projectId ?? ''}`; let l = this.#lists.get(k) as Row<T>[] | undefined;
    if (!l) { l = [...(this.#types.get(type)?.values() ?? [])].filter((r) => !r.deletedAt && (!projectId || (r.d as { projectId?: string }).projectId === projectId)) as Row<T>[]; this.#lists.set(k, l); }
    return l;
  }
  trashed(): Row[] { return [...this.rows.values()].filter((r) => r.deletedAt); }
  get settings(): Settings { return { ...DEFAULT_SETTINGS, ...(this.rows.get(SETTINGS_ID)?.d as Settings | undefined) }; }
  /** Normalised search text. Never shown and never stored. */
  hay(r: Row): string {
    let h = this.#hay.get(r.id); if (h !== undefined) return h;
    const d = r.d as unknown as Record<string, unknown>; const parts: string[] = [];
    for (const k of ['title', 'name', 'text', 'number', 'site', 'sheet', 'item', 'label', 'description', 'category', 'fileName', 'finish', 'shade', 'color', 'note', 'notes', 'phone', 'email', 'address', 'brand', 'grade', 'remarks', 'reference', 'progress', 'work']) if (typeof d[k] === 'string') parts.push(d[k] as string);
    if (Array.isArray(d.tags)) parts.push(...(d.tags as string[]));
    h = normalize(parts.join(' \u0001 ')); this.#hay.set(r.id, h); return h;
  }
  matches(r: Row, q: string): boolean { if (!q) return true; const h = this.hay(r); return q.split(' ').every((w) => h.includes(w)); }
  tx() { return new Tx(this); }
  async asset(d: string) { return this.client.getAsset(d); }
  /** Unique local number, independent of the record id. */
  nextNumber(kind: 'P' | 'W' | 'Q'): string {
    const type: RecType = kind === 'P' ? 'project' : kind === 'W' ? 'order' : 'quote';
    const used = new Set([...(this.#types.get(type)?.values() ?? [])].map((r) => (r.d as { number: string }).number));
    let n = used.size + 1; let s: string; do s = `${kind}-${String(n++).padStart(3, '0')}`; while (used.has(s)); return s;
  }
  /** Everything that refers to a record, for the trash page and before a purge. */
  dependents(id: string): Row[] { const out: Row[] = []; for (const r of this.rows.values()) if (r.id !== id && r.type !== 'history' && r.type !== 'clash' && refsOf(r.d).has(id)) out.push(r); return out; }
}

export class Tx {
  #puts = new Map<string, { row: Row; expect: number }>(); #dels = new Set<string>(); #assets = new Map<string, AssetRow>(); #before = new Map<string, Row>();
  constructor(private repo: Repo) {}
  get size() { return this.#puts.size + this.#dels.size; }
  #cur(id: string): Row | undefined { return this.#puts.get(id)?.row ?? (this.#dels.has(id) ? undefined : this.repo.rows.get(id)); }
  read<T extends RecType>(type: T, id: string): Row<T> { const r = this.#cur(id); if (!r || r.type !== type) throw new RuleError('missingRecord'); return r as Row<T>; }
  create<T extends RecType>(type: T, d: DataMap[T], id: string = newId(type)): Row<T> {
    const t = now(); const r = { id, type, rev: 1, createdAt: t, updatedAt: t, deletedAt: null, h: '', lin: [], d: clean(d) } as Row<T>; r.h = contentHash(r);
    this.#puts.set(id, { row: r, expect: 0 }); return r;
  }
  /** `base` is the revision the operator was looking at. A newer stored revision makes the commit fail instead of overwriting. */
  update<T extends RecType>(type: T, id: string, patch: Partial<DataMap[T]>, base?: number): Row<T> {
    const cur = this.read(type, id); const d = clean({ ...cur.d, ...patch }) as DataMap[T];
    const lock = IMMUTABLE[type];
    if (lock) for (const k of Object.keys(patch)) if (!lock.includes(k) && canonical((cur.d as never)[k]) !== canonical((d as never)[k])) throw new RuleError('immutable');
    if (canonical(d) === canonical(cur.d) && base === undefined) return cur;
    if (WITH_HISTORY.has(type) && !this.#puts.has(id)) { const p = (cur.d as { projectId?: string }).projectId ?? (type === 'project' ? id : undefined); this.create('history', { targetId: id, ...(p ? { projectId: p } : {}), ofRev: cur.rev, at: cur.updatedAt, data: strip(cur.d) }); }
    return this.#next(cur, { d }, base) as Row<T>;
  }
  #next(cur: Row, p: Partial<Row>, base?: number): Row {
    const had = this.#puts.get(cur.id), orig = this.repo.rows.get(cur.id);
    const n: Row = { ...cur, ...p, updatedAt: now() };
    if (had) { n.rev = had.row.rev; } else { this.#before.set(cur.id, cur); n.rev = cur.rev + 1; n.lin = [...cur.lin, cur.h].slice(-60); }
    n.h = contentHash(n); this.#puts.set(cur.id, { row: n, expect: had ? had.expect : (base ?? orig?.rev ?? 0) }); return n;
  }
  trash(id: string) { const r = this.#cur(id); if (!r || r.deletedAt) return; if (r.type === 'clip' && (r.d as Clip).protected) throw new RuleError('protected'); this.#next(r, { deletedAt: now() }); }
  restore(id: string) { const r = this.#cur(id); if (r?.deletedAt) this.#next(r, { deletedAt: null }); }
  /** Permanent removal. A small marker without content stays, so a later merge asks instead of bringing it back. */
  purge(id: string) {
    const r = this.#cur(id); if (!r) return; if (r.type === 'clip' && (r.d as Clip).protected) throw new RuleError('protected');
    const p = (r.d as { projectId?: string }).projectId;
    for (const h of this.repo.rows.values()) if ((h.type === 'history' || h.type === 'clash') && (h.d as { targetId: string }).targetId === id) { this.#puts.delete(h.id); this.#dels.add(h.id); }
    this.#puts.delete(id); this.#dels.add(id);
    const tomb = this.create('tomb', { of: id, ofType: r.type, ...(p && this.repo.rows.has(p) && !this.#dels.has(p) ? { projectId: p } : {}) }); tomb.v = r.v;
  }
  remove(id: string) { this.purge(id); }
  asset(a: { digest: string; mime: string; bytes: Uint8Array }) { this.#assets.set(a.digest, { digest: a.digest, mime: a.mime, bytes: a.bytes }); return a.digest; }
  /** Puts back the version of a record that was kept when both devices had changed it. It was valid when it was made, so the rules for editing do not apply. */
  adopt(id: string, d: unknown, deleted: boolean) { const r = this.#cur(id); if (r) this.#next(r, { d: clean(d) as Row['d'], deletedAt: deleted ? (r.deletedAt ?? now()) : null }); }
  settings(patch: Partial<Settings>) { const cur = this.#cur(SETTINGS_ID) as Row<'settings'>; return this.#next(cur, { d: clean({ ...DEFAULT_SETTINGS, ...cur.d, ...patch }) }); }
  /** Returns an undo function that puts the previous content back as new revisions, if nothing changed since. */
  async commit(): Promise<() => Promise<void>> {
    if (!this.size && !this.#assets.size) return async () => {};
    const puts = [...this.#puts.values()], cid = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36)).join('');
    this.repo.pending++;
    try { await this.repo.client.commit({ puts, dels: [...this.#dels], assets: [...this.#assets.values()] }, cid); } finally { this.repo.pending--; }
    const before = this.#before, made = puts.filter((p) => p.expect === 0 && !['history', 'tomb'].includes(p.row.type)).map((p) => p.row);
    return async () => {
      const t = new Tx(this.repo);
      for (const [id, old] of before) { const c = this.repo.rows.get(id); if (!c || c.rev !== old.rev + 1) throw new RuleError('changedSince'); t.#next(c, { d: old.d, deletedAt: old.deletedAt }); }
      for (const m of made) { const c = this.repo.rows.get(m.id); if (c && !c.deletedAt) t.#next(c, { deletedAt: now() }); }
      await t.commit();
    };
  }
}
/** Drops undefined values and gives the store its own copy. */
export function clean<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }
/** History keeps text and references of the earlier version. */
const strip = (d: unknown) => clean(d);
export const projectName = (p: Row<'project'>) => `${p.d.number} ${p.d.title}`;
export const isOverdue = (due: string | undefined, today: string) => !!due && due < today;
export type { Project };
