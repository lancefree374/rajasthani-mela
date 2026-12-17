import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import JSZip from "jszip";
import QRCode from "qrcode";
import { dateForDay, eventDay } from "@/lib/event-config";
import { loadMemberAnyOneDayRecords, MEMBER_ANY_ONE_DAY_ARTWORK, MEMBER_ANY_ONE_DAY_QR_PANEL, MEMBER_ANY_ONE_DAY_QR_SIZE } from "@/lib/member-any-one-day";
import {
  chokiPrintFormatForId,
  getTicketRecord,
  getTicketRecordsForCategory,
  getTicketRecordsForDay,
  getUnassignedTicketRecords,
} from "@/lib/ticket-data";
import {
  getTicketTemplates,
  qrPanelForDay,
  type PrintableTicketKind,
} from "@/lib/ticket-templates";
import {
  generateFamilyPdf,
  generateParkingPdf,
  generateTicketPdf,
  generateTicketPdfFromArtwork,
  generateVendorPdf,
} from "@/lib/ticket-pdf";
import {
  CHOKI_PRINT_ASSIGNMENTS,
  chokiAssignmentMatches,
  findChokiPrintAssignment,
  hasCompleteChokiPrintMapping,
  isExplicitlyUnassignedChokiId,
  type ChokiPrintAssignment,
} from "@/lib/choki-print-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PrintableCategory =
  | "guest"
  | "counter_sale"
  | "member"
  | "member_complimentary"
  | "member_generic"
  | "member_any_one_day_entry"
  | "parking"
  | "choki_dhani"
  | "vendor"
  | "family";

function zipDownload(
  zip: JSZip,
  filename: string,
  generated: number,
  unassigned = 0,
) {
  const nodeStream = zip.generateNodeStream({
    type: "nodebuffer",
    compression: "STORE",
    streamFiles: true,
  });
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

async function chokiAssignmentFor(
  record: NonNullable<Awaited<ReturnType<typeof getTicketRecord>>>,
) {
  const records = await getTicketRecordsForCategory("choki_dhani");
  if (!hasCompleteChokiPrintMapping(records)) return undefined;
  const assignment = findChokiPrintAssignment(record);
  if (
    !assignment ||
    assignment.printFormat !== chokiPrintFormatForId(record.regNum) ||
    isExplicitlyUnassignedChokiId(record.regNum)
  )
    return undefined;
  return assignment;
}

function chokiGroups(
  records: NonNullable<Awaited<ReturnType<typeof getTicketRecordsForCategory>>>,
  date: string,
) {
  if (!hasCompleteChokiPrintMapping(records))
    throw new Error(
      "Choki Dhani print assignments do not match the supplied ticket ranges.",
    );
  const groups = CHOKI_PRINT_ASSIGNMENTS.map((assignment) => ({
    assignment,
    records: [] as typeof records,
  }));
  for (const record of records) {
    const matchingGroups = groups.filter(({ assignment }) =>
      chokiAssignmentMatches(assignment, record),
    );
    if (
      matchingGroups.length === 0 &&
      isExplicitlyUnassignedChokiId(record.regNum)
    )
      continue;
    if (
      matchingGroups.length !== 1 ||
      matchingGroups[0].assignment.printFormat !== record.printFormat
    ) {
      throw new Error(
        `Choki print configuration must match each ID exactly once and preserve its ${record.printFormat ?? "source"} format (${record.regNum}).`,
      );
    }
    if (
      matchingGroups[0].assignment.eventDate &&
      matchingGroups[0].assignment.eventDate !== date
    )
      continue;
    matchingGroups[0].records.push(record);
  }
  return groups
    .filter((entry) => entry.records.length)
    .map((entry) => ({
      assignment: entry.assignment,
      assignments: [entry.assignment],
      records: entry.records.map((record) => ({
        ...record,
        regNum: record.regNum.toUpperCase(),
        name: entry.assignment.commonName ?? record.name,
      })),
      printFormat: entry.assignment.printFormat,
    }));
}

function chokiFileLabel(
  group: {
    assignment: ChokiPrintAssignment;
    printFormat: ChokiPrintAssignment["printFormat"];
  },
  date: string,
) {
  const { assignment } = group;
  const scope = assignment.eventDate ? date : "any-one-day";
  const range = chokiIdRange(assignment);
  const name = assignment.commonName
    ? `__${assignment.commonName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}`
    : "";
  const sitting = assignment.mealSitting
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `choki-dhani/${date}/${group.printFormat === "qr_only" ? "qr-only" : "name-and-qr"}/${scope}/${range}${name}__${sitting}.pdf`;
}

function chokiIdRange(assignment: ChokiPrintAssignment) {
  const digits = (value: number) =>
    assignment.idPrefix.endsWith("-")
      ? String(value)
      : String(value).padStart(
          /^(?:CDE|SGARG)$/i.test(assignment.idPrefix) ? 4 : 3,
          "0",
        );
  return `${assignment.idPrefix}${digits(assignment.firstNumber)}-${assignment.idPrefix}${digits(assignment.lastNumber)}`;
}

function kindForRecord(category: string): PrintableTicketKind | undefined {
  if (category === "guest") return "guest";
  if (category === "counter_sale") return "counter_sale";
  if (category === "member_complimentary") return "member_named";
  if (category === "member_generic") return "member_generic";
  return undefined;
}

function templateFor(
  templates: Awaited<ReturnType<typeof getTicketTemplates>>,
  kind: PrintableTicketKind,
  day: number,
) {
  return templates.find(
    (template) => template.kind === kind && template.day === day,
  );
}

export async function GET(req: NextRequest) {
  try {
    const regNum = new URL(req.url).searchParams.get("regNum")?.trim() ?? "";
    if (!regNum)
      return NextResponse.json(
        { error: "A registration ID is required." },
        { status: 400 },
      );
    const record = await getTicketRecord(regNum);
    if (!record)
      return NextResponse.json({ error: "Invalid QR Code" }, { status: 404 });
    if (record.category === "choki_dhani") {
      const assignment = await chokiAssignmentFor(record);
      if (!assignment)
        return NextResponse.json(
          { error: "This Choki ID does not match a validated print range." },
          { status: 409 },
        );
      const printableRecord = {
        ...record,
        regNum: record.regNum.toUpperCase(),
        name: assignment.commonName ?? record.name,
      };
      const pdf = await generateTicketPdfFromArtwork(
        [printableRecord],
        assignment.pdfFile,
        assignment.panel,
        {
          qrSize: assignment.qrSize,
          includeName: assignment.printFormat === "name_qr",
          nameFontSize: assignment.nameFontSize,
        },
      );
      return new NextResponse(Buffer.from(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${record.regNum.replace(/[^A-Z0-9_-]/gi, "_")}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (record.category === "member_any_one_day_entry") {
      const pdf = await generateTicketPdfFromArtwork(
        [record], MEMBER_ANY_ONE_DAY_ARTWORK, MEMBER_ANY_ONE_DAY_QR_PANEL,
        { qrSize: MEMBER_ANY_ONE_DAY_QR_SIZE, qrRasterWidth: 128 },
      );
      return new NextResponse(Buffer.from(pdf), {
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${record.regNum}.pdf"`, "Cache-Control": "no-store" },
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
      const png = await QRCode.toBuffer(record.regNum, {
        type: "png",
        errorCorrectionLevel: "H",
        margin: 4,
        width: 512,
      });
      return new NextResponse(Buffer.from(png), {
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": `attachment; filename="vendor-${record.regNum}.png"`,
          "Cache-Control": "no-store",
        },
      });
    }
    const kind = kindForRecord(record.category);
    if (!kind)
      return NextResponse.json(
        {
          error:
            "A matching print template is not available for this ticket category yet.",
        },
        { status: 409 },
      );
    if (!record.assignedDate)
      return NextResponse.json(
        {
          error:
            "This QR ID is in the source roster but has no dated PDF slot.",
        },
        { status: 409 },
      );
    const day = eventDay(record.assignedDate);
    if (!day)
      return NextResponse.json(
        { error: "The ticket has an invalid assigned event date." },
        { status: 409 },
      );
    const templates = await getTicketTemplates();
    const template = templateFor(templates, kind, day);
    if (!template)
      return NextResponse.json(
        { error: "The dated ticket design is missing." },
        { status: 404 },
      );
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
    return NextResponse.json(
      { error: "Could not generate this ticket PDF." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const category = payload.category as PrintableCategory;
    const includeUnassignedGuestOnly = payload.includeUnassignedGuestOnly === true;
    if (category === "member_any_one_day_entry") {
      const records = await loadMemberAnyOneDayRecords();
      const pdf = await generateTicketPdfFromArtwork(
        records, MEMBER_ANY_ONE_DAY_ARTWORK, MEMBER_ANY_ONE_DAY_QR_PANEL,
        { qrSize: MEMBER_ANY_ONE_DAY_QR_SIZE, qrRasterWidth: 128 },
      );
      const zip = new JSZip();
      const filename = "member-any-one-day-24th-31st-2000-tickets.pdf";
      zip.file(filename, pdf, { compression: "STORE" });
      zip.file("generation-report.json", JSON.stringify({
        category,
        validity: "24th-31st December 2026, any one day",
        sourceWorkbook: "member any 1day entry ticket data.xlsx",
        sourceArtwork: MEMBER_ANY_ONE_DAY_ARTWORK,
        generated: records.length,
        pageCount: records.length,
        firstTicketId: records[0]?.regNum,
        lastTicketId: records.at(-1)?.regNum,
        uniqueTicketIds: new Set(records.map((record) => record.regNum)).size,
        qrOnly: true,
        namesPrinted: false,
      }, null, 2));
      return zipDownload(zip, "member-any-one-day-24th-31st.zip", records.length);
    }
    if (category === "family") {
      const records = (await getTicketRecordsForCategory("family")).sort(
        (a, b) => Number(a.regNum.slice(4)) - Number(b.regNum.slice(4)),
      );
      const expectedFamilyIds = new Set(
        Array.from({ length: 300 }, (_, index) => `FAM-${index + 1}`),
      );
      if (
        records.length !== 300 ||
        new Set(records.map((record) => record.regNum.toUpperCase())).size !==
          300 ||
        records.some(
          (record) => !expectedFamilyIds.has(record.regNum.toUpperCase()),
        )
      ) {
        return NextResponse.json(
          {
            error:
              "Family badge export requires the unique IDs Fam-1 through Fam-300.",
          },
          { status: 409 },
        );
      }
      const zip = new JSZip();
      for (let offset = 0; offset < records.length; offset += 50) {
        const batch = records.slice(offset, offset + 50);
        const pngs = await Promise.all(
          batch.map((record) =>
            QRCode.toBuffer(record.regNum, {
              type: "png",
              errorCorrectionLevel: "H",
              margin: 4,
              width: 512,
            }),
          ),
        );
        batch.forEach((record, index) =>
          zip.file(`family/qr/${record.regNum}.png`, pngs[index], {
            compression: "STORE",
          }),
        );
      }
      const pdf = await generateFamilyPdf(records);
      zip.file("family/family-badges.pdf", pdf, { compression: "STORE" });
      zip.file(
        "family/generation-report.json",
        JSON.stringify(
          {
            category,
            generatedQrCodes: records.length,
            badgePdfGenerated: true,
            badgeArtwork: "Rajasthani-Mela-Family-Badge-A6.pdf (1).pdf",
            qrIdRange: "Fam-1 through Fam-300",
            scanPolicy: "one_gate_scan_per_day_any_event_day",
            allowedLocations: ["gate"],
          },
          null,
          2,
        ),
      );
      return zipDownload(
        zip,
        "rajasthani-mela-family-badges.zip",
        records.length,
      );
    }
    if (category === "vendor") {
      const expectedVendorIds = new Set(
        Array.from({ length: 1000 }, (_, index) => `VENDOR${index + 1}`),
      );
      const records = (await getTicketRecordsForCategory("vendor")).sort(
        (a, b) => Number(a.regNum.slice(6)) - Number(b.regNum.slice(6)),
      );
      if (
        records.length !== 1000 ||
        new Set(records.map((record) => record.regNum)).size !== 1000 ||
        records.some((record) => !expectedVendorIds.has(record.regNum))
      ) {
        return NextResponse.json(
          {
            error:
              "Vendor QR export requires the unique IDs VENDOR1 through VENDOR1000.",
          },
          { status: 409 },
        );
      }
      const zip = new JSZip();
      const qrBuffers: Buffer[] = [];
      for (let offset = 0; offset < records.length; offset += 50) {
        const batch = records.slice(offset, offset + 50);
        const pngs = await Promise.all(
          batch.map((record) =>
            QRCode.toBuffer(record.regNum, {
              type: "png",
              errorCorrectionLevel: "H",
              margin: 4,
              width: 512,
            }),
          ),
        );
        qrBuffers.push(...pngs);
        batch.forEach((record, index) =>
          zip.file(`vendor/qr/${record.regNum}.png`, pngs[index], {
            compression: "STORE",
          }),
        );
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
      zip.file(
        "vendor/generation-report.json",
        JSON.stringify(report, null, 2),
      );
      return zipDownload(
        zip,
        "rajasthani-mela-vendor-badges.zip",
        records.length,
      );
    }
    if (category === "choki_dhani") {
      try {
        const day = Number(payload.day);
        const date = dateForDay(day);
        if (!date)
          return NextResponse.json(
            { error: "Choose one of the eight event dates." },
            { status: 400 },
          );
        const records = await getTicketRecordsForCategory("choki_dhani");
        const groups = chokiGroups(records, date);
        const zip = new JSZip();
        const files: Array<{
          file: string;
          count: number;
          printFormat: string;
          sourceArtwork: string;
          range: string;
          mealSitting: string;
          commonName?: string;
        }> = [];
        for (const group of groups) {
          const assignment = group.assignment;
          const filename = chokiFileLabel(group, date);
          const pdf = await generateTicketPdfFromArtwork(
            group.records,
            assignment.pdfFile,
            assignment.panel,
            {
              qrSize: assignment.qrSize,
              includeName: group.printFormat === "name_qr",
              nameFontSize: assignment.nameFontSize,
            },
          );
          zip.file(filename, pdf, { compression: "STORE" });
          files.push({
            file: filename,
            count: group.records.length,
            printFormat: group.printFormat,
            sourceArtwork: assignment.pdfFile,
            range: chokiIdRange(assignment),
            mealSitting: assignment.mealSitting,
            commonName: assignment.commonName,
          });
        }
        const unassignedSourceIds = records
          .filter((record) => !findChokiPrintAssignment(record))
          .map((record) => record.regNum);
        const report = {
          category,
          date,
          generated: files.reduce((sum, file) => sum + file.count, 0),
          qrOnly: groups
            .filter((group) => group.printFormat === "qr_only")
            .reduce((sum, group) => sum + group.records.length, 0),
          nameQr: groups
            .filter((group) => group.printFormat === "name_qr")
            .reduce((sum, group) => sum + group.records.length, 0),
          dateOrMealSittingAssigned: true,
          datedTemplatesUsed: groups.some(
            (group) => group.assignment.eventDate === date,
          ),
          unassignedCount: unassignedSourceIds.length,
          unassignedSourceIds,
          files,
        };
        zip.file(
          `choki-dhani/${date}/generation-report.json`,
          JSON.stringify(report, null, 2),
        );
        return zipDownload(
          zip,
          `rajasthani-mela-choki-dhani-${date}.zip`,
          report.generated,
          report.unassignedCount,
        );
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Choki Dhani print configuration is invalid.",
          },
          { status: 409 },
        );
      }
    }
    const day = Number(payload.day);
    const date = dateForDay(day);
    if (
      !date ||
      ![
        "guest",
        "counter_sale",
        "member",
        "member_complimentary",
        "member_generic",
        "parking",
      ].includes(category)
    ) {
      return NextResponse.json(
        {
          error:
            "Choose a printable category and one of the eight event dates.",
        },
        { status: 400 },
      );
    }
    if (includeUnassignedGuestOnly && (category !== "guest" || day !== 8)) {
      return NextResponse.json(
        { error: "The remaining guest batch is available only with the 31st guest design." },
        { status: 400 },
      );
    }

    if (category === "parking") {
      const records = await getTicketRecordsForCategory("parking");
      const zip = new JSZip();
      const pdf = await generateParkingPdf(records);
      zip.file("parking/parking.pdf", pdf, { compression: "STORE" });
      const report = {
        category,
        qrOnly: true,
        generated: records.length,
        files: [{ file: "parking/parking.pdf", count: records.length }],
      };
      zip.file(
        "parking/generation-report.json",
        JSON.stringify(report, null, 2),
      );
      return zipDownload(zip, "rajasthani-mela-parking.zip", records.length);
    }

    const allDayRecords = await getTicketRecordsForDay(day);
    const records = includeUnassignedGuestOnly ? [] :
      category === "member"
        ? allDayRecords.filter(
            (record) =>
              record.category === "member_complimentary" ||
              record.category === "member_generic",
          )
        : category === "member_complimentary"
          ? allDayRecords.filter(
              (record) => record.category === "member_complimentary",
            )
          : category === "member_generic"
            ? allDayRecords.filter(
                (record) => record.category === "member_generic",
              )
            : allDayRecords.filter((record) => record.category === category);
    const groups: PrintableTicketKind[] =
      category === "member"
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
      if (!template)
        throw new Error(`Missing ${kind} PDF template for ${date}.`);
      const group = records.filter(
        (record) => kindForRecord(record.category) === kind,
      );
      if (!group.length) continue;
      const pdf = await generateTicketPdf(group, template);
      const name =
        kind === "member_named"
          ? "member-complimentary"
          : kind === "member_generic"
            ? "member-generic"
            : category;
      const filename = `${name}/${date}/${name}-${date}.pdf`;
      zip.file(filename, pdf, { compression: "STORE" });
      generated.push({ file: filename, count: group.length });
    }

    const additionalGuestRecords = category === "guest" && day === 8
      ? await getUnassignedTicketRecords("guest")
      : [];
    if (additionalGuestRecords.length > 0) {
      const template = templateFor(templates, "guest", day);
      if (!template) throw new Error(`Missing guest PDF template for ${date}.`);
      const firstId = additionalGuestRecords[0].regNum;
      const lastId = additionalGuestRecords.at(-1)!.regNum;
      const filename = `guest/${date}/guest-31st-additional-${firstId}-${lastId}.pdf`;
      const pdf = await generateTicketPdfFromArtwork(
        additionalGuestRecords,
        template.file,
        qrPanelForDay(day),
        { qrSize: 156, qrRasterWidth: 128 },
      );
      zip.file(filename, pdf, { compression: "STORE" });
      generated.push({ file: filename, count: additionalGuestRecords.length });
    }

    const unassigned = (await getUnassignedTicketRecords()).filter((record) =>
      category === "member"
        ? record.category === "member_complimentary" ||
          record.category === "member_generic"
        : category === "member_complimentary"
          ? record.category === "member_complimentary"
          : category === "member_generic"
            ? record.category === "member_generic"
            : record.category === category,
    );
    const printedAdditionalIds = new Set(additionalGuestRecords.map((record) => record.regNum));
    const stillUnassigned = unassigned.filter((record) => !printedAdditionalIds.has(record.regNum));
    const report = {
      category,
      date,
      generated: generated.reduce((sum, item) => sum + item.count, 0),
      files: generated,
      additionalGuestIdsPrintedOn31st: additionalGuestRecords.map((record) => record.regNum),
      unassignedSourceIds: stillUnassigned.map((record) => record.regNum),
    };
    zip.file(
      `${category}/${date}/generation-report.json`,
      JSON.stringify(report, null, 2),
    );
    return zipDownload(
      zip,
      includeUnassignedGuestOnly
        ? "rajasthani-mela-guest-31st-remaining-50.zip"
        : `rajasthani-mela-${category}-${date}.zip`,
      report.generated,
      stillUnassigned.length,
    );
  } catch (error) {
    console.error("Ticket ZIP error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not generate this ticket ZIP.",
      },
      { status: 500 },
    );
  }
}
