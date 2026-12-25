import type { Boq, QuoteDraft, Row, Txn, TxnKind } from '../core/schema';
import { add, mul, parseDec, rat, type Rat, div } from '../core/rational';
import { roundMinor } from '../core/money';
import { localDate } from '../core/text';
import { type Repo, RuleError, type Tx } from './repo';
import { parseNumber } from '../core/units';

const dec = (s: string, code: string): Rat => { const v = parseDec((s || '0').trim()); if (!v || v.n < 0n) throw new RuleError(code); return v; };
/** Quantity × unit rate, rounded half-up to a minor unit on every line. */
export const lineAmount = (qty: string, rateMinor: number) => { const q = parseNumber(qty); if (!q.ok) throw new RuleError('badQuantity'); return roundMinor(mul(q.value, rat(rateMinor))); };
export interface QuoteTotals { lines: { id: string; amount: number }[]; cost: number; charges: number; basis: number; markup: number; beforeDiscount: number; discount: number; taxable: number; tax: number; total: number; margin: string }
/** Order of operations: line amounts, charges, markup on cost, discount, then tax on the remainder. */
export function quoteTotals(q: Pick<QuoteDraft, 'lines' | 'markupPct' | 'discount' | 'taxPct'>): QuoteTotals {
  const lines = q.lines.map((l) => ({ id: l.id, amount: lineAmount(l.qty, l.cost), g: l.group }));
  const cost = lines.filter((l) => l.g === 'line').reduce((n, l) => n + l.amount, 0), charges = lines.filter((l) => l.g === 'charge').reduce((n, l) => n + l.amount, 0);
  const basis = cost + charges, markup = roundMinor(mul(rat(basis), div(dec(q.markupPct, 'badPercent'), rat(100)))), beforeDiscount = basis + markup;
  if (!Number.isInteger(q.discount) || q.discount < 0 || q.discount > beforeDiscount) throw new RuleError('badDiscount');
  const taxable = beforeDiscount - q.discount, tax = roundMinor(mul(rat(taxable), div(dec(q.taxPct, 'badPercent'), rat(100)))), total = taxable + tax;
  const m = taxable ? div(rat((taxable - basis) * 10000), rat(taxable)) : rat(0);
  return { lines: lines.map(({ id, amount }) => ({ id, amount })), cost, charges, basis, markup, beforeDiscount, discount: q.discount, taxable, tax, total, margin: (Number(roundMinor(m)) / 100).toFixed(2) };
}
/** Client-facing prices. Markup is spread so that the shown lines add up exactly to the price before discount. */
export function sellingLines(q: QuoteDraft): { id: string; description: string; qty: string; unit: string; amount: number }[] {
  const t = quoteTotals(q); let left = t.beforeDiscount;
  return q.lines.map((l, i) => { const a = t.lines[i]!.amount; const s = i === q.lines.length - 1 ? left : roundMinor(mul(rat(a), add(rat(1), div(parseDec(q.markupPct || '0')!, rat(100))))); left -= s; return { id: l.id, description: l.description, qty: l.qty, unit: l.unit, amount: s }; });
}
export function newDraft(repo: Repo, projectId: string): QuoteDraft {
  const p = repo.get('project', projectId)!, s = repo.settings, today = localDate();
  return { title: p.d.title, clientName: repo.get('party', p.d.clientId)?.d.name ?? '', reference: '', issueDate: today, expiryDate: '', currency: p.d.currency, scope: '', lines: [], markupPct: '0', discount: 0, taxPct: '0', taxName: '', exclusions: '', delivery: '', paymentTerms: s.business.terms ?? '', warranty: '', docLang: 'en', showLogo: true, showPrices: true };
}
/** Issue freezes prices and every input used for rendering. Earlier offers are superseded only when asked. */
export function issueQuote(repo: Repo, tx: Tx, quoteId: string, supersede: boolean) {
  const q = repo.get('quote', quoteId)!; const p = repo.get('project', q.d.projectId)!;
  if (!q.d.draft.lines.length) throw new RuleError('emptyQuote'); if (q.d.draft.currency !== p.d.currency) throw new RuleError('mixedCurrency');
  const last = repo.get('quoteRev', q.d.revIds[q.d.revIds.length - 1]);
  const r = tx.create('quoteRev', { projectId: q.d.projectId, quoteId, no: q.d.revIds.length + 1, issuedAt: new Date().toISOString(), draft: q.d.draft, business: repo.settings.business, totals: quoteTotals(q.d.draft), ...(supersede && last ? { supersedes: last.id } : {}) });
  if (supersede && last && !last.d.superseded) tx.update('quoteRev', last.id, { superseded: true });
  tx.update('quote', quoteId, { revIds: [...q.d.revIds, r.id] }); return r;
}
export function acceptQuote(repo: Repo, tx: Tx, quoteId: string, revId: string, a: { date: string; by: string; evidence: string }) {
  const q = repo.get('quote', quoteId)!; if (q.d.acceptedRevId) throw new RuleError('alreadyAccepted'); if (repo.get('quoteRev', revId)!.d.superseded) throw new RuleError('supersededOffer');
  return tx.update('quote', quoteId, { acceptedRevId: revId, accepted: a });
}
const live = (t: Row<'txn'>) => !t.d.reversedBy && !t.d.reversalOf;
export interface MoneySummary { currency: string; contract: number; changes: number; received: number; refunds: number; netReceived: number; balance: number; costs: number; cashPaid: number; netCash: number; owed: number; committed: number; forecast: number; planned: number | null; other: number }
/** Each figure has one definition. A settlement pays a bill and is never a second cost. */
export function moneySummary(repo: Repo, projectId: string): MoneySummary {
  const cur = repo.get('project', projectId)!.d.currency; const all = repo.list('txn', projectId).filter(live), tx = all.filter((t) => t.d.currency === cur);
  const s = (k: TxnKind) => tx.filter((t) => t.d.kind === k).reduce((n, t) => n + t.d.amount, 0);
  const base = repo.list('quote', projectId).reduce((n, q) => n + (q.d.acceptedRevId ? (repo.get('quoteRev', q.d.acceptedRevId)!.d.totals as QuoteTotals).total : 0), 0);
  const changes = repo.list('change', projectId).filter((c) => c.d.status === 'approved' && c.d.currency === cur).reduce((n, c) => n + c.d.cost, 0);
  const received = s('receipt'), refunds = s('refund'), netReceived = received - refunds, contract = base + changes, costs = s('expense') + s('bill'), cashPaid = s('expense') + s('settlement');
  const boqs = repo.list('boq', projectId); const planned = boqs.length ? boqs.reduce((n, b) => n + boqTotals(b.d).total, 0) : null;
  return { currency: cur, contract, changes, received, refunds, netReceived, balance: contract - netReceived, costs, cashPaid, netCash: netReceived - cashPaid, owed: s('bill') - s('settlement'), committed: s('commitment'), forecast: s('forecast'), planned, other: all.length - tx.length };
}
export const billOutstanding = (repo: Repo, id: string) => { const b = repo.get('txn', id)!; return b.d.amount - repo.list('txn').filter((t) => live(t) && t.d.billId === id).reduce((n, t) => n + t.d.amount, 0); };
export function addTxn(repo: Repo, tx: Tx, d: Txn) {
  const p = repo.get('project', d.projectId)!; if (!Number.isInteger(d.amount) || d.amount <= 0) throw new RuleError('badAmount'); if (d.currency !== p.d.currency) throw new RuleError('mixedCurrency');
  if (d.kind === 'settlement') { if (!d.billId) throw new RuleError('needBill'); if (d.amount > billOutstanding(repo, d.billId)) throw new RuleError('overSettlement'); }
  if (d.kind === 'refund') { const s = moneySummary(repo, d.projectId); if (d.amount > s.netReceived) throw new RuleError('overRefund'); }
  return tx.create('txn', d);
}
export function boqTotals(b: Pick<Boq, 'lines'>) {
  const by: Record<string, number> = {}; let total = 0, unknown = 0; const amounts = b.lines.map((l) => { if (l.bundled) return 0; if (l.rate == null) { unknown++; return null; } const a = lineAmount(l.qty, l.rate); by[l.kind] = (by[l.kind] ?? 0) + a; total += a; return a; });
  return { amounts, by, total, unknown };
}
export function issueBoq(repo: Repo, tx: Tx, id: string) {
  const b = repo.get('boq', id)!; if (!b.d.lines.length) throw new RuleError('emptyQuote'); const t = boqTotals(b.d); if (t.unknown) throw new RuleError('unknownRates', { n: t.unknown });
  const r = tx.create('boqRev', { projectId: b.d.projectId, boqId: id, no: b.d.no, issuedAt: new Date().toISOString(), date: b.d.date, snapshot: { ...b.d, totals: t } }); tx.update('boq', id, { no: b.d.no + 1, issuedRevIds: [...b.d.issuedRevIds, r.id] }); return r;
}
/** Newest price for a material. Older observations stay as they were. */
export const latestRate = (repo: Repo, materialId: string) => repo.list('rate').filter((r) => r.d.materialId === materialId).sort((a, b) => (a.d.date === b.d.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.d.date < b.d.date ? 1 : -1))[0];
/** Price per base unit, only for rates quoted in the same unit and currency. */
export function perUnit(r: Row<'rate'>): Rat | null { const p = parseDec(r.d.pack || '1'); return p && p.n > 0n ? div(rat(r.d.price), p) : null; }
