import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import JSZip from "jszip";
import QRCode from "qrcode";
import { dateForDay, eventDay } from "@/lib/event-config";
import { chokiPrintFormatForId, getTicketRecord, getTicketRecordsForCategory, getTicketRecordsForDay, getUnassignedTicketRecords } from "@/lib/ticket-data";
import { getTicketTemplates, type PrintableTicketKind } from "@/lib/ticket-templates";
import { generateFamilyPdf, generateParkingPdf, generateTicketPdf, generateTicketPdfFromArtwork, generateVendorPdf } from "@/lib/ticket-pdf";
import { CHOKI_PRINT_ASSIGNMENTS, chokiAssignmentMatches, hasCompleteChokiPrintMapping, type ChokiPrintAssignment } from "@/lib/choki-print-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PrintableCategory = "guest" | "counter_sale" | "member" | "member_complimentary" | "member_generic" | "parking" | "choki_dhani" | "vendor" | "family";

function zipDownload(zip: JSZip, filename: string, generated: number, unassigned = 0) {
  const nodeStream = zip.generateNodeStream({ type: "nodebuffer", compression: "STORE", streamFiles: true });
  const body = Readable.toWeb(nodeStream as any) as ReadableStream<Uint8Array>;
  return new NextResponse(body as any, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Generated-Tickets": String(generated),
      "X-Unassigned-Tickets": String(unassigned),
    },
  });
}

async function chokiAssignmentFor(record: NonNullable<Awaited<ReturnType<typeof getTicketRecord>>>) {
  const records = await getTicketRecordsForCategory("choki_dhani");
  if (!hasCompleteChokiPrintMapping(records)) return undefined;
  const matches = CHOKI_PRINT_ASSIGNMENTS.filter((assignment) => chokiAssignmentMatches(assignment, record));
  if (matches.length !== 1 || matches[0].printFormat !== chokiPrintFormatForId(record.regNum)) return undefined;
  return matches[0];
}

function chokiGroups(records: NonNullable<Awaited<ReturnType<typeof getTicketRecordsForCategory>>>) {
  if (!hasCompleteChokiPrintMapping(records)) throw new Error("Choki Dhani universal print assignments do not cover every source ID.");
  const groups = CHOKI_PRINT_ASSIGNMENTS.map((assignment) => ({ assignment, records: [] as typeof records }));
  for (const record of records) {
    const matchingGroups = groups.filter(({ assignment }) => chokiAssignmentMatches(assignment, record));
    if (matchingGroups.length !== 1 || matchingGroups[0].assignment.printFormat !== record.printFormat) {
      throw new Error(`Choki print configuration must match each ID exactly once and preserve its ${record.printFormat ?? "source"} format (${record.regNum}).`);
    }
    matchingGroups[0].records.push(record);
  }
  const assignedCount = groups.reduce((total, group) => total + group.records.length, 0);
  if (assignedCount !== records.length) throw new Error("Choki print configuration does not cover every source ID.");
  const merged = new Map<string, { assignments: ChokiPrintAssignment[]; records: typeof records; printFormat: ChokiPrintAssignment["printFormat"] }>();
  for (const group of groups.filter((entry) => entry.records.length)) {
    const key = `${group.assignment.pdfFile}|${group.assignment.printFormat}|${group.assignment.qrSize}|${JSON.stringify(group.assignment.panel)}`;
    const current = merged.get(key) ?? { assignments: [], records: [] as typeof records, printFormat: group.assignment.printFormat };
    current.assignments.push(group.assignment);
    current.records.push(...group.records);
    merged.set(key, current);
  }
  return Array.from(merged.values());
}

function chokiFileLabel(group: { assignments: ChokiPrintAssignment[]; printFormat: ChokiPrintAssignment["printFormat"] }) {
  const isHalf = group.assignments.some((assignment) => /half/i.test(assignment.pdfFile));
  const label = group.printFormat === "name_qr" ? "universal-name-qr" : isHalf ? "universal-half-qr-only" : "universal-qr-only";
  return `choki-dhani/universal/${label}.pdf`;
}

function chokiIdRange(assignment: ChokiPrintAssignment) {
  const padded = /^(?:CDE|SGARG)$/i.test(assignment.idPrefix);
  const digits = (value: number) => padded ? String(value).padStart(4, "0") : String(value);
  return `${assignment.idPrefix}${digits(assignment.firstNumber)}-${assignment.idPrefix}${digits(assignment.lastNumber)}`;
}

function kindForRecord(category: string): PrintableTicketKind | undefined {
  if (category === "guest") return "guest";
  if (category === "counter_sale") return "counter_sale";
  if (category === "member_complimentary") return "member_named";
  if (category === "member_generic") return "member_generic";
  return undefined;
}

function templateFor(templates: Awaited<ReturnType<typeof getTicketTemplates>>, kind: PrintableTicketKind, day: number) {
  return templates.find((template) => template.kind === kind && template.day === day);
}

export async function GET(req: NextRequest) {
  try {
    const regNum = new URL(req.url).searchParams.get("regNum")?.trim() ?? "";
    if (!regNum) return NextResponse.json({ error: "A registration ID is required." }, { status: 400 });
    const record = await getTicketRecord(regNum);
    if (!record) return NextResponse.json({ error: "Invalid QR Code" }, { status: 404 });
    if (record.category === "choki_dhani") {
      const assignment = await chokiAssignmentFor(record);
      if (!assignment) return NextResponse.json({ error: "This Choki ID does not match a validated universal ticket template." }, { status: 409 });
      const pdf = await generateTicketPdfFromArtwork([record], assignment.pdfFile, assignment.panel, {
        qrSize: assignment.qrSize,
        includeName: assignment.printFormat === "name_qr",
      });
      return new NextResponse(Buffer.from(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${record.regNum.replace(/[^A-Z0-9_-]/gi, "_")}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (record.category === "parking") {
      const pdf = await generateParkingPdf([record]);
      return new NextResponse(Buffer.from(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${record.regNum.replace(/[^A-Z0-9_-]/gi, "_")}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (record.category === "family") {
      const pdf = await generateFamilyPdf([record]);
      return new NextResponse(Buffer.from(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${record.regNum}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (record.category === "vendor") {
      const png = await QRCode.toBuffer(record.regNum, { type: "png", errorCorrectionLevel: "H", margin: 4, width: 512 });
      return new NextResponse(Buffer.from(png), {
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": `attachment; filename="vendor-${record.regNum}.png"`,
          "Cache-Control": "no-store",
        },
      });
    }
    const kind = kindForRecord(record.category);
    if (!kind) return NextResponse.json({ error: "A matching print template is not available for this ticket category yet." }, { status: 409 });
    if (!record.assignedDate) return NextResponse.json({ error: "This QR ID is in the source roster but has no dated PDF slot." }, { status: 409 });
    const day = eventDay(record.assignedDate);
    if (!day) return NextResponse.json({ error: "The ticket has an invalid assigned event date." }, { status: 409 });
    const templates = await getTicketTemplates();
    const template = templateFor(templates, kind, day);
    if (!template) return NextResponse.json({ error: "The dated ticket design is missing." }, { status: 404 });
    const pdf = await generateTicketPdf([record], template);
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${record.regNum.replace(/[^A-Z0-9_-]/gi, "_")}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Ticket PDF error:", error);
    return NextResponse.json({ error: "Could not generate this ticket PDF." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const category = payload.category as PrintableCategory;
    if (category === "family") {
      const records = (await getTicketRecordsForCategory("family")).sort((a, b) => Number(a.regNum.slice(4)) - Number(b.regNum.slice(4)));
      const expectedFamilyIds = new Set(Array.from({ length: 300 }, (_, index) => `FAM-${index + 1}`));
      if (records.length !== 300 || new Set(records.map((record) => record.regNum.toUpperCase())).size !== 300 || records.some((record) => !expectedFamilyIds.has(record.regNum.toUpperCase()))) {
        return NextResponse.json({ error: "Family badge export requires the unique IDs Fam-1 through Fam-300." }, { status: 409 });
      }
      const zip = new JSZip();
      for (let offset = 0; offset < records.length; offset += 50) {
        const batch = records.slice(offset, offset + 50);
        const pngs = await Promise.all(batch.map((record) => QRCode.toBuffer(record.regNum, {
          type: "png", errorCorrectionLevel: "H", margin: 4, width: 512,
        })));
        batch.forEach((record, index) => zip.file(`family/qr/${record.regNum}.png`, pngs[index], { compression: "STORE" }));
      }
      const pdf = await generateFamilyPdf(records);
      zip.file("family/family-badges.pdf", pdf, { compression: "STORE" });
      zip.file("family/generation-report.json", JSON.stringify({
        category,
        generatedQrCodes: records.length,
        badgePdfGenerated: true,
        badgeArtwork: "Rajasthani-Mela-Family-Badge-A6.pdf (1).pdf",
        qrIdRange: "Fam-1 through Fam-300",
        scanPolicy: "one_gate_scan_per_day_any_event_day",
        allowedLocations: ["gate"],
      }, null, 2));
      return zipDownload(zip, "rajasthani-mela-family-badges.zip", records.length);
    }
    if (category === "vendor") {
      const expectedVendorIds = new Set(Array.from({ length: 1000 }, (_, index) => `VENDOR${index + 1}`));
      const records = (await getTicketRecordsForCategory("vendor")).sort((a, b) => Number(a.regNum.slice(6)) - Number(b.regNum.slice(6)));
      if (records.length !== 1000 || new Set(records.map((record) => record.regNum)).size !== 1000 || records.some((record) => !expectedVendorIds.has(record.regNum))) {
        return NextResponse.json({ error: "Vendor QR export requires the unique IDs VENDOR1 through VENDOR1000." }, { status: 409 });
      }
      const zip = new JSZip();
      const qrBuffers: Buffer[] = [];
      for (let offset = 0; offset < records.length; offset += 50) {
        const batch = records.slice(offset, offset + 50);
        const pngs = await Promise.all(batch.map((record) => QRCode.toBuffer(record.regNum, {
          type: "png",
          errorCorrectionLevel: "H",
          margin: 4,
          width: 512,
        })));
        qrBuffers.push(...pngs);
        batch.forEach((record, index) => zip.file(`vendor/qr/${record.regNum}.png`, pngs[index], { compression: "STORE" }));
      }
      const pdf = await generateVendorPdf(records, qrBuffers);
      zip.file("vendor/vendor-badges.pdf", pdf, { compression: "STORE" });
      const report = {
        category,
        qrOnly: true,
        generatedQrCodes: records.length,
        badgePdfGenerated: true,
        badgeArtwork: "Rajasthani-Mela-Vendor-Pass-A6.pdf.pdf",
        scanPolicy: "one_gate_scan_per_day_any_event_day",
        quietZoneModules: 4,
        qrPayloadsUseVendorRegistrationIds: true,
      };
      zip.file("vendor/generation-report.json", JSON.stringify(report, null, 2));
      return zipDownload(zip, "rajasthani-mela-vendor-badges.zip", records.length);
    }
    if (category === "choki_dhani") {
      try {
        const records = await getTicketRecordsForCategory("choki_dhani");
        const groups = chokiGroups(records);
        const zip = new JSZip();
        const files: Array<{ file: string; count: number; printFormat: string; idRanges?: string[] }> = [];
        for (const group of groups) {
          const assignment = group.assignments[0];
          const filename = chokiFileLabel(group);
          const pdf = await generateTicketPdfFromArtwork(group.records, assignment.pdfFile, assignment.panel, {
            qrSize: assignment.qrSize,
            includeName: group.printFormat === "name_qr",
          });
          zip.file(filename, pdf, { compression: "STORE" });
          files.push({
            file: filename,
            count: group.records.length,
            printFormat: group.printFormat,
            idRanges: group.assignments.map(chokiIdRange),
          });
        }
        const report = {
          category,
          generated: files.reduce((sum, file) => sum + file.count, 0),
          qrOnly: records.filter((record) => record.printFormat === "qr_only").length,
          nameQr: records.filter((record) => record.printFormat === "name_qr").length,
          dateOrMealSittingAssigned: false,
          datedTemplatesUsed: false,
          files,
        };
        zip.file("choki-dhani/generation-report.json", JSON.stringify(report, null, 2));
        return zipDownload(zip, "rajasthani-mela-choki-dhani.zip", report.generated);
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "Choki Dhani print configuration is invalid." }, { status: 409 });
      }
    }
    const day = Number(payload.day);
    const date = dateForDay(day);
    if (!date || !["guest", "counter_sale", "member", "member_complimentary", "member_generic", "parking"].includes(category)) {
      return NextResponse.json({ error: "Choose a printable category and one of the eight event dates." }, { status: 400 });
    }

    if (category === "parking") {
      const records = await getTicketRecordsForCategory("parking");
      const zip = new JSZip();
      const pdf = await generateParkingPdf(records);
      zip.file("parking/parking.pdf", pdf, { compression: "STORE" });
      const report = { category, qrOnly: true, generated: records.length, files: [{ file: "parking/parking.pdf", count: records.length }] };
      zip.file("parking/generation-report.json", JSON.stringify(report, null, 2));
      return zipDownload(zip, "rajasthani-mela-parking.zip", records.length);
    }

    const allDayRecords = await getTicketRecordsForDay(day);
    const records = category === "member"
      ? allDayRecords.filter((record) => record.category === "member_complimentary" || record.category === "member_generic")
      : category === "member_complimentary"
        ? allDayRecords.filter((record) => record.category === "member_complimentary")
        : category === "member_generic"
          ? allDayRecords.filter((record) => record.category === "member_generic")
          : allDayRecords.filter((record) => record.category === category);
    const groups: PrintableTicketKind[] = category === "member"
      ? ["member_named", "member_generic"]
      : category === "member_complimentary"
        ? ["member_named"]
        : category === "member_generic"
          ? ["member_generic"]
          : [category];
    const templates = await getTicketTemplates();
    const zip = new JSZip();
    const generated: Array<{ file: string; count: number }> = [];

    for (const kind of groups) {
      const template = templateFor(templates, kind, day);
      if (!template) throw new Error(`Missing ${kind} PDF template for ${date}.`);
      const group = records.filter((record) => kindForRecord(record.category) === kind);
      if (!group.length) continue;
      const pdf = await generateTicketPdf(group, template);
      const name = kind === "member_named" ? "member-complimentary" : kind === "member_generic" ? "member-generic" : category;
      const filename = `${name}/${date}/${name}-${date}.pdf`;
      zip.file(filename, pdf, { compression: "STORE" });
      generated.push({ file: filename, count: group.length });
    }

    const unassigned = (await getUnassignedTicketRecords()).filter((record) =>
      category === "member"
        ? record.category === "member_complimentary" || record.category === "member_generic"
        : category === "member_complimentary"
          ? record.category === "member_complimentary"
          : category === "member_generic"
            ? record.category === "member_generic"
            : record.category === category,
    );
    const report = {
      category,
      date,
      generated: generated.reduce((sum, item) => sum + item.count, 0),
      files: generated,
      unassignedSourceIds: unassigned.map((record) => record.regNum),
    };
    zip.file(`${category}/${date}/generation-report.json`, JSON.stringify(report, null, 2));
    return zipDownload(zip, `rajasthani-mela-${category}-${date}.zip`, report.generated, unassigned.length);
  } catch (error) {
    console.error("Ticket ZIP error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not generate this ticket ZIP." }, { status: 500 });
  }
}
