import type { ClientView } from '../core/schema';
import type { Repo } from './repo';
import type { ClientItem } from '../docs/build';
import type { Pic } from '../ui/codec';
import { fmtMoney } from '../core/money';
/** Everything a client copy may contain is named here. Fields that are not listed cannot reach the file. */
export async function clientItems(repo: Repo, v: Pick<ClientView, 'designIds' | 'fields' | 'projectId'>, clean: (bytes: Uint8Array, mime: string) => Promise<Pic>): Promise<ClientItem[]> {
  const out: ClientItem[] = [];
  for (const id of v.designIds) {
    const d = repo.live('design', id); if (!d || d.d.projectId !== v.projectId) continue; const c = repo.live('clip', d.d.clipId); const a = c?.d.asset ? await repo.asset(c.d.asset) : null;
    out.push({ name: d.d.name, ...(v.fields.description && d.d.description ? { description: d.d.description } : {}), ...(v.fields.finish && (d.d.finish || d.d.shade) ? { finish: [d.d.finish, d.d.shade].filter(Boolean).join(', ') } : {}), ...(v.fields.dimensions && d.d.dimensions ? { dimensions: d.d.dimensions } : {}), ...(v.fields.price && d.d.sellPrice != null ? { price: fmtMoney(d.d.sellPrice, d.d.currency) } : {}), pic: a ? await clean(a.bytes, a.mime) : null });
  }
  return out;
}
