import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { drafts, go, type Row, useApp } from '../ctx';
import { Badge, Btn, Empty, Icon, Item, Ltr, Section, U } from '../kit';
import { sync, waiting, type Return } from '../../sync/live';
import type { Device, Problem, SyncView } from '../../sync/service';
import type { Clash } from '../../core/schema';
import { WITH_HISTORY } from '../../core/schema';
import { canonical } from '../../core/hash';
import { fmtMoney } from '../../core/money';
import { TYPE_LABEL } from '../../domain/presets';
import { MARK, PSTATUS, SELECTION, STAGE } from '../labels';
import { titleOf, routeFor } from './home';

export const useSync = () => useSyncExternalStore(sync.subscribe, sync.get, sync.get);
const pad = (n: number) => String(n).padStart(2, '0');
/** Date and time on this device's clock. */
const When = ({ at }: { at: string | null }) => { if (!at) return <>—</>; const d = new Date(at); return <Ltr><span className="num">{`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`}</span></Ltr>; };
export const openClashes = (app: ReturnType<typeof useApp>) => app.repo.list('clash').filter((c) => !c.d.done && (c.d.targetType === 'settings' || app.repo.rows.has(c.d.targetId)));

const PROBLEM: Record<Problem, string> = {
  signin: 'Google asks you to sign in again. Everything you enter is kept on this device until then.', setup: 'Google Drive cannot be connected at the moment, because a setting of the app is missing. Tell the person who gave you Site Sathi. Everything is kept on this device until then.',
  full: 'Your Google Drive is full. Everything is still on this device. Make room in Google Drive, then press Sync now.', busy: 'Google is busy. The app tries again by itself.', server: 'Google did not answer properly. The app tries again by itself.', missing: 'Google did not answer properly. The app tries again by itself.', offline: 'No internet connection.',
  denied: 'Google refused access to the files of this app. Sign in again and allow access to Drive.', apiOff: 'Google Drive does not answer this app, because its service is not switched on. Tell the person who gave you Site Sathi. Everything is kept on this device until then.', account: 'You are signed in with another Google account. Nothing was sent to it.',
  binned: 'The Site Sathi folder is in the bin of your Google Drive. Your records are still on this device.', gone: 'The Site Sathi folder is no longer in your Google Drive. Your records are still on this device.', newer: 'The other device has a newer version of the app. Update the app here first: close it and open it again with a connection.', store: 'There is not enough free storage on this device for everything in Drive. Make room on the device, then press Sync now.',
};
const BACK: Record<Exclude<Return, 'ok'>, string> = { denied: 'Google Drive was not connected, because access was not allowed.', scope: 'The box for Google Drive was not ticked on the Google page. Connect again and tick it.', expired: 'The sign-in took too long or was opened twice. Connect again.', failed: 'Google did not complete the sign-in. Connect again.', setup: PROBLEM.setup };
/** What matters in one word: is everything entered here also in Drive? */
export function standing(v: SyncView, n: number): { k: '' | 'good' | 'warn' | 'bad'; text: string; n?: number } {
  if (v.phase === 'off') return { k: 'warn', text: 'Google Drive is not connected' };
  if (v.phase === 'ask') return { k: 'warn', text: 'Google Drive: your answer is needed' };
  if (v.phase === 'problem' && !['busy', 'server', 'missing'].includes(v.problem ?? '')) return { k: 'bad', text: 'Google Drive needs your attention' };
  if (n > 0) return { k: 'warn', text: '{n} changes are waiting to go to Drive', n };
  if (v.toSend > 0) return { k: 'warn', text: '{n} photos and files are waiting to go to Drive', n: v.toSend };
  if (!v.savedAt) return { k: 'warn', text: 'Google Drive is being prepared' };
  return { k: 'good', text: 'Everything here is saved in Drive' };
}
export const useStanding = () => { const { repo } = useApp(); const v = useSync(); return { v, n: waiting(repo, v), s: standing(v, waiting(repo, v)) }; };
/** In the top bar of every page. */
export function DriveButton() { const { t } = useApp(); const { s } = useStanding(); const text = t(s.text, { n: s.n ?? 0 }); return <button type="button" className={`btn plain drivebtn ${s.k}`} aria-label={text} title={text} onClick={() => go('drive')}><Icon n="cloud" /><span className="mark" aria-hidden="true">{s.k === 'good' ? '✓' : s.k === 'bad' ? '!' : s.n ? (s.n > 99 ? '99+' : s.n) : '•'}</span></button>; }
/** One line on Home, only when the person can or must do something. */
export function DriveNote() {
  const app = useApp(), { t, repo } = app; const { v, s } = useStanding(); const c = openClashes(app).length;
  return <>{v.phase === 'off' ? repo.rows.size > 1 && <div className="note warn row between"><span>{t('Your records are only on this device. Connect Google Drive to keep them there too and to see them on your other device.')}</span><Btn onClick={() => go('drive')}>{t('Connect Google Drive')}</Btn></div> : (s.k === 'bad' || v.phase === 'ask') && <div className={`note row between ${s.k}`} role="status"><span>{t(s.text)}</span><Btn onClick={() => go('drive')}>{t('Open')}</Btn></div>}
    {c > 0 && <div className="note warn row between"><span>{t('{n} records were changed on both devices. Look at them once.', { n: c })}</span><Btn onClick={() => go('clashes')}>{t('Open')}</Btn></div>}</>;
}
const Connect = ({ label }: { label?: string }) => { const { t, ask } = useApp(); const online = typeof navigator === 'undefined' || navigator.onLine !== false; return <div className="stack"><div><Btn kind="pri" icon="cloud" disabled={!online} onClick={async () => { if (drafts.has() && !(await ask({ title: t('Something is not saved yet'), body: t('Google opens in place of this page. Save your entry first, or go on and find it here afterwards.'), yes: t('Go on') }))) return; sync.signIn(); }}>{t(label ?? 'Connect Google Drive')}</Btn></div>{!online && <span className="small muted">{t('This needs an internet connection.')}</span>}</div>; };
const Bar = ({ p, label }: { p: { done: number; total: number }; label: string }) => { const { t } = useApp(); return <div className="stack" role="status"><span>{t(label, { n: p.done, m: p.total })}</span><progress value={p.done} max={p.total} style={{ width: '100%' }} /></div>; };

/** The public pages of the app. They open beside it, because they are not part of the offline app. */
export function PolicyLinks() { const { t, repo } = useApp(); const at = repo.settings.lang === 'ur' ? '#ur' : ''; return <p className="row small">{([['privacy', 'Privacy policy'], ['terms', 'Terms of use'], ['about', 'About Site Sathi']] as const).map(([p, l]) => <a key={p} href={`/${p}${at}`} target="_blank" rel="noopener">{t(l)}</a>)}</p>; }
/** Used on the Drive page, on the first page of a new device and on the licence page. */
export function DrivePanel({ intro }: { intro?: ReactNode }) {
  const app = useApp(), { t, repo, ask } = app; const { v, s } = useStanding(); const came = sync.returned();
  if (v.phase === 'off') return <div className="card stack">{came && came !== 'ok' && <div className="note bad" role="alert">{t(BACK[came])}</div>}{intro ?? <p>{t('Your records, photos and files are then kept in your own Google Drive too, and your phone and computer show the same. Use the same Google account on both.')}</p>}<Connect /><p className="muted small">{t('Google shows a page where you choose the account and allow access. The app can only see the files it makes itself, nothing else in your Drive. You do this once on each device.')}</p><PolicyLinks /></div>;
  const act = (label: string, f: () => unknown, pri = true) => <Btn kind={pri ? 'pri' : ''} onClick={async () => { await f(); }}>{t(label)}</Btn>;
  return <div className="card stack">
    {v.phase === 'ask' ? <div className="note warn stack" role="alert"><b>{t('Both this device and your Google Drive hold records')}</b><span>{t('In Drive: {p} projects. Here: {q} projects.', { p: v.there?.projects ?? 0, q: repo.list('project').length })} {t('They are joined into one. Nothing is deleted, on neither side. If the same record differs, the later version is used and the other one is kept for you to see.')}</span><div className="row">{act('Join both', () => sync.join())}{act('Not now', () => sync.signOut(), false)}</div></div>
      : <><div className="row between"><Badge k={s.k}>{t(s.text, { n: s.n ?? 0 })}</Badge><Btn disabled={v.phase === 'working'} onClick={() => sync.check()}>{v.phase === 'working' ? t('Syncing') : t('Sync now')}</Btn></div>
        {v.phase === 'offline' && <div className="note" role="status">{t('No internet now. Go on working: what you enter is kept on this device and goes to Drive by itself when the connection is back.')}</div>}
        {v.phase === 'problem' && v.problem && <div className={`note stack ${s.k === 'bad' ? 'bad' : 'warn'}`} role="alert"><span>{t(PROBLEM[v.problem])}</span>
          {v.problem === 'account' && <span>{t('This device belongs to')} <Ltr>{v.email}</Ltr>. {t('Signed in now')}: <Ltr>{v.other}</Ltr>.</span>}
          {(v.problem === 'signin' || v.problem === 'denied') && <Connect label="Sign in to Google" />}
          {v.problem === 'account' && <div className="row"><Connect label="Sign in with the right account" />{act('Use the new account', async () => { if (await ask({ title: t('Copy everything into the other account?'), body: t('All records and photos of this device go to the Google account that is signed in now. The old copy stays in the old account.'), yes: t('Use the new account') })) await sync.startOver(); }, false)}</div>}
          {v.problem === 'binned' && <div className="row">{act('Take it out of the bin', () => sync.unbin())}</div>}{v.problem === 'gone' && <div className="row">{act('Make a new copy in Drive', () => sync.startOver())}</div>}</div>}
        {v.up && <Bar p={v.up} label="Sending photos and files: {n} of {m}" />}{v.down && <Bar p={v.down} label="Fetching photos and files: {n} of {m}" />}{!v.down && v.toFetch > 0 && <div className="note">{t('{n} photos or files of the other device are not here yet. Open the app there with a connection, then press Sync now here.', { n: v.toFetch })}</div>}
        <div className="grid2"><div><span className="muted small">{t('Last time everything was saved in Drive')}</span><br /><b><When at={v.savedAt} /></b></div><div><span className="muted small">{t('Google account')}</span><br /><b className="any"><Ltr>{v.email || '—'}</Ltr></b></div></div></>}
  </div>;
}
export function DrivePage() {
  const app = useApp(), { t, ask } = app; const v = useSync(); const c = openClashes(app).length; const live = v.devices.filter((d) => !d.me).length;
  return <div className="stack"><h2>{t('Google Drive')}</h2><DrivePanel />
    {c > 0 && <div className="list"><Item to="clashes" title={t('Changed on both devices')} end={<Badge k="warn">{c}</Badge>} /></div>}
    {v.devices.length > 0 && <Section title={t('Devices')}><div className="list">{v.devices.slice().sort((a, b) => Number(b.me) - Number(a.me) || (a.saved < b.saved ? 1 : -1)).map((d) => <DeviceRow key={d.id} d={d} />)}</div>{live > 1 && <p className="small muted">{t('The app is meant for one phone and one computer. If you no longer use one of these, remove it from the list. Its records stay.')}</p>}</Section>}
    <div className="card stack"><h3>{t('How it works')}</h3><p>{t('Everything is saved on this device first, also without internet, and then sent to Drive. The other device fetches it when the app is open there with a connection.')}</p><p>{t('In your Drive there is a folder called Site Sathi. Do not change or delete its files by hand.')}</p><p>{t('Make a backup file now and then as well. It also helps when something was deleted by mistake.')}</p><div className="row"><Btn onClick={() => go('data')}>{t('Backup and storage')}</Btn>{v.phase !== 'off' && <Btn onClick={async () => { if (await ask({ title: t('Disconnect Google Drive on this device?'), body: t('The records stay here and in Drive, but this device no longer sends or fetches anything.'), yes: t('Disconnect'), bad: true })) await sync.signOut(); }}>{t('Disconnect')}</Btn>}</div></div></div>;
}
function DeviceRow({ d }: { d: Device }) {
  const { t, ask } = useApp(); return <div className="item"><Icon n={d.kind === 'phone' ? 'phone' : 'computer'} /><span className="grow"><b>{d.kind === 'phone' ? t('Phone') : t('Computer')}</b> <Ltr>{d.name}</Ltr>{d.me && <> <Badge k="pri">{t('This device')}</Badge></>}<span className="muted small" style={{ display: 'block' }}>{t('Last change saved')}: <When at={d.saved} /></span>{d.damaged && <span className="small" style={{ display: 'block' }}><Badge k="warn">{t('Its file in Drive is damaged')}</Badge> {t('Open the app on that device with a connection. It writes the file again.')}</span>}</span>
    {!d.me && !d.damaged && <Btn onClick={async () => { if (await ask({ title: t('Remove this device from the list?'), body: t('Do this only for a device you no longer use. What it had sent to Drive is already here. Anything entered there and not yet sent stays on that device.'), yes: t('Remove'), bad: true })) await sync.forget(d.id); }}>{t('Remove')}</Btn>}</div>;
}

/* ---------- changed on both devices ---------- */
const FIELD: Record<string, string> = { title: 'Title', name: 'Name', number: 'Number', text: 'Text', site: 'Site address', status: 'Status', stage: 'Stage', phone: 'Phone', email: 'Email', address: 'Address', note: 'Note', notes: 'Notes', date: 'Date', startDate: 'Start date', dueDate: 'Due date', due: 'Due date', amount: 'Amount', work: 'Work', mark: 'Attendance', progress: 'Progress', clientId: 'Client', supplierId: 'Supplier', category: 'Category', description: 'Description', item: 'Item', label: 'Label', sheet: 'Sheet', finish: 'Finish', shade: 'Shade', brand: 'Brand', grade: 'Grade', selection: 'Selection', from: 'First day of work', to: 'Last day of work', terms: 'Usual payment terms' };
const WORDS: Record<string, string> = { ...PSTATUS, ...STAGE, ...SELECTION, ...MARK };
/** The differences a person can read. Anything built up, such as lines of a list, is named as "other details". */
export function differences(app: ReturnType<typeof useApp>, a: object, b: object): { label: string; a: string; b: string }[] {
  const { t, repo } = app, x = a as Record<string, unknown>, y = b as Record<string, unknown>, out: { label: string; a: string; b: string }[] = []; let more = false;
  const show = (k: string, v: unknown, d: Record<string, unknown>): string | null => { if (v == null || v === '') return '—'; if (typeof v === 'boolean') return v ? t('Yes') : t('No'); if (k === 'amount' && typeof v === 'number') return fmtMoney(v, String(d.currency ?? 'PKR')); if (typeof v === 'number') return String(v); if (typeof v !== 'string') return null; const r = repo.rows.get(v); if (r) return titleOf(r, t, repo); return ['status', 'stage', 'selection', 'mark'].includes(k) && WORDS[v] ? t(WORDS[v]) : v; };
  const walk = (p: Record<string, unknown>, q: Record<string, unknown>) => { for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) { if (canonical(p[k] ?? null) === canonical(q[k] ?? null)) continue; if (k === 'business') { walk((p[k] ?? {}) as Record<string, unknown>, (q[k] ?? {}) as Record<string, unknown>); continue; } const m = show(k, p[k], p), n = show(k, q[k], q); if (FIELD[k] && m !== null && n !== null) out.push({ label: t(FIELD[k]), a: m, b: n }); else if (k !== 'uses') more = true; } };
  walk(x, y); if (more) out.push({ label: t('Other details'), a: t('differ'), b: t('differ') }); return out;
}
export function ClashesPage() {
  const app = useApp(), { t } = app; const l = openClashes(app).sort((a, b) => (a.d.at < b.d.at ? 1 : -1));
  return <Section title={t('Changed on both devices')}><p>{t('These records were changed on the phone and on the computer before the two had met. The app chose one version and kept the other. Nothing is lost.')}</p>{l.length ? l.map((c) => <ClashCard key={c.id} c={c} />) : <Empty text={t('Nothing to look at.')} />}</Section>;
}
function ClashCard({ c }: { c: Row<'clash'> }) {
  const app = useApp(), { t, repo, run } = app; const d = c.d, r = repo.rows.get(d.targetId)!; const [open, setOpen] = useState(false); const settings = d.targetType === 'settings';
  const done = (d2?: Partial<Clash>) => { const x = repo.tx(); x.update('clash', c.id, { ...d2, done: new Date().toISOString() }); return x; };
  const other = d.other, used = settings ? Object.fromEntries(Object.keys((other?.d ?? {}) as object).map((k) => [k, (r.d as unknown as Record<string, unknown>)[k]])) : (r.d as object);
  const swap = () => run(async () => { const x = done({ other: { d: used, deleted: !!r.deletedAt } }); if (settings) x.settings(other!.d as object); else { if (WITH_HISTORY.has(r.type)) x.create('history', { targetId: r.id, ofRev: r.rev, at: r.updatedAt, data: r.d }); x.adopt(r.id, other!.d, other!.deleted); } await x.commit(); }, t('The other version is in use now.'));
  const keep = () => run(async () => { await done().commit(); }, t('Done')); const diff = other ? differences(app, used, other.d as object) : [];
  return <div className="card stack"><div className="row between"><b>{settings ? t('Business details') : <U>{titleOf(r, t, repo)}</U>}</b><Badge>{t(TYPE_LABEL[d.targetType] ?? 'Record')}</Badge></div>
    {d.kind === 'edited' && other && <><span>{other.deleted && !r.deletedAt ? t('One device had moved it to the trash, the other had changed it. It was kept.') : t('The later version is in use.')}</span>{open && <div className="scroll"><table><thead><tr><th>{t('Field')}</th><th>{t('In use')}</th><th>{t('Other version')}</th></tr></thead><tbody>{other.deleted !== !!r.deletedAt && <tr><td>{t('Trash')}</td><td>{r.deletedAt ? t('Yes') : t('No')}</td><td>{other.deleted ? t('Yes') : t('No')}</td></tr>}{diff.map((x) => <tr key={x.label}><td>{x.label}</td><td><U>{x.a}</U></td><td><U>{x.b}</U></td></tr>)}</tbody></table></div>}
      <div className="row">{!open && <Btn kind="pri" onClick={() => setOpen(true)}>{t('Compare')}</Btn>}<Btn onClick={keep}>{t('Keep the one in use')}</Btn>{open && <Btn onClick={swap}>{t('Use the other version')}</Btn>}{!settings && <Btn onClick={() => go(routeFor(r))}>{t('Open')}</Btn>}</div></>}
    {d.kind !== 'edited' && <><span>{d.kind === 'kept' ? t('It was deleted on one device while the other still worked with it, so it was kept.') : d.kind === 'number' ? (d.now === d.was ? t('The number {a} was given out twice, on two issued quotations. Both keep it.', { a: d.was ?? '' }) : t('Both devices gave out the number {a}. This one is now {b}.', { a: d.was ?? '', b: d.now ?? '' })) : t('The same step was recorded on both devices. It counts once.')}</span><div className="row"><Btn kind="pri" onClick={keep}>{t('Understood')}</Btn>{!settings && <Btn onClick={() => go(routeFor(r))}>{t('Open')}</Btn>}</div></>}</div>;
}
