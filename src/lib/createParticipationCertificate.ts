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
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  do {
    context.font = `700 ${fontSize * scale}px Arial, sans-serif`;
    if (context.measureText(name).width <= canvas.width - 24) break;
    fontSize -= 1;
  } while (fontSize >= 11);
  if (fontSize < 11 || context.measureText(name).width > canvas.width - 24) {
    throw new Error('This name is too long to fit clearly on the certificate. Contact the organizers to correct it.');
  }

  context.fillStyle = '#141414';
  context.fillText(name, canvas.width / 2, canvas.height / 2, canvas.width - 24);
  const image = await pdfDocument.embedPng(canvas.toDataURL('image/png'));
  const logicalY = page.getHeight() - NAME_LINE_TOP + NAME_LINE_GAP - logicalHeight / 2;
  page.drawImage(image, { x: NAME_LINE_X, y: logicalY, width: NAME_LINE_WIDTH, height: logicalHeight });
}

export async function createParticipationCertificate(participantName: string): Promise<Uint8Array> {
  const { PDFDocument, rgb, StandardFonts } = await import('pdf-lib');
  const name = participantName.trim().replace(/\s+/g, ' ').normalize('NFC');
  if (!name || name.length > 120) throw new Error('Enter the participant name (up to 120 characters).');

  const response = await fetch(TEMPLATE_URL, { cache: 'force-cache' });
  if (!response.ok) throw new Error('The official certificate template could not be loaded. Try again later.');

  const template = await PDFDocument.load(await response.arrayBuffer());
  const page = template.getPage(0);
  const font = await template.embedFont(StandardFonts.HelveticaBold);
  const maximumSize = 25;
  const minimumSize = 11;
  try {
    const fontSize = Math.max(minimumSize, Math.min(maximumSize, NAME_LINE_WIDTH / font.widthOfTextAtSize(name, 1)));
    if (font.widthOfTextAtSize(name, fontSize) > NAME_LINE_WIDTH) {
      throw new Error('This name is too long to fit clearly on the certificate. Contact the organizers to correct it.');
    }
    const textWidth = font.widthOfTextAtSize(name, fontSize);
    const y = page.getHeight() - NAME_LINE_TOP + NAME_LINE_GAP;
    page.drawText(name, { x: (page.getWidth() - textWidth) / 2, y, size: fontSize, font, color: rgb(0.08, 0.08, 0.08), maxWidth: NAME_LINE_WIDTH });
  } catch (error) {
    if (error instanceof Error && error.message.includes('too long')) throw error;
    await drawUnicodeName(template, page, name);
  }
  return template.save({ useObjectStreams: false });
}

export function createCertificatePdfBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}
