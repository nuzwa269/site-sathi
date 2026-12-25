import { describe, expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { inspect, containsVideo, stripMetadata, jpegOrientation, indexOf } from '../src/media/scan';
import { admitFiles, assertStorable } from '../src/media/admit';
import { TempVideoSession } from '../src/media/tempVideo';
import { cat, file, fx, motionPhoto, pdf, VIDEOS } from './fx';

describe('admission policy', () => {
  it.each(['gps.jpg', 'plain.jpg', 'a.png', 'a.webp'])('accepts still %s', (n) => expect(inspect(fx(n)).ok).toBe(true));
  it.each(VIDEOS)('T15 %s is video whatever it is called', async (v) => {
    expect(inspect(fx(v))).toMatchObject({ ok: false, reason: 'video' });
    const r = await admitFiles([file(fx(v), 'photo.jpg', 'image/jpeg')]);
    expect(r.admitted).toHaveLength(0); expect(r.videos).toHaveLength(1);
    expect(() => assertStorable(fx(v))).toThrow('MediaRefused');
  });
  it('refuses animation', () => { for (const n of ['anim.webp', 'anim.png', 'anim.gif']) expect(inspect(fx(n))).toMatchObject({ ok: false, reason: 'animated' }); });
  it('motion photo yields a verified still-only derivative', async () => {
    const m = motionPhoto(); expect(containsVideo(m)).toBe(true); expect(() => assertStorable(m)).toThrow();
    const r = await admitFiles([file(m, 'IMG_1.jpg')]);
    expect(r.admitted[0]).toMatchObject({ stillOnly: true, kind: 'jpeg' }); expect(containsVideo(r.admitted[0]!.bytes)).toBe(false);
    expect(Buffer.from(r.admitted[0]!.bytes).toString('latin1')).not.toContain('MotionPhoto');
  });
  it('video appended to png and webp is dropped', async () => {
    for (const n of ['a.png', 'a.webp']) { const r = await admitFiles([file(cat(fx(n), fx('v.mp4')), n)]); expect(r.admitted[0]!.bytes.length).toBeLessThanOrEqual(fx(n).length); }
  });
  it('plain PDFs pass; embedded media and scripts do not', async () => {
    for (const objStreams of [true, false]) {
      expect(inspect(await pdf({ image: true, objStreams })).ok).toBe(true);
      expect(inspect(await pdf({ attach: fx('v.mp4'), objStreams }))).toMatchObject({ ok: false });
      expect(inspect(await pdf({ attach: fx('v.webm'), objStreams }))).toMatchObject({ ok: false });
      expect(inspect(await pdf({ js: true, objStreams }))).toMatchObject({ ok: false, reason: 'activeContent' });
    }
    expect(inspect(cat(await pdf(), fx('v.mp4')))).toMatchObject({ ok: false });
  });
  it('T14 mixed selection is separated before writing', async () => {
    const r = await admitFiles([file(await pdf(), 'A-02.pdf'), file(fx('v.mp4'), 'site.mp4')]);
    expect(r.admitted.map((a) => a.kind)).toEqual(['pdf']); expect(r.videos.map((v) => v.name)).toEqual(['site.mp4']);
  });
  it('office, cad, text', () => {
    const ct = strToU8('<Types/>');
    expect(inspect(zipSync({ '[Content_Types].xml': ct, 'xl/workbook.xml': ct }))).toMatchObject({ ok: true, kind: 'xlsx' });
    expect(inspect(zipSync({ '[Content_Types].xml': ct, 'ppt/presentation.xml': ct, 'ppt/media/media1.mp4': fx('v.mp4') })).ok).toBe(false);
    expect(inspect(zipSync({ '[Content_Types].xml': ct, 'word/document.xml': ct, 'word/vbaProject.bin': ct }))).toMatchObject({ reason: 'macro' });
    expect(inspect(zipSync({ 'a.mp4': fx('v.mp4') })).ok).toBe(false);
    expect(inspect(strToU8('AC1027\0\0\0'))).toMatchObject({ reason: 'unverifiableCad' });
    expect(inspect(strToU8('0\nSECTION\n2\nENTITIES\n0\nLINE\n0\nENDSEC\n0\nEOF\n'))).toMatchObject({ ok: true, kind: 'dxf' });
    expect(inspect(strToU8('0\nSECTION\n2\nENTITIES\n0\nOLE2FRAME\n0\nEOF\n')).ok).toBe(false);
    expect(inspect(strToU8('قبضہ اور hinge نوٹ'))).toMatchObject({ ok: true, kind: 'text' });
    expect(inspect(strToU8('<svg onload="x"/>'))).toMatchObject({ reason: 'markup' });
    expect(inspect(new Uint8Array([1, 2, 3, 0, 5]))).toMatchObject({ reason: 'unknown' });
  });
  it('client copies carry no location, and stay upright', () => {
    const g = fx('gps.jpg'); expect(jpegOrientation(g)).toBe(6); expect(indexOf(g, 'SynthCam')).toBeGreaterThan(0);
    const s = stripMetadata(g); expect(jpegOrientation(s)).toBe(6); expect(indexOf(s, 'SynthCam')).toBe(-1); expect(inspect(s).ok).toBe(true);
    expect(Buffer.from(s).toString('latin1')).not.toContain('GPS');
  });
});

describe('T16 temporary video session', () => {
  const mk = () => { let w = 1e6, m = 0; let timer: (() => void) | null = null; const revoked: string[] = [];
    const s = new TempVideoSession({ now: () => w, mono: () => m, createURL: () => 'blob:x', revokeURL: (u) => revoked.push(u), setTimer: (f) => (timer = f), clearTimer: () => { timer = null; } });
    return { s, revoked, adv: (a: number, b = a) => { w += a; m += b; }, fire: () => timer?.() }; };
  const v = () => file(fx('v.mp4'), 'v.mp4');
  it('expires from selection, playback does not renew', () => { const t = mk(); t.s.start(v()); expect(t.s.url()).toBe('blob:x'); t.adv(14 * 6e4); expect(t.s.url()).toBe('blob:x'); t.adv(6e4); expect(t.s.url()).toBeNull(); expect(t.revoked).toEqual(['blob:x']); expect(t.s.lastClear).toBe('expired'); });
  it('suspension with frozen monotonic clock still expires; clock moved back ends it', () => { const t = mk(); t.s.start(v()); t.adv(16 * 6e4, 0); expect(t.s.file()).toBeNull(); t.s.start(v()); t.adv(-5e5, 0); expect(t.s.file()).toBeNull(); });
  it('minutes are bounded 1–60', () => { const t = mk(); t.s.start(v(), 500); expect(t.s.remaining()).toBe(60 * 6e4); t.s.start(v(), 0.2); expect(t.s.remaining()).toBe(15 * 6e4); });
  it('hide, pagehide and manual clear tear the player down', () => {
    const t = mk(); const stop = vi.fn(); t.s.onStop(stop);
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' }) as unknown as Document, win = new EventTarget() as unknown as Window;
    t.s.bind(doc, win); t.s.start(v()); (doc as unknown as { visibilityState: string }).visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'));
    expect(t.s.file()).toBeNull(); t.s.start(v()); win.dispatchEvent(new Event('pagehide')); expect(t.s.file()).toBeNull(); t.s.start(v()); t.s.clear(); expect(stop).toHaveBeenCalledTimes(3);
  });
});
