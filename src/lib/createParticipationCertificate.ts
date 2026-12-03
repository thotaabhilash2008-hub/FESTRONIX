import type { PDFDocument, PDFPage } from 'pdf-lib';

const TEMPLATE_URL = '/certificates/Participation.pdf';
const NAME_LINE_TOP = 283.9;
const NAME_LINE_GAP = 9;
const NAME_LINE_WIDTH = 416.1;
const NAME_LINE_X = (841.89 - NAME_LINE_WIDTH) / 2;

async function drawUnicodeName(pdfDocument: PDFDocument, page: PDFPage, name: string): Promise<void> {
  const scale = 6;
  const logicalHeight = 50;
  const canvas = window.document.createElement('canvas');
  canvas.width = Math.ceil(NAME_LINE_WIDTH * scale);
  canvas.height = logicalHeight * scale;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot render the participant name into the certificate.');

  let fontSize = 25;
  const minimumSize = 8;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  do {
    context.font = `700 ${fontSize * scale}px Arial, sans-serif`;
    if (context.measureText(name).width <= canvas.width - 24) break;
    fontSize -= 1;
  } while (fontSize >= minimumSize);

  context.fillStyle = '#141414';
  // Canvas scales the final line horizontally to this maximum width if even
  // the minimum font size is too wide, keeping every eligible name on one line.
  context.fillText(name, canvas.width / 2, canvas.height / 2, canvas.width - 24);
  const image = await pdfDocument.embedPng(canvas.toDataURL('image/png'));
  const logicalY = page.getHeight() - NAME_LINE_TOP + NAME_LINE_GAP - logicalHeight / 2;
  page.drawImage(image, { x: NAME_LINE_X, y: logicalY, width: NAME_LINE_WIDTH, height: logicalHeight });
}

export async function createParticipationCertificate(participantName: string, officialTemplateBytes?: Uint8Array): Promise<Uint8Array> {
  const { PDFDocument, rgb, StandardFonts } = await import('pdf-lib');
  const name = participantName.trim().replace(/\s+/g, ' ').normalize('NFC');
  if (!name) throw new Error('A participant name is required to create the certificate.');

  let templateBytes = officialTemplateBytes;
  if (!templateBytes) {
    const response = await fetch(TEMPLATE_URL, { cache: 'force-cache' });
    if (!response.ok) throw new Error('The official certificate template could not be loaded. Try again later.');
    templateBytes = new Uint8Array(await response.arrayBuffer());
  }

  const template = await PDFDocument.load(templateBytes);
  const page = template.getPage(0);
  const font = await template.embedFont(StandardFonts.HelveticaBold);
  const maximumSize = 25;
  const minimumSize = 8;
  try {
    const fittedSize = Math.min(maximumSize, NAME_LINE_WIDTH / font.widthOfTextAtSize(name, 1));
    if (fittedSize < minimumSize) {
      await drawUnicodeName(template, page, name);
      return template.save({ useObjectStreams: false });
    }
    const fontSize = Math.max(minimumSize, fittedSize);
    const textWidth = font.widthOfTextAtSize(name, fontSize);
    const y = page.getHeight() - NAME_LINE_TOP + NAME_LINE_GAP;
    page.drawText(name, { x: (page.getWidth() - textWidth) / 2, y, size: fontSize, font, color: rgb(0.08, 0.08, 0.08), maxWidth: NAME_LINE_WIDTH });
  } catch (error) {
    // Some names contain characters that Helvetica cannot encode. Render the
    // same name through the browser canvas fallback instead of aborting the
    // entire certificate archive.
    await drawUnicodeName(template, page, name);
  }
  return template.save({ useObjectStreams: false });
}

export function createCertificatePdfBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}
