import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { loadMemberAnyOneDayRecords, MEMBER_ANY_ONE_DAY_ARTWORK, MEMBER_ANY_ONE_DAY_CAPACITY, MEMBER_ANY_ONE_DAY_QR_PANEL, MEMBER_ANY_ONE_DAY_QR_SIZE } from "@/lib/member-any-one-day";
import { generateTicketPdfFromArtwork } from "@/lib/ticket-pdf";

const ROOT = process.cwd();
const PUBLIC = path.join(ROOT, "public");
const OUTPUT_DIR = path.join(ROOT, "output", "tickets", "member-any-one-day");
const OUTPUT_NAME = "member-any-one-day-24th-31st-2000-tickets.pdf";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function writeUnique(file: string, data: Uint8Array) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  let target = file;
  let suffix = 1;
  while (true) {
    try { await fs.access(target); target = file.replace(/\.pdf$/i, `-revision-${suffix++}.pdf`); }
    catch { break; }
  }
  await fs.writeFile(target, data, { flag: "wx" });
  return target;
}

async function main() {
  const artworkPath = path.join(PUBLIC, MEMBER_ANY_ONE_DAY_ARTWORK);
  const workbookPath = path.join(PUBLIC, "member any 1day entry ticket data.xlsx");
  const [artworkBytes, workbookBytes, records] = await Promise.all([
    fs.readFile(artworkPath),
    fs.readFile(workbookPath),
    loadMemberAnyOneDayRecords(),
  ]);
  const artwork = await PDFDocument.load(artworkBytes, { ignoreEncryption: true });
  assert(artwork.getPageCount() === 1, "The supplied artwork must be a single-page PDF.");
  const size = artwork.getPage(0).getSize();
  assert(records.length === MEMBER_ANY_ONE_DAY_CAPACITY, `Expected 2,000 Excel registrations, found ${records.length}.`);
  const ids = records.map((record) => record.regNum);
  assert(new Set(ids).size === MEMBER_ANY_ONE_DAY_CAPACITY, "The workbook contains duplicate ticket IDs.");
  assert(ids[0] === "ENTMEMA1D-1", `Unexpected first ID: ${ids[0]}`);
  assert(ids.at(-1) === "ENTMEMA1D-2000", `Unexpected last ID: ${ids.at(-1)}`);
  assert(ids.every((id, index) => id === `ENTMEMA1D-${index + 1}`), "Workbook IDs have gaps or are out of order.");
  const generated = await generateTicketPdfFromArtwork(records, MEMBER_ANY_ONE_DAY_ARTWORK, MEMBER_ANY_ONE_DAY_QR_PANEL, {
    qrSize: MEMBER_ANY_ONE_DAY_QR_SIZE,
    qrRasterWidth: 128,
    includeName: false,
  });
  const outputPdf = await PDFDocument.load(generated, { ignoreEncryption: true });
  assert(outputPdf.getPageCount() === MEMBER_ANY_ONE_DAY_CAPACITY, `Expected 2,000 PDF pages, found ${outputPdf.getPageCount()}.`);
  for (const page of outputPdf.getPages()) {
    const pageSize = page.getSize();
    assert(Math.abs(pageSize.width - size.width) < 0.01 && Math.abs(pageSize.height - size.height) < 0.01, "Output page dimensions differ from the original artwork.");
  }

  const filename = await writeUnique(path.join(OUTPUT_DIR, OUTPUT_NAME), generated);
  const preview = await PDFDocument.create();
  await preview.copyPages(outputPdf, [0, 999, 1999]).then((pages) => pages.forEach((page) => preview.addPage(page)));
  const previewPath = await writeUnique(path.join(OUTPUT_DIR, "member-any-one-day-samples.pdf"), await preview.save());
  const report = {
    category: "Member Any One Day Entry",
    validity: "Any one day between 24th and 31st December 2026",
    recordsRead: records.length,
    uniqueTicketIds: new Set(ids).size,
    firstTicketId: ids[0],
    lastTicketId: ids.at(-1),
    pageCount: outputPdf.getPageCount(),
    qrOnly: true,
    namesPrinted: false,
    qrPayloadSamples: [records[0], records[999], records.at(-1)!].map((record) => ({ ticketId: record.regNum, payload: record.regNum })),
    dimensionsPt: size,
    artworkSha256: crypto.createHash("sha256").update(artworkBytes).digest("hex"),
    workbookSha256: crypto.createHash("sha256").update(workbookBytes).digest("hex"),
    outputPdf: path.relative(ROOT, filename),
    samplePreviewPdf: path.relative(ROOT, previewPath),
    qrPlacement: { panel: MEMBER_ANY_ONE_DAY_QR_PANEL, qrSize: MEMBER_ANY_ONE_DAY_QR_SIZE },
  };
  const reportPath = path.join(OUTPUT_DIR, "generation-report.json");
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
