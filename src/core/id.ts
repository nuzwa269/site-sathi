/** Stable random identifiers. Independent of any human readable number. */
export const PREFIX = {
  settings: 'set', project: 'prj', zone: 'zon', folder: 'fld', party: 'pty', clip: 'clp', link: 'lnk',
  privateNote: 'pnt', history: 'his', design: 'dsg', annotation: 'ann', drawing: 'drw', drawingRev: 'drv',
  measurement: 'mea', measurementRev: 'mrv', order: 'ord', flag: 'flg', decision: 'dec', material: 'mat', rate: 'rat',
  estimate: 'est', boq: 'boq', boqRev: 'bqr', quote: 'quo', quoteRev: 'qrv', change: 'chg', txn: 'txn', delivery: 'dlv',
  visit: 'vis', cutlist: 'cut', cutlistRev: 'crv', layout: 'lay', task: 'tsk', savedFilter: 'flt', pair: 'par',
  issuedDoc: 'doc', clientView: 'cvw', employee: 'emp', attendance: 'att', wagePay: 'wag', tomb: 'tmb', clash: 'cla',
} as const;
export type RecType = keyof typeof PREFIX;

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
export function newId(type: RecType): string {
  const b = crypto.getRandomValues(new Uint8Array(20));
  let s = '';
  for (const x of b) s += ALPHABET[x & 31];
  return `${PREFIX[type]}_${s}`;
}
export const ID_RE = /^[a-z]{3}_[0-9a-hjkmnp-tv-z]{20}$/;
export const ASSET_RE = /^sha_[0-9a-f]{64}$/;
export const isId = (s: unknown): s is string => typeof s === 'string' && ID_RE.test(s);
export const isAssetRef = (s: unknown): s is string => typeof s === 'string' && ASSET_RE.test(s);
const BY_PREFIX = Object.fromEntries(Object.entries(PREFIX).map(([k, v]) => [v, k])) as Record<string, RecType>;
export const typeOfId = (id: string): RecType | undefined => BY_PREFIX[id.slice(0, 3)];
