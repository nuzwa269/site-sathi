import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { Codec } from '../ui/codec';
import type { Fonts } from './pdf';
import { renderPdf } from './pdf';
/** Exported copies of issued drawings carry their revision, status and date. The stored original is not touched. */
export async function stampIssued(bytes: Uint8Array, mime: string, label: string, codec: Codec, fonts: Fonts): Promise<{ bytes: Uint8Array; mime: string; ext: string }> {
  if (mime === 'application/pdf') {
    const d = await PDFDocument.load(bytes, { updateMetadata: false }); d.registerFontkit(fontkit); const clean = label.replace(/[^\x20-\x7e·]/g, '?'); const f = await d.embedFont(fonts.sans, { subset: false });
    for (const p of d.getPages()) { const w = f.widthOfTextAtSize(clean, 9); p.drawRectangle({ x: 8, y: 6, width: w + 12, height: 16, color: rgb(1, 1, 1), borderColor: rgb(0.7, 0.15, 0.1), borderWidth: 1 }); p.drawText(clean, { x: 14, y: 10.5, size: 9, font: f, color: rgb(0.7, 0.15, 0.1) }); }
    return { bytes: await d.save(), mime, ext: 'pdf' };
  }
  const p = await codec.clean(bytes, mime, 3000); return { bytes: await renderPdf({ title: label, lang: 'en', head: [], foot: label, page: (a, b) => `${a} / ${b}`, blocks: [{ t: 'img', ...p, maxH: 640 }] }, fonts), mime: 'application/pdf', ext: 'pdf' };
}
