import PDFDocument from 'pdfkit';

import '../../common/pdf-fonts';
import { PdfLine } from './itinerary-pdf-content';

/**
 * ITN-28: HOW the lines are drawn, using pdfkit with its standard fonts.
 *
 * Standard PDF fonts can only draw English and Western European characters
 * (plus a few symbols such as € and “”). Anything else (e.g. Arabic) would
 * print as garbage, so it is replaced with "?" to keep the output readable.
 */

// Characters the standard fonts (WinAnsi encoding) can draw.
const DRAWABLE =
  /[\u0020-\u007E\u00A0-\u00FF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]/;

export function toDrawableText(text: string): string {
  return Array.from(text.replace(/[\r\n\t]+/g, ' '))
    .map((char) => (DRAWABLE.test(char) ? char : '?'))
    .join('');
}

const STYLES: Record<
  PdfLine['kind'],
  { font: string; size: number; indent: number; gapBefore: number }
> = {
  title: { font: 'Helvetica-Bold', size: 20, indent: 0, gapBefore: 0 },
  subtitle: { font: 'Helvetica', size: 11, indent: 0, gapBefore: 4 },
  day: { font: 'Helvetica-Bold', size: 13, indent: 0, gapBefore: 14 },
  section: { font: 'Helvetica-Bold', size: 10, indent: 12, gapBefore: 6 },
  item: { font: 'Helvetica', size: 10, indent: 24, gapBefore: 2 },
  note: { font: 'Helvetica-Oblique', size: 9, indent: 24, gapBefore: 1 },
};

/**
 * Builds the whole PDF in memory and returns it. Building it fully before
 * sending means a failure gives a proper error, never half a file.
 * pdfkit starts new pages automatically when the text reaches the bottom.
 */
export function renderPdf(
  lines: PdfLine[],
  title: string,
  options: { compress?: boolean } = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      compress: options.compress ?? true,
      info: {
        Title: toDrawableText(title),
        Creator: 'Travel Planning Platform',
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    for (const line of lines) {
      const style = STYLES[line.kind];
      doc.moveDown(style.gapBefore / 10);
      doc
        .font(style.font)
        .fontSize(style.size)
        .text(
          toDrawableText(line.text),
          doc.page.margins.left + style.indent,
          undefined,
          {
            width:
              doc.page.width -
              doc.page.margins.left -
              doc.page.margins.right -
              style.indent,
          },
        );
    }
    doc.end();
  });
}
