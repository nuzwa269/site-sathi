import type { RecType } from './id';
import type { LocalScale } from './units';
/** Schema version of the records. Raise only together with an entry in storage/migrate.ts. */
export const SCHEMA_VERSION = 1;
/** Written into backup files that hold employees. The other records are the same as in version 1, so nothing is migrated; an app from before employees then asks for an update instead of calling the file broken. The next real change of records is version 3. */
export const STAFF_SCHEMA = 2;
export const FORMAT_VERSION = 1;

export type Lang = 'en' | 'ur';
export type Trade = 'construction' | 'carpentry' | 'furniture' | 'homeReno' | 'officeReno' | 'interior' | 'general' | 'mixed';
export type Module = 'drawings' | 'designs' | 'materials' | 'orders' | 'estimating' | 'workshop' | 'money' | 'diary' | 'presentation';
export interface Business { name: string; phone: string; address: string; email: string; logo?: string; terms?: string }
export interface Settings {
  lang: Lang; trade: Trade; modules: Record<Module, boolean>; setupDone: boolean; currency: string; lengthUnit: string; areaUnit: string;
  theme: 'system' | 'light' | 'dark' | 'contrast'; textSize: number; density: 'cozy' | 'compact'; business: Business; scales: LocalScale[];
  remindDays: number; remindChanges: number; videoMinutes: number; seq: Record<string, number>; sample?: boolean; shortcuts: boolean; blurPrivate: boolean;
}
export interface Project { number: string; title: string; trade: Trade; status: 'enquiry' | 'active' | 'onHold' | 'completed'; clientId?: string; site: string; startDate?: string; dueDate?: string; currency: string; archived?: boolean; cover?: string; portfolioPermission?: { date: string; by: string; evidence: string } }
export interface Zone { projectId: string; parentId?: string; name: string; kind: 'floor' | 'room' | 'zone' | 'piece' }
export interface Folder { key?: string; name: string; group: string; parentId?: string }
export type PartyRole = 'client' | 'supplier' | 'worker' | 'consultant';
export interface Party { name: string; roles: PartyRole[]; phone: string; email: string; address: string; trade?: string; card?: string }
export type ClipKind = 'text' | 'link' | 'instruction' | 'measurement' | 'price' | 'image' | 'document';
export interface Clip {
  kind: ClipKind; title: string; text: string; html?: string; asset?: string; thumb?: string; mime?: string; ext?: string; size?: number; width?: number; height?: number;
  fileName?: string; stillOnly?: boolean; tags: string[]; favorite?: boolean; pinned?: boolean; protected?: boolean; archived?: boolean; color?: string;
  source: string; date: string; uses: number; approval?: 'none' | 'pending' | 'approved'; materialId?: string; supplierId?: string; previewOf?: string; preview?: string; pages?: number;
}
export interface Link { clipId: string; projectId: string; zoneId?: string; folderId?: string; orderId?: string }
export interface PrivateNote { targetId: string; projectId?: string; text: string }
export interface History { targetId: string; projectId?: string; ofRev: number; at: string; data: unknown }
export type Selection = 'none' | 'shortlisted' | 'selected' | 'rejected' | 'changes';
export interface Design { projectId?: string; zoneId?: string; orderId?: string; clipId: string; name: string; description: string; category: string; source: string; dimensions: string; materialId?: string; finish: string; shade: string; supplierId?: string; estCost?: number; sellPrice?: number; currency: string; selection: Selection; authorised?: boolean; version: number }
export interface Decision { projectId: string; targetId: string; targetVersion: number; kind: 'like' | 'reject' | 'changes' | 'approval'; by: string; date: string; note: string; scope?: string; evidence?: string }
export type Shape = { id: string; t: 'label' | 'arrow' | 'line' | 'circle' | 'rect' | 'free' | 'marker' | 'dim'; pts: [number, number][]; color: string; w: number; text?: string; n?: number; measurementRevId?: string };
export interface Annotation { clipId: string; asset: string; projectId?: string; name: string; width: number; height: number; rotation: 0 | 90 | 180 | 270; shapes: Shape[]; sketch: boolean; flat?: string }
export interface Drawing { projectId: string; sheet: string; title: string; folderId?: string; zoneId?: string; currentRevId?: string }
export type DrawingStatus = 'draft' | 'submitted' | 'clientSelected' | 'issued' | 'superseded' | 'withdrawn';
export interface DrawingRev { projectId: string; drawingId: string; label: string; date: string; issuer: string; source: string; status: DrawingStatus; remarks: string; asset: string; mime: string; ext: string; thumb?: string; fileName: string; preview?: string; evidence?: string; issuedAt?: string; everIssued?: boolean; log: { at: string; status: DrawingStatus; note: string }[] }
export interface MeasureEntry { label: string; raw: string; unit: string; value: string | null; scale?: LocalScale }
export interface Measurement { projectId: string; zoneId?: string; item: string; label: string; dim: 'length' | 'area' | 'volume'; currentRevId?: string; orderId?: string }
export interface MeasurementRev {
  projectId: string; measurementId: string; no: number; entries: MeasureEntry[]; qty: string; status: 'draft' | 'final' | 'superseded'; working?: { raw: string; unit: string; value: string; reason: string };
  tolerance?: string; author: string; date: string; note: string; drawingRevId?: string; marker?: { annotationId: string; shapeId: string };
}
export type OrderStage = 'inquiry' | 'awaitingMeasurement' | 'designReview' | 'depositPending' | 'procurement' | 'production' | 'finishing' | 'ready' | 'partiallyDelivered' | 'installed' | 'completed' | 'cancelled';
export interface OrderLine { id: string; piece: string; qty: number; designId?: string; designVersion?: number; finish: string; materialId?: string; measurementRevId?: string; needsMeasure: boolean; due?: string; notes: string; amount?: number; status: 'open' | 'inProduction' | 'done' | 'cancelled' }
export interface Order { projectId: string; number: string; title: string; clientId?: string; zoneId?: string; stage: OrderStage; stages: OrderStage[]; due?: string; currency: string; lines: OrderLine[]; approval?: { date: string; by: string; scope: string; evidence: string; linesHash: string }; log: { at: string; stage: OrderStage; note: string }[] }
export interface Flag { projectId: string; targetId: string; sourceId: string; reason: 'drawingSuperseded' | 'drawingWithdrawn' | 'measurementRevised' | 'changedAfterApproval' | 'orphanSource'; note: string; at: string; resolved?: { at: string; note: string } }
export interface Material { name: string; category: string; grade: string; brand: string; thickness: string; packSize: string; unit: string; color: string; supplierId?: string; photo?: string; thumb?: string; notes: string }
export interface Rate { materialId: string; supplierId?: string; price: number; currency: string; unit: string; pack: string; packUnit: string; grade: string; brand: string; dimensions: string; tax: 'included' | 'excluded' | 'unknown'; transport: 'included' | 'excluded' | 'unknown'; date: string; source: string }
export interface Estimate { projectId: string; zoneId?: string; tool: string; formula: number; title: string; finish: string; inputs: unknown; result: unknown; sources: string[]; materialId?: string; rateId?: string; rateSnap?: { price: number; currency: string; unit: string; date: string } | null; revOf?: string; status: 'current' | 'superseded' }
export type BoqKind = 'material' | 'labour' | 'waste' | 'transport' | 'loading' | 'overhead' | 'contingency';
export interface BoqLine { id: string; section: string; zoneId?: string; location: string; description: string; spec: string; estimateId?: string; sourceRev?: string; qty: string; unit: string; rate: number | null; kind: BoqKind; bundled?: boolean; notes: string }
export interface Boq { projectId: string; title: string; currency: string; no: number; date: string; lines: BoqLine[]; issuedRevIds: string[] }
export interface BoqRev { projectId: string; boqId: string; no: number; issuedAt: string; date: string; snapshot: unknown }
export interface QuoteDraft { title: string; clientName: string; reference: string; issueDate: string; expiryDate: string; currency: string; scope: string; lines: { id: string; description: string; qty: string; unit: string; cost: number; group: 'line' | 'charge' }[]; markupPct: string; discount: number; taxPct: string; taxName: string; exclusions: string; delivery: string; paymentTerms: string; warranty: string; docLang: Lang; showLogo: boolean; showPrices: boolean }
export interface Quote { projectId: string; number: string; draft: QuoteDraft; boqId?: string; revIds: string[]; acceptedRevId?: string; accepted?: { date: string; by: string; evidence: string } }
export interface QuoteRev { projectId: string; quoteId: string; no: number; issuedAt: string; draft: QuoteDraft; business: Business; totals: unknown; supersedes?: string; superseded?: boolean }
export interface Change { projectId: string; quoteId?: string; title: string; reason: string; cost: number; currency: string; days: number; status: 'proposed' | 'approved' | 'rejected'; approval?: { date: string; by: string; evidence: string }; date: string }
export type TxnKind = 'receipt' | 'refund' | 'bill' | 'settlement' | 'expense' | 'commitment' | 'forecast';
export interface Txn { projectId: string; kind: TxnKind; amount: number; currency: string; date: string; due?: string; partyId?: string; orderId?: string; billId?: string; refundOf?: string; category: string; method: string; reference: string; note: string; photo?: string; reversalOf?: string; reversedBy?: string }
export interface Delivery { projectId: string; orderId: string; date: string; lines: { lineId: string; delivered: number; accepted: number; defects: string }[]; by: string; acknowledgement: string; installed?: boolean; photo?: string; note: string; reversalOf?: string; reversedBy?: string }
export interface Visit { projectId: string; date: string; zoneId?: string; progress: string; crew: number | null; arrivals: string; usage: string; defects: string; instructions: string; responsible: string; next?: string; photos: string[] }
export interface CutPart { id: string; assembly: string; name: string; length: string; width: string; thickness: string; count: number; stock: string; finish: string; edges: { l1: string; l2: string; w1: string; w2: string }; allowL: string; allowW: string; edgeMode: 'none' | 'deduct' | 'add'; grain: 'none' | 'length' | 'width'; rotate: boolean; machining: string; measurementRevId?: string }
export interface Cutlist { projectId: string; orderId?: string; title: string; parts: CutPart[]; edgeConfirmed: boolean; offcuts: { stock: string; length: string; width: string }[]; no: number; issuedRevIds: string[]; currentRevId?: string }
export interface CutlistRev { projectId: string; cutlistId: string; no: number; issuedAt: string; snapshot: unknown; superseded?: boolean }
export interface LayoutDoc { projectId: string; cutlistId: string; cutlistNo: number; stocks: unknown[]; kerf: string; result: unknown; released?: string }
export interface Task { projectId?: string; title: string; due?: string; done?: string; targetId?: string; note: string }
export interface SavedFilter { name: string; query: unknown }
export interface Pair { projectId: string; zoneId?: string; viewpoint: string; before?: string; during?: string; after?: string; portfolio?: boolean }
export interface IssuedDoc { projectId: string; kind: string; title: string; lang: Lang; at: string; asset: string; ext: string; sourceId?: string; revLabel?: string }
export interface ClientView { projectId: string; title: string; lang: Lang; designIds: string[]; fields: { description: boolean; finish: boolean; dimensions: boolean; price: boolean }; note: string }
/** What someone is paid from a day on. The first entry counts from the start, whatever its `from` says. */
export interface PayTerm { from: string; basis: 'daily' | 'monthly'; rate: number; /** monthly only: absent days are taken off the salary */ cut: boolean }
export interface Employee { name: string; work: string; phone: string; from: string; to?: string; currency: string; pay: PayTerm[]; note: string }
export type Mark = 'present' | 'half' | 'absent';
/** One day of one person. The id is made from both, so the same day can never be counted twice. */
export interface Attendance { employeeId: string; date: string; mark: Mark; note: string }
/** Money given to an employee. It is separate from the money of projects and is never added to it. */
export interface WagePay { employeeId: string; amount: number; currency: string; date: string; method: string; note: string; reversalOf?: string; reversedBy?: string }
export interface Tomb { of: string; ofType: RecType; projectId?: string }
/**
 * Something the merge of two devices settled by itself, kept so that nothing disappears without a word.
 * edited: both devices changed the record; `other` is the version that is not in use. kept: one device deleted it, the other still worked with it.
 * number: both gave out the same number. twice: both recorded the same reversal or issue.
 */
export interface Clash { targetId: string; targetType: RecType; projectId?: string; kind: 'edited' | 'kept' | 'number' | 'twice'; at: string; other?: { d: unknown; deleted: boolean }; was?: string; now?: string; done?: string }

export interface DataMap {
  settings: Settings; project: Project; zone: Zone; folder: Folder; party: Party; clip: Clip; link: Link; privateNote: PrivateNote; history: History; design: Design; annotation: Annotation;
  drawing: Drawing; drawingRev: DrawingRev; measurement: Measurement; measurementRev: MeasurementRev; order: Order; flag: Flag; decision: Decision; material: Material; rate: Rate; estimate: Estimate;
  boq: Boq; boqRev: BoqRev; quote: Quote; quoteRev: QuoteRev; change: Change; txn: Txn; delivery: Delivery; visit: Visit; cutlist: Cutlist; cutlistRev: CutlistRev; layout: LayoutDoc; task: Task;
  savedFilter: SavedFilter; pair: Pair; issuedDoc: IssuedDoc; clientView: ClientView; employee: Employee; attendance: Attendance; wagePay: WagePay; tomb: Tomb; clash: Clash;
}
/** How far each device's changes are contained: device id to the number of its last change. */
export type Vec = Record<string, number>;
/** `v` says which changes of which device this version contains, so that "newer" and "changed on both" are never guessed from a clock.
 * One stored record. `lin` holds content hashes of earlier revisions, so a merge can tell "newer" from "diverged". */
export interface Row<T extends RecType = RecType> { id: string; type: T; rev: number; createdAt: string; updatedAt: string; deletedAt?: string | null; h: string; lin: string[]; v?: Vec; d: DataMap[T] }

export const DEFAULT_SETTINGS: Settings = {
  lang: 'en', trade: 'mixed', modules: { drawings: true, designs: true, materials: true, orders: true, estimating: true, workshop: true, money: true, diary: true, presentation: true }, setupDone: false,
  currency: 'PKR', lengthUnit: 'ftin', areaUnit: 'ft2', theme: 'system', textSize: 100, density: 'cozy', business: { name: '', phone: '', address: '', email: '' }, scales: [], remindDays: 7, remindChanges: 50, videoMinutes: 15, seq: {}, shortcuts: true, blurPrivate: false,
};
export const SETTINGS_ID = 'set_00000000000000000000';

/** Types whose content never changes after creation except for the listed bookkeeping keys. */
export const IMMUTABLE: Partial<Record<RecType, string[]>> = {
  drawingRev: ['status', 'issuedAt', 'everIssued', 'log', 'preview'], measurementRev: ['status', 'working', 'marker'], history: [], boqRev: [], quoteRev: ['superseded'], cutlistRev: ['superseded'],
  issuedDoc: [], txn: ['reversedBy', 'note'], delivery: ['reversedBy', 'note'], wagePay: ['reversedBy', 'note'], decision: [], estimate: ['status'], rate: [],
};
/** Types that keep a restorable copy of the previous content on every edit. */
export const WITH_HISTORY = new Set<RecType>(['clip', 'project', 'party', 'order', 'design', 'annotation', 'material', 'cutlist', 'boq', 'visit']);

import { ASSET_RE, ID_RE } from './id';
import { canonical, quickHash } from './hash';
/** Every id and attachment reference inside a record, found structurally so no field can be forgotten. */
export function refsOf(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof v === 'string') { if (ID_RE.test(v) || ASSET_RE.test(v)) out.add(v); }
  else if (Array.isArray(v)) for (const x of v) refsOf(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) refsOf(x, out);
  return out;
}
export function remap<T>(v: T, map: Map<string, string>): T {
  if (typeof v === 'string') return (map.get(v) ?? v) as T;
  if (Array.isArray(v)) return v.map((x) => remap(x, map)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x, map)])) as T;
  return v;
}
export const contentHash = (r: { type: string; d: unknown; deletedAt?: string | null }) => quickHash(`${r.type}|${r.deletedAt ? 1 : 0}|${canonical(r.d)}`);
export function rowShapeOk(r: unknown): r is Row {
  if (!r || typeof r !== 'object') return false;
  const x = r as Row;
  return typeof x.id === 'string' && ID_RE.test(x.id) && typeof x.type === 'string' && Number.isSafeInteger(x.rev) && x.rev > 0 && typeof x.createdAt === 'string' && typeof x.updatedAt === 'string'
    && typeof x.h === 'string' && Array.isArray(x.lin) && !!x.d && typeof x.d === 'object' && !Array.isArray(x.d);
}
