import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
export const fx = (n: string) => new Uint8Array(readFileSync(`tests/fx/${n}`));
export const file = (bytes: Uint8Array, name: string, type = '') => new File([bytes as Uint8Array<ArrayBuffer>], name, { type });
export const VIDEOS = ['mp4', 'mov', '3gp', 'webm', 'mkv', 'avi', 'm2ts', 'mpg', 'flv', 'ogv', 'wmv'].map((e) => `v.${e}`);
export const cat = (...p: Uint8Array[]) => new Uint8Array(Buffer.concat(p));
export async function pdf(opts: { attach?: Uint8Array; js?: boolean; image?: boolean; objStreams?: boolean } = {}) {
  const d = await PDFDocument.create(); const p = d.addPage([300, 300]); p.drawText('A-02 revision B');
  if (opts.image) p.drawImage(await d.embedJpg(fx('plain.jpg')), { x: 10, y: 10, width: 120, height: 80 });
  if (opts.attach) await d.attach(opts.attach, 'clip.bin', { mimeType: 'application/octet-stream' });
  if (opts.js) d.addJavaScript('x', 'app.alert(1)');
  return d.save({ useObjectStreams: opts.objStreams ?? true });
}
/** Synthetic motion photo: still JPEG, XMP marker, MP4 appended. */
export function motionPhoto() {
  const j = fx('plain.jpg'); const x = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0<x GCamera:MotionPhoto="1"/>');
  const seg = new Uint8Array(4 + x.length); seg.set([0xff, 0xe1, (x.length + 2) >> 8, (x.length + 2) & 255]); seg.set(x, 4);
  return cat(j.subarray(0, 2), seg, j.subarray(2), fx('v.mp4'));
}
