import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import type { TicketRecord } from "@/lib/ticket-data";
import { qrPanelForDay, type TicketTemplate } from "@/lib/ticket-templates";

export async function generateTicketPdf(records: TicketRecord[], template: TicketTemplate): Promise<Uint8Array> {
  if (!records.length) throw new Error("There are no QR IDs assigned to this ticket template.");
  const templateBytes = await fs.readFile(path.join(process.cwd(), "public", template.file));
  const output = await PDFDocument.create();
  const [background] = await output.embedPdf(templateBytes, [0]);
  const pageWidth = background.width;
  const pageHeight = background.height;
  const panel = qrPanelForDay(template.day);
  const namedMember = template.kind === "member_named";
  const qrSize = Math.min(namedMember ? 134 : 156, panel.height * (namedMember ? 0.72 : 0.82), panel.width * 0.82);
  const centerYFromTop = panel.centerYFromTop + (namedMember ? 14 : 0);
  const x = panel.centerX - qrSize / 2;
  const y = pageHeight - centerYFromTop - qrSize / 2;
  const font = namedMember ? await output.embedFont(StandardFonts.HelveticaBold) : undefined;

  for (const record of records) {
    const qrBytes = await QRCode.toBuffer(record.regNum, {
      type: "png",
      errorCorrectionLevel: "H",
      margin: 1,
      width: 256,
      color: { dark: "#000000", light: "#ffffff" },
    });
    const qrImage = await output.embedPng(qrBytes);
    const page = output.addPage([pageWidth, pageHeight]);
    page.drawPage(background, { x: 0, y: 0, width: pageWidth, height: pageHeight });
    if (font && namedMember) {
      const maxWidth = panel.width * 0.9;
      let fontSize = 15;
      while (font.widthOfTextAtSize(record.name, fontSize) > maxWidth && fontSize > 7) fontSize -= 0.5;
      if (font.widthOfTextAtSize(record.name, fontSize) > maxWidth) {
        throw new Error(`Attendee name is too long to print on the Member ticket: ${record.regNum}.`);
      }
      const textWidth = font.widthOfTextAtSize(record.name, fontSize);
      const panelTop = panel.centerYFromTop - panel.height / 2;
      page.drawText(record.name, {
        x: panel.centerX - textWidth / 2,
        y: pageHeight - panelTop - 25,
        size: fontSize,
        font,
        color: rgb(0.12, 0.08, 0.08),
      });
    }
    page.drawImage(qrImage, { x, y, width: qrSize, height: qrSize });
  }

  return output.save({ useObjectStreams: true });
}
