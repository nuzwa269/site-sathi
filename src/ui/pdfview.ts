import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export async function openPdf(data: Uint8Array, width: number) {
  const task = pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false, disableAutoFetch: true, stopAtErrors: false, standardFontDataUrl: '/pdffonts/' } as never);
  const d = await task.promise;
  return { n: d.numPages, close: () => { void task.destroy(); }, async render(i: number) { const p = await d.getPage(i); const v0 = p.getViewport({ scale: 1 }); const v = p.getViewport({ scale: (width / v0.width) * Math.min(2, devicePixelRatio || 1) }); const c = document.createElement('canvas'); c.width = v.width; c.height = v.height; c.className = 'pdfpage'; await p.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: v, annotationMode: 0 } as never).promise; return c; } };
}
