import { FORMAT_VERSION, type Row, SCHEMA_VERSION, STAFF_SCHEMA } from '../core/schema';
import { sha256 } from '../core/hash';
import { assertStorable } from '../media/admit';
import { assetsOf, projectRows } from './scope';
import { validateRows } from './validate';
import { BackupError, StrictZip, ZipWriter } from './zip';
import { migrateRows } from '../storage/migrate';

export interface Manifest {
  format: 'sitesathi' | 'buildpocket'; formatVersion: number; schemaVersion: number; scope: 'full' | 'project'; projectId?: string; datasetId: string; revision: number; createdAt: string;
  counts: Record<string, number>; trash: number; assets: number; assetBytes: number; external: string[]; entries: { name: string; bytes: number; sha256: string; mime?: string }[];
}
export type Scope = { kind: 'full' } | { kind: 'project'; projectId: string };
export interface ExportSource { rows: Row[]; getAsset(d: string): Promise<{ bytes: Uint8Array; mime: string } | null>; datasetId: string; revision: number; external?: string[] }
export type Progress = (done: number, total: number) => void;
/** BuildPocket, the app this one grew from, writes the same kind of file. Its files can be opened here; ours are marked with our own name. */
const FORMATS = new Set(['sitesathi', 'buildpocket']);
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
export const MIME_FILE = 'application/zip';
const NAMES = /^(?:manifest\.json|settings\.json|records\/\d{5}\.jsonl|assets\/[0-9a-f]{64})$/;
const countBy = (rows: Row[]) => { const c: Record<string, number> = {}; for (const r of rows) c[r.type] = (c[r.type] ?? 0) + 1; return c; };
const STAFF = new Set(['employee', 'attendance', 'wagePay']); const staffed = (r: Row) => STAFF.has(r.type) || (r.type === 'tomb' && STAFF.has((r.d as { ofType: string }).ofType));
const abortable = (s?: AbortSignal) => { if (s?.aborted) throw new BackupError('cancelled'); };

export async function writeBackup(src: ExportSource, scope: Scope, opt: { now?: Date; progress?: Progress; signal?: AbortSignal } = {}): Promise<{ blob: Blob; manifest: Manifest }> {
  const picked = scope.kind === 'full' ? { rows: src.rows, external: src.external ?? [] } : projectRows(src.rows, scope.projectId);
  const rows = picked.rows.filter((r) => r.type !== 'settings').sort((a, b) => (a.id < b.id ? -1 : 1));
  const settings = scope.kind === 'full' ? src.rows.find((r) => r.type === 'settings') : undefined;
  const digests = [...assetsOf(settings ? [...rows, settings] : rows)].sort();
  const z = new ZipWriter(); const mimes = new Map<string, string>();
  const total = digests.length + 2; let bytes = 0, done = 0;
  for (let i = 0, k = 1; i < rows.length || k === 1; i += 2000, k++) { abortable(opt.signal); await z.add(`records/${String(k).padStart(5, '0')}.jsonl`, new TextEncoder().encode(rows.slice(i, i + 2000).map((r) => JSON.stringify(r)).join('\n')), true); }
  if (settings) await z.add('settings.json', enc(settings), true);
  opt.progress?.(++done, total);
  for (const d of digests) {
    abortable(opt.signal);
    const a = await src.getAsset(d);
    if (!a) throw new BackupError('missingAsset', d);
    const name = `assets/${d.slice(4)}`;
    await z.add(name, a.bytes, false); mimes.set(name, a.mime); bytes += a.bytes.length; opt.progress?.(++done, total);
  }
  const all = settings ? [...rows, settings] : rows;
  const manifest: Manifest = {
    format: 'sitesathi', formatVersion: FORMAT_VERSION, schemaVersion: all.some(staffed) ? STAFF_SCHEMA : SCHEMA_VERSION, scope: scope.kind, ...(scope.kind === 'project' ? { projectId: scope.projectId } : {}), datasetId: src.datasetId, revision: src.revision,
    createdAt: (opt.now ?? new Date()).toISOString(), counts: countBy(all), trash: all.filter((r) => r.deletedAt).length, assets: digests.length, assetBytes: bytes, external: picked.external,
    entries: z.entries.map((e) => (mimes.has(e.name) ? { ...e, mime: mimes.get(e.name)! } : { ...e })),
  };
  await z.add('manifest.json', enc(manifest), true);
  opt.progress?.(total, total);
  return { blob: z.finish(MIME_FILE), manifest };
}

export interface OpenedBackup { manifest: Manifest; rows: Row[]; assets: { digest: string; mime: string; bytes: number }[]; readAsset(d: string): Promise<Uint8Array> }
/** Full verification by reading the file back. Nothing is written anywhere until this has finished. */
export async function openBackup(blob: Blob, opt: { progress?: Progress; signal?: AbortSignal } = {}): Promise<OpenedBackup> {
  const zip = await StrictZip.open(blob, NAMES);
  let m: Manifest;
  try { m = JSON.parse(new TextDecoder().decode(await zip.read('manifest.json'))) as Manifest; } catch (e) { throw e instanceof BackupError ? e : new BackupError('damaged', 'manifest'); }
  if (!FORMATS.has(m.format) || !Array.isArray(m.entries) || (m.scope !== 'full' && m.scope !== 'project')) throw new BackupError('notBackup');
  if (m.formatVersion > FORMAT_VERSION || m.schemaVersion > STAFF_SCHEMA) throw new BackupError('newerVersion');
  if (!(m.schemaVersion >= 1) || typeof m.datasetId !== 'string') throw new BackupError('unsupportedSchema');
  const listed = new Map(m.entries.map((e) => [e.name, e]));
  if (listed.size !== m.entries.length || listed.size + 1 !== zip.entries.size) throw new BackupError('unexpectedPayload');
  for (const n of zip.entries.keys()) if (n !== 'manifest.json' && !listed.has(n)) throw new BackupError('unexpectedPayload', n);
  const rows: Row[] = [], assets: OpenedBackup['assets'] = [];
  let i = 0;
  for (const e of m.entries) {
    abortable(opt.signal);
    const b = await zip.read(e.name);
    if (b.length !== e.bytes || (await sha256(b)) !== e.sha256) throw new BackupError('digest', e.name);
    if (e.name.startsWith('assets/')) {
      if (e.sha256 !== e.name.slice(7)) throw new BackupError('digest', e.name);
      let mime: string;
      try { mime = assertStorable(b).mime; } catch { throw new BackupError('refusedMedia'); }
      if (mime !== e.mime) throw new BackupError('mimeMismatch');
      assets.push({ digest: `sha_${e.sha256}`, mime, bytes: b.length });
    } else {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(b);
      try { if (e.name === 'settings.json') rows.push(JSON.parse(text) as Row); else for (const l of text.split('\n')) if (l) rows.push(JSON.parse(l) as Row); } catch { throw new BackupError('damaged', e.name); }
    }
    opt.progress?.(++i, m.entries.length);
  }
  const migrated = migrateRows(rows, Math.min(m.schemaVersion, SCHEMA_VERSION));
  const counts = countBy(rows);
  if (rows.some((r) => !r || typeof r !== 'object') || Object.keys({ ...counts, ...m.counts }).some((k) => counts[k] !== m.counts[k]) || assets.length !== m.assets) throw new BackupError('counts');
  if (m.scope === 'full' && rows.filter((r) => r.type === 'settings').length !== 1) throw new BackupError('counts', 'settings');
  if (m.scope === 'project' && (rows.some((r) => r.type === 'settings') || !rows.some((r) => r.id === m.projectId))) throw new BackupError('counts', 'project');
  const problems = validateRows(migrated, new Set(assets.map((a) => a.digest)), new Set(m.external ?? []));
  if (problems.length) throw new BackupError('relationships', problems[0]);
  return { manifest: m, rows: migrated, assets, readAsset: (d) => zip.read(`assets/${d.slice(4)}`) };
}
