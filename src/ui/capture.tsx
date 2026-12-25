import { useEffect, useRef, useState } from 'react';
import { go, useApp, useDraft, useRoute } from './ctx';
import { Badge, Btn, Icon, Input, opt, Sheet, To, U } from './kit';
import { addFileClip, addTextClip, classify, findDuplicate, place, type Target, titleFrom, zonePath } from '../domain/ops';
import { projectName } from '../domain/repo';
import { admitFiles, type Admitted, type Rejected } from '../media/admit';
import { tempVideo } from '../media/tempVideo';
import { REJECT } from '../i18n/errors';
import type { ClipKind } from '../core/schema';
import { takeShared } from './share';
import { folderLabel } from './labels';

export const KINDS: { key: ClipKind; label: string }[] = [{ key: 'text', label: 'Text' }, { key: 'instruction', label: 'Instruction' }, { key: 'link', label: 'Link' }, { key: 'measurement', label: 'Measurement note' }, { key: 'price', label: 'Price note' }];
/** Where a new item goes. Taken from the page the operator is on; anywhere else it is the Inbox, never the previous client. */
export function useHere(): Target { const r = useRoute(); const { repo } = useApp(); if (r.parts[0] === 'project' && repo.live('project', r.parts[1])) { const z = r.query.get('room') ?? undefined; return { projectId: r.parts[1], ...(z && repo.live('zone', z) ? { zoneId: z } : {}) }; } if (r.parts[0] === 'order') { const o = repo.live('order', r.parts[1]); if (o) return { projectId: o.d.projectId, orderId: o.id, zoneId: o.d.zoneId }; } return {}; }
export function TargetPicker({ v, on }: { v: Target; on: (t: Target) => void }) {
  const { repo, t } = useApp(); const ps = repo.list('project').filter((p) => !p.d.archived || p.id === v.projectId);
  return <div className="grid3"><Input f={{ k: 'p', label: 'Save to', type: 'select', none: 'Inbox', options: opt(ps, projectName) }} v={v.projectId} on={(x) => on(x ? { projectId: String(x) } : {})} />
    {v.projectId && <Input f={{ k: 'z', label: 'Room or zone', type: 'select', none: 'Whole project', options: repo.list('zone', v.projectId).map((z) => ({ key: z.id, label: zonePath(repo, z.id), raw: true })) }} v={v.zoneId} on={(x) => on({ ...v, zoneId: x ? String(x) : undefined })} />}
    {v.projectId && <Input f={{ k: 'f', label: 'Folder', type: 'select', none: 'No folder', options: repo.list('folder').map((f) => ({ key: f.id, label: folderLabel(f, t), raw: true })) }} v={v.folderId} on={(x) => on({ ...v, folderId: x ? String(x) : undefined })} />}</div>;
}
interface FileItem { a: Admitted; title: string; keep: boolean }
export function CaptureSheet() {
  const { add, repo, t, codec, run, toast } = useApp(); const [mode, setMode] = useState(add.mode ?? ''); const [target, setTarget] = useState<Target>(add.target ?? {});
  const [d, setD, clear, changed] = useDraft('capture', { text: '', title: '', kind: '' as ClipKind | '', tags: [] as string[], html: '' }); const [files, setFiles] = useState<FileItem[]>([]); const [bad, setBad] = useState<Rejected[]>([]); const [vids, setVids] = useState<File[]>([]); const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false); const [dup, setDup] = useState<string | null>(null); const [clipMsg, setClipMsg] = useState('');
  const cam = useRef<HTMLInputElement>(null), pic = useRef<HTMLInputElement>(null), file = useRef<HTMLInputElement>(null); const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (mode === 'text') box.current?.focus(); }, [mode]);
  const take = async (list: FileList | File[] | null, source: string) => { if (!list?.length) return; setBusy(true); setFailed(false); try { const r = await admitFiles([...list], codec); setFiles((o) => [...o, ...r.admitted.map((a) => ({ a, title: a.name.replace(/\.\w{1,5}$/, ''), keep: true }))]); setBad(r.rejected); setVids(r.videos); setMode(source); } finally { setBusy(false); } };
  useEffect(() => { const s = takeShared(); if (!s) return; if (s.text) setD((o) => ({ ...o, text: s.text })); void take(s.files, 'share'); }, []);  
  const paste = async () => { setMode('text'); setClipMsg(''); try { if (navigator.clipboard?.read) { const items = await navigator.clipboard.read(); const fs: File[] = []; let txt = ''; for (const it of items) { for (const ty of it.types) if (ty.startsWith('image/')) fs.push(new File([await it.getType(ty)], 'pasted', { type: ty })); if (it.types.includes('text/plain')) txt += await (await it.getType('text/plain')).text(); } if (fs.length) await take(fs, 'paste'); if (txt) setD((o) => ({ ...o, text: o.text ? `${o.text}\n${txt}` : txt })); if (!fs.length && !txt) setClipMsg('The clipboard is empty.'); } else if (navigator.clipboard?.readText) { const txt = await navigator.clipboard.readText(); setD((o) => ({ ...o, text: o.text ? `${o.text}\n${txt}` : txt })); } else setClipMsg('Paste into the box below.'); } catch { setClipMsg('The browser did not allow reading the clipboard. Long-press the box below and choose Paste.'); } };
  const onPaste = (e: React.ClipboardEvent) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); void take(fs, 'paste'); } const h = e.clipboardData.getData('text/html'); if (h) setD((o) => ({ ...o, html: h.slice(0, 20000) })); };
  const kind = d.kind || (d.text.trim() ? classify(d.text) : 'text'); const [keepFormat, setKeep] = useState(false);
  const save = async (separate = false) => {
    if (!separate) { const x = (d.text.trim() && findDuplicate(repo, { text: d.text }, target.projectId)) || files.filter((f) => f.keep).map((f) => findDuplicate(repo, { text: '', asset: f.a.digest })).find(Boolean); if (x) { setDup(x.id); return; } }
    setBusy(true); setFailed(false); const tx = repo.tx(); const ids: string[] = [];
    try {
      if (d.text.trim()) ids.push(addTextClip(tx, d.text, { kind, title: d.title, target, tags: d.tags, source: mode === 'text' ? 'typed' : mode, ...(keepFormat && d.html ? { html: d.html } : {}) }).id);
      for (const f of files) if (f.keep) ids.push(addFileClip(tx, f.a, { title: f.title, source: mode, target, thumb: f.a.image ? await codec.thumb(f.a) : null, tags: d.tags }).id);
      if (!ids.length) { toast(t('There is nothing to save yet.')); setBusy(false); return; }
      const undo = await tx.commit(); clear(); add.close(); toast(ids.length > 1 ? t('{n} items saved', { n: ids.length }) : t('Saved'), undo);
    } catch (e) { setFailed(true); setBusy(false); await run(() => Promise.reject(e)); }
  };
  const link = async () => { if (!dup) return; const tx = repo.tx(); if (target.projectId) place(tx, dup, target); await run(async () => { await tx.commit(); clear(); add.close(); }, t('Linked the existing item')); };
  const rescue = () => { const parts = [d.title, d.text].filter(Boolean).join('\n'); const b = files[0] && !parts ? new Blob([files[0].a.bytes as Uint8Array<ArrayBuffer>], { type: files[0].a.mime }) : new Blob([parts], { type: 'text/plain' }); const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = files[0] && !parts ? `sitesathi-draft.${files[0].a.ext}` : 'sitesathi-draft.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 30000); };
  const goto = (p: string) => { add.close(); go(p); };
  const pickers = <><input ref={cam} type="file" accept="image/*" capture="environment" hidden data-testid="cam" onChange={(e) => { void take(e.target.files, 'camera'); e.target.value = ''; }} /><input ref={pic} type="file" accept="image/*" multiple hidden data-testid="gallery" onChange={(e) => { void take(e.target.files, 'gallery'); e.target.value = ''; }} /><input ref={file} type="file" multiple hidden data-testid="file" onChange={(e) => { void take(e.target.files, 'file'); e.target.value = ''; }} /></>;
  const p = target.projectId;
  return <Sheet title={t('Add')} onClose={add.close} footer={mode ? <><Btn kind="pri" disabled={busy} onClick={() => save()}>{failed ? t('Retry') : t('Save')}</Btn>{failed && <Btn onClick={rescue}>{t('Export the draft')}</Btn>}<Btn onClick={() => { setMode(''); }}>{t('Add something else')}</Btn></> : undefined}>
    {pickers}
    {!mode && <><div className="addgrid">
      <Btn icon="paste" onClick={paste}>{t('Paste')}</Btn><Btn icon="camera" onClick={() => cam.current?.click()}>{t('Camera')}</Btn><Btn icon="image" onClick={() => pic.current?.click()}>{t('Gallery')}</Btn><Btn icon="file" onClick={() => file.current?.click()}>{t('File')}</Btn>
      <Btn icon="ruler" onClick={() => (p ? goto(`project/${p}/measurements?new=1${target.zoneId ? `&room=${target.zoneId}` : ''}`) : setMode('pickm'))}>{t('Measurement')}</Btn><Btn icon="note" onClick={() => setMode('text')}>{t('Note')}</Btn><Btn icon="order" onClick={() => (p ? goto(`project/${p}/orders?new=1${target.zoneId ? `&room=${target.zoneId}` : ''}`) : setMode('picko'))}>{t('Order')}</Btn><Btn icon="video" onClick={() => goto('video')}>{t('Temporary video')}</Btn><Btn icon="person" onClick={() => goto('people?new=client')}>{t('New client')}</Btn><Btn icon="person" onClick={() => goto('employees?new=1')}>{t('New employee')}</Btn></div>
      <p className="muted small">{p ? <>{t('Saves to')} <U>{projectName(repo.get('project', p)!)}</U>{target.zoneId && <><To /><U>{zonePath(repo, target.zoneId)}</U></>}</> : t('Saves to the Inbox. You can sort it later.')}</p>{changed && <Btn onClick={() => setMode('text')}>{t('Continue the unsaved note')}</Btn>}</>}
    {(mode === 'pickm' || mode === 'picko') && <><p>{t('A measurement or an order belongs to a project. Which one?')}</p><div className="list">{repo.list('project').filter((x) => !x.d.archived).map((x) => <button type="button" className="item" key={x.id} onClick={() => goto(`project/${x.id}/${mode === 'pickm' ? 'measurements' : 'orders'}?new=1`)}><U>{projectName(x)}</U></button>)}</div>{!repo.list('project').length && <Btn onClick={() => goto('projects?new=1')}>{t('New project')}</Btn>}</>}
    {mode && !mode.startsWith('pick') && <>
      {failed && <div className="note bad" role="alert">{t('Not saved. Your draft is still here. Try again or export it.')}</div>}
      <div onPaste={onPaste} className="stack">{clipMsg && <div className="note">{t(clipMsg)}</div>}
        <label className="f"><span>{t('Text')}</span><textarea ref={box} data-autofocus aria-label={t('Text')} dir="auto" value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} /></label></div>
      {d.text.trim() && <div className="grid2"><Input f={{ k: 'kind', label: 'Type', type: 'select', options: KINDS, hint: 'This is a suggestion. Change it if it is wrong.' }} v={kind} on={(x) => setD({ ...d, kind: x as ClipKind })} /><Input f={{ k: 'title', label: 'Title', hint: 'Optional' }} v={d.title || ''} on={(x) => setD({ ...d, title: String(x) })} /></div>}
      {d.html && <label className="check"><input type="checkbox" checked={keepFormat} onChange={(e) => setKeep(e.target.checked)} /><span>{t('Keep the original formatting as well')}</span></label>}
      {kind === 'price' && d.text.trim() && <p className="muted small">{t('A price in a note is not recorded as a payment or a rate.')}</p>}
      {files.map((f, i) => <div className="card row nowrap" key={i}><FilePreview a={f.a} /><div className="grow stack"><Input f={{ k: 't', label: 'Title' }} v={f.title} on={(x) => setFiles(files.map((y, j) => (j === i ? { ...y, title: String(x) } : y)))} />{f.a.stillOnly && <Badge k="warn">{t('Still picture only')}</Badge>}</div><Btn icon="close" label={t('Remove')} kind="plain" onClick={() => setFiles(files.filter((_, j) => j !== i))} /></div>)}
      {bad.map((b, i) => <div className="note bad" key={i} role="alert"><U>{b.name}</U>: {t(REJECT[b.reason] ?? REJECT.unknown!)}</div>)}
      {vids.length > 0 && <div className="note warn stack" role="alert"><span>{t('{n} video was not saved. Site Sathi never stores video. You can watch it once in a temporary view.', { n: vids.length })}</span><div className="row"><Btn icon="video" onClick={() => { tempVideo.start(vids[0]!, repo.settings.videoMinutes); setVids([]); goto('video'); }}>{t('Open temporary view')}</Btn><Btn onClick={() => setVids([])}>{t('Dismiss')}</Btn></div></div>}
      <div className="row"><Btn icon="camera" onClick={() => cam.current?.click()}>{t('Camera')}</Btn><Btn icon="image" onClick={() => pic.current?.click()}>{t('Gallery')}</Btn><Btn icon="file" onClick={() => file.current?.click()}>{t('File')}</Btn>{busy && <span role="status">{t('Checking…')}</span>}</div>
      <TargetPicker v={target} on={setTarget} />
      <Input f={{ k: 'tags', label: 'Tags', type: 'tags', hint: 'Separate with commas' }} v={d.tags} on={(x) => setD({ ...d, tags: x as string[] })} />
      {dup && <div className="note warn stack" role="alert"><b>{t('This is already saved')}</b><U>{repo.get('clip', dup)?.d.title || titleFrom(d.text)}</U><div className="row"><Btn onClick={link}>{t('Link existing')}</Btn><Btn onClick={() => { setDup(null); void save(true); }}>{t('Save separately')}</Btn></div></div>}
    </>}
  </Sheet>;
}
export function FilePreview({ a }: { a: Admitted }) { const [u, set] = useState<string | null>(null); useEffect(() => { if (!a.image) return; const x = URL.createObjectURL(new Blob([a.bytes as Uint8Array<ArrayBuffer>], { type: a.mime })); set(x); return () => URL.revokeObjectURL(x); }, [a]); return u ? <img className="thumb" src={u} alt="" /> : <span className="thumb">{a.ext.toUpperCase()}</span>; }
export { Icon };
