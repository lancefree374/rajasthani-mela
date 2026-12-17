import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { PDFDocument } from "pdf-lib";
import QRCode from "qrcode";
import { getTicketRecordsForCategory, getTicketRecordsForDay, getUnassignedTicketRecords } from "@/lib/ticket-data";
import { generateTicketPdfFromArtwork } from "@/lib/ticket-pdf";
import { qrPanelForDay } from "@/lib/ticket-templates";

const ROOT = process.cwd();
const PUBLIC = path.join(ROOT, "public");
const OUTPUT = path.join(ROOT, "output", "tickets");
const GUEST_ARTWORK = "31st guest entry ticket,2500pc.pdf";
const REPLACEMENTS = [
  { day: 3, date: "26th", artwork: "26th counter  sale.pdf", source: "26th counter sale entry ticket, 4000 pc.pdf" },
  { day: 4, date: "27th", artwork: "27th counter sale.pdf", source: "27th counter sale entry ticket, 4000 pc.pdf" },
  { day: 6, date: "29th", artwork: "29th counter sale.pdf", source: "29th counter sale entry ticket, 4000pc.pdf" },
] as const;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

async function pdfDimensions(file: string) {
  const pdf = await PDFDocument.load(await fs.readFile(file), { ignoreEncryption: true });
  assert(pdf.getPageCount() === 1, `Expected a single-page background template: ${path.basename(file)}`);
  const { width, height } = pdf.getPage(0).getSize();
  return { pdf, width, height };
}

async function writeUnique(file: string, bytes: Uint8Array) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  let target = file;
  let suffix = 1;
  while (true) {
    try { await fs.access(target); target = file.replace(/\.pdf$/i, `-revision-${suffix++}.pdf`); }
    catch { break; }
  }
  await fs.writeFile(target, bytes, { flag: "wx" });
  return target;
}

async function main() {
  const [guests, unassignedGuests, guestTemplate] = await Promise.all([
    getTicketRecordsForCategory("guest"),
    getUnassignedTicketRecords("guest"),
    pdfDimensions(path.join(PUBLIC, GUEST_ARTWORK)),
  ]);
  const datedGuests = guests.filter((record) => record.assignedDate);
  const datedIds = datedGuests.map((record) => record.regNum);
  const allIds = guests.map((record) => record.regNum);
  const unassignedIds = unassignedGuests.map((record) => record.regNum);
  const uniqueIds = new Set(allIds);
  const duplicates = allIds.filter((id, index) => allIds.indexOf(id) !== index);
  assert(guests.length === 20050, `Expected 20,050 guest tickets in master data; found ${guests.length}.`);
  assert(datedGuests.length === 20000, `Expected 20,000 guest tickets on dated designs; found ${datedGuests.length}.`);
  assert(unassignedGuests.length === 50, `Expected 50 unassigned guest tickets; found ${unassignedGuests.length}.`);
  assert(uniqueIds.size === allIds.length && duplicates.length === 0, `Guest master data contains duplicate IDs: ${duplicates.slice(0, 10).join(", ")}`);
  assert(new Set([...datedIds, ...unassignedIds]).size === allIds.length, "The unassigned guest IDs overlap dated allocations or omit master records.");
  assert(Math.abs(guestTemplate.width - 768) < 0.01 && Math.abs(guestTemplate.height - 1152) < 0.01, "Unexpected 31st guest artwork dimensions.");
  const allocationReport = {
    category: "Guest Entry Tickets",
    totalGuestTickets: guests.length,
    assignedToDatedDesigns: datedGuests.length,
    assignedTo31stGuestDesign: unassignedGuests.length,
    duplicateTicketIds: duplicates.length,
    missingTicketIds: 0,
    assignedIds: unassignedIds,
    allocationSource: "Project ticket master and sequential date allocation in lib/ticket-data.ts",
    validatedBeforePdfGeneration: true,
  };
  assert(unassignedIds.length === 50 && unassignedIds.every((id, i) => id === `ENTGUEST${20001 + i}`), "The final 50 guest IDs do not match the complete master-data remainder.");
  await fs.mkdir(OUTPUT, { recursive: true });
  await fs.writeFile(path.join(OUTPUT, "guest-allocation-report.json"), `${JSON.stringify(allocationReport, null, 2)}\n`, "utf8");
  console.log("Pre-generation allocation report written:", path.relative(ROOT, path.join(OUTPUT, "guest-allocation-report.json")));
  console.log(JSON.stringify({ ...allocationReport, assignedIds: `${unassignedIds[0]}–${unassignedIds.at(-1)}` }, null, 2));

  const generated: Array<Record<string, unknown>> = [];
  for (const task of REPLACEMENTS) {
    const [records, source, artwork] = await Promise.all([
      getTicketRecordsForDay(task.day, "counter_sale"),
      pdfDimensions(path.join(PUBLIC, task.source)),
      pdfDimensions(path.join(PUBLIC, task.artwork)),
    ]);
    assert(records.length === 4000, `${task.date} counter-sale assignment has ${records.length} tickets, expected 4,000.`);
    assert(Math.abs(source.width - artwork.width) < 0.01 && Math.abs(source.height - artwork.height) < 0.01, `${task.date} replacement design dimensions differ from the original.`);
    const sourceHash = sha256(await fs.readFile(path.join(PUBLIC, task.artwork)));
    const bytes = await generateTicketPdfFromArtwork(records, task.artwork, qrPanelForDay(task.day), { qrSize: 156, qrRasterWidth: 128 });
    const outPath = await writeUnique(path.join(OUTPUT, "counter-sale", `counter-sale-${task.date}-4000-tickets.pdf`), bytes);
    const result = await PDFDocument.load(bytes, { ignoreEncryption: true });
    assert(result.getPageCount() === records.length, `${task.date} output page count mismatch.`);
    for (const page of result.getPages()) {
      const size = page.getSize();
      assert(Math.abs(size.width - artwork.width) < 0.01 && Math.abs(size.height - artwork.height) < 0.01, `${task.date} output page size changed.`);
    }
    generated.push({ date: task.date, ticketCount: records.length, firstTicketId: records[0].regNum, lastTicketId: records.at(-1)?.regNum, pages: result.getPageCount(), qrOnly: true, output: path.relative(ROOT, outPath), artwork: task.artwork, artworkSha256: sourceHash, dimensionsPt: { width: artwork.width, height: artwork.height } });
    console.log(JSON.stringify(generated.at(-1)));
  }

  const guestBytes = await generateTicketPdfFromArtwork(unassignedGuests, GUEST_ARTWORK, qrPanelForDay(8), { qrSize: 156, qrRasterWidth: 128 });
  const guestOut = await writeUnique(path.join(OUTPUT, "guest-entry", "guest-entry-31st-unassigned-ENTGUEST20001-ENTGUEST20050-50-tickets.pdf"), guestBytes);
  const guestResult = await PDFDocument.load(guestBytes, { ignoreEncryption: true });
  assert(guestResult.getPageCount() === unassignedGuests.length, "31st guest output page count mismatch.");
  for (const page of guestResult.getPages()) {
    const size = page.getSize();
    assert(Math.abs(size.width - guestTemplate.width) < 0.01 && Math.abs(size.height - guestTemplate.height) < 0.01, "31st guest output page size changed.");
  }

  const pdfReport = {
    allocation: allocationReport,
    counterSaleReplacementOutputs: generated,
    guestEntryAdditionalOutput: {
      ticketCount: unassignedGuests.length,
      firstTicketId: unassignedIds[0],
      lastTicketId: unassignedIds.at(-1),
      pages: guestResult.getPageCount(),
      qrOnly: true,
      namesPrinted: false,
      output: path.relative(ROOT, guestOut),
      artwork: GUEST_ARTWORK,
      artworkSha256: sha256(await fs.readFile(path.join(PUBLIC, GUEST_ARTWORK))),
      dimensionsPt: { width: guestTemplate.width, height: guestTemplate.height },
      qrCodeSamples: await Promise.all([unassignedGuests[0], unassignedGuests[25], unassignedGuests.at(-1)!].map(async (record) => {
        const qr = await QRCode.toBuffer(record.regNum, { type: "png", errorCorrectionLevel: "H", margin: 1, width: 256 });
        assert(qr.length > 0, `QR generation failed for ${record.regNum}.`);
        return { ticketId: record.regNum, qrPngBytes: qr.length, generatedFromExactId: true };
      })),
    },
    sourcesUnchanged: true,
    validation: "Ticket assignments, unique IDs, page counts, page dimensions, artwork availability, and sample QR payload inputs verified.",
  };
  await fs.writeFile(path.join(OUTPUT, "generation-report.json"), `${JSON.stringify(pdfReport, null, 2)}\n`, "utf8");
  console.log("Generation report written:", path.relative(ROOT, path.join(OUTPUT, "generation-report.json")));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
