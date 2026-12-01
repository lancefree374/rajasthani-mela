import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import type { TicketRecord } from "@/lib/ticket-data";
import { qrPanelForDay, type TicketTemplate } from "@/lib/ticket-templates";

export interface QrPanel {
  centerX: number;
  centerYFromTop: number;
  width: number;
  height: number;
}

export async function generateTicketPdf(records: TicketRecord[], template: TicketTemplate): Promise<Uint8Array> {
  const panel = qrPanelForDay(template.day);
  return generateTicketPdfFromArtwork(records, template.file, panel, {
    qrSize: template.kind === "member_named" ? 134 : 156,
    includeName: template.kind === "member_named",
  });
}

export async function generateParkingPdf(records: TicketRecord[]): Promise<Uint8Array> {
  return generateTicketPdfFromArtwork(records, "parking square new.pdf", {
    centerX: 384,
    centerYFromTop: 350,
    width: 590,
    height: 500,
  }, { qrSize: 300, includeName: false });
}

/** Vendor uses the existing Rajasthani Mela committee artwork, with its blank
 * central panel and category banner. The source JPEG remains unmodified. */
export async function generateVendorPdf(records: TicketRecord[], qrBuffers?: Uint8Array[]): Promise<Uint8Array> {
  if (!records.length) throw new Error("There are no Vendor IDs to print.");
  if (qrBuffers && qrBuffers.length !== records.length) throw new Error("Vendor QR image count does not match its badge records.");
  const artwork = await fs.readFile(path.join(process.cwd(), "public", "exe-committee.jpeg"));
  const output = await PDFDocument.create();
  const image = await output.embedJpg(artwork);
  const scale = 0.5;
  const pageWidth = image.width * scale;
  const pageHeight = image.height * scale;
  const pagePanel = { left: 92, top: 449, width: 377, height: 149 };
  const qrSize = 112;
  const qrX = pageWidth / 2 - qrSize / 2;
  const qrY = pageHeight - (pagePanel.top + pagePanel.height / 2) - qrSize / 2;
  const font = await output.embedFont(StandardFonts.TimesRomanBold);

  for (let offset = 0; offset < records.length; offset += 50) {
    const batch = records.slice(offset, offset + 50);
    const qrs = await Promise.all(batch.map(async (record, index) => output.embedPng(qrBuffers?.[offset + index] ?? await QRCode.toBuffer(record.regNum, {
      type: "png", errorCorrectionLevel: "H", margin: 4, width: 512,
      color: { dark: "#000000", light: "#ffffff" },
    }))));
    batch.forEach((_, index) => {
      const page = output.addPage([pageWidth, pageHeight]);
      page.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });
      // Cover the existing two-line role title while preserving its gold frame.
      page.drawRectangle({ x: 105, y: 42, width: pageWidth - 210, height: 45, color: rgb(0.19, 0.015, 0.035) });
      const title = "VENDOR";
      const titleSize = 22;
      page.drawText(title, {
        x: (pageWidth - font.widthOfTextAtSize(title, titleSize)) / 2,
        y: 54,
        size: titleSize,
        font,
        color: rgb(0.96, 0.76, 0.2),
      });
      page.drawImage(qrs[index], { x: qrX, y: qrY, width: qrSize, height: qrSize });
    });
  }
  return output.save({ useObjectStreams: true });
}

export async function generateTicketPdfFromArtwork(
  records: TicketRecord[],
  artworkFile: string,
  panel: QrPanel,
  options: { qrSize?: number; includeName?: boolean } = {},
): Promise<Uint8Array> {
  if (!records.length) throw new Error("There are no QR IDs assigned to this ticket template.");
  const templateBytes = await fs.readFile(path.join(process.cwd(), "public", artworkFile));
  const output = await PDFDocument.create();
  const [background] = await output.embedPdf(templateBytes, [0]);
  const pageWidth = background.width;
  const pageHeight = background.height;
  const panelLeft = panel.centerX - panel.width / 2;
  const panelTop = panel.centerYFromTop - panel.height / 2;
  if (
    ![panel.centerX, panel.centerYFromTop, panel.width, panel.height].every(Number.isFinite) ||
    panelLeft < 0 || panelTop < 0 || panelLeft + panel.width > pageWidth || panelTop + panel.height > pageHeight
  ) throw new Error(`The QR panel is outside the ${artworkFile} page bounds.`);
  const includeName = options.includeName ?? false;
  const qrSize = Math.min(options.qrSize ?? 156, panel.height * 0.82, panel.width * 0.82);
  if (!Number.isFinite(qrSize) || qrSize <= 0) throw new Error(`The QR size is invalid for ${artworkFile}.`);
  const centerYFromTop = panel.centerYFromTop + (includeName ? 14 : 0);
  const x = panel.centerX - qrSize / 2;
  const y = pageHeight - centerYFromTop - qrSize / 2;
  const font = includeName ? await output.embedFont(StandardFonts.HelveticaBold) : undefined;

  for (let offset = 0; offset < records.length; offset += 50) {
    const batch = records.slice(offset, offset + 50);
    const qrImages = await Promise.all(batch.map(async (record) => output.embedPng(await QRCode.toBuffer(record.regNum, {
      type: "png", errorCorrectionLevel: "H", margin: 1, width: 256,
      color: { dark: "#000000", light: "#ffffff" },
    }))));
    batch.forEach((record, index) => {
      const page = output.addPage([pageWidth, pageHeight]);
      page.drawPage(background, { x: 0, y: 0, width: pageWidth, height: pageHeight });
      if (font && includeName) {
        const maxWidth = panel.width * 0.9;
        let fontSize = 15;
        while (font.widthOfTextAtSize(record.name, fontSize) > maxWidth && fontSize > 7) fontSize -= 0.5;
        if (font.widthOfTextAtSize(record.name, fontSize) > maxWidth) {
          throw new Error(`Attendee name is too long to print on the ticket: ${record.regNum}.`);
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
      page.drawImage(qrImages[index], { x, y, width: qrSize, height: qrSize });
    });
  }

  return output.save({ useObjectStreams: true });
}
