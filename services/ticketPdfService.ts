import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// pdf-lib's standard fonts only encode WinAnsi — drop diacritics and any
// characters outside that set so names never throw mid-render.
function safe(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function wrap(text: string, max: number) {
  const words = safe(text).split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length > max && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

const GREEN = rgb(0, 0.19, 0.09);
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.45, 0.45, 0.42);

export const ticketPdfService = {
  // One-page ticket: details on the left, big QR on the right.
  async build(params: {
    eventName: string;
    when: string;
    venueName?: string;
    holderName: string;
    ticketType: string;
    ticketCode: string;
    qrPng: Buffer;
  }): Promise<Buffer> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([460, 300]);
    const { width, height } = page.getSize();
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const regular = await doc.embedFont(StandardFonts.Helvetica);

    // Header band
    page.drawRectangle({ x: 0, y: height - 46, width, height: 46, color: GREEN });
    page.drawText("SERENART", { x: 24, y: height - 32, size: 14, font: bold, color: rgb(1, 1, 1) });
    page.drawText("TICKET", { x: width - 80, y: height - 32, size: 12, font: bold, color: rgb(1, 1, 1) });

    // QR right-hand side
    const qr = await doc.embedPng(params.qrPng);
    const qrSize = 130;
    page.drawImage(qr, { x: width - qrSize - 32, y: height - 46 - qrSize - 24, width: qrSize, height: qrSize });

    // Details, top-down (PDF origin is bottom-left)
    let y = height - 72;
    const row = (label: string, value: string, maxChars = 38) => {
      for (const line of wrap(value, maxChars)) {
        page.drawText(label, { x: 24, y, size: 8, font: regular, color: MUTED });
        page.drawText(line, { x: 24, y: y - 13, size: 11, font: bold, color: INK });
        y -= 34;
        label = "";
      }
    };

    row("EVENT", params.eventName);
    row("WHEN", params.when);
    if (params.venueName) row("WHERE", params.venueName);
    row("TICKET HOLDER", params.holderName);
    row("TYPE", params.ticketType);
    row("TICKET CODE", params.ticketCode);

    page.drawText("Show this ticket — or just the code — at the door.", {
      x: 24,
      y: 18,
      size: 8,
      font: regular,
      color: MUTED,
    });

    return Buffer.from(await doc.save());
  },
};
