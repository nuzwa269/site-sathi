import type { Row } from '../core/schema';
export interface AssetRow { digest: string; mime: string; bytes: Uint8Array }
export interface AssetInfo { digest: string; mime: string; size: number }
/** `expect` is the revision the writer based its change on; 0 means the record must not exist yet. */
export interface Batch { puts: { row: Row; expect: number }[]; dels?: string[]; assets?: AssetRow[]; assetDels?: string[]; meta?: Record<string, unknown>; force?: boolean }
export class ConflictError extends Error { constructor(public id: string, public current: Row | null) { super('Conflict'); this.name = 'ConflictError'; } }
/** The repository adapter contract. Both adapters pass the same test suite. */
export interface Driver {
  readonly kind: 'sqlite' | 'idb';
  open(name: string, create: boolean): Promise<void>;
  loadAll(): Promise<Row[]>;
  commit(b: Batch): Promise<void>;
  getAsset(digest: string): Promise<AssetRow | null>;
  listAssets(): Promise<AssetInfo[]>;
  getMeta<T>(k: string): Promise<T | undefined>;
  close(): Promise<void>;
  exists(name: string): Promise<boolean>;
  list(): Promise<string[]>;
  destroy(name: string): Promise<void>;
}
