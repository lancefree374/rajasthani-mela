import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { dateForDay, eventDay } from "@/lib/event-config";
import { getTicketRecord, getTicketRecordsForDay, getUnassignedTicketRecords } from "@/lib/ticket-data";
import { getTicketTemplates, type PrintableTicketKind } from "@/lib/ticket-templates";
import { generateTicketPdf } from "@/lib/ticket-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PrintableCategory = "guest" | "counter_sale" | "member" | "member_complimentary" | "member_generic";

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
    const day = Number(payload.day);
    const date = dateForDay(day);
    if (!date || !["guest", "counter_sale", "member", "member_complimentary", "member_generic"].includes(category)) {
      return NextResponse.json({ error: "Choose Guest, Counter Sale, or Member and one of the eight event dates." }, { status: 400 });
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
    const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="rajasthani-mela-${category}-${date}.zip"`,
        "Cache-Control": "no-store",
        "X-Generated-Tickets": String(report.generated),
        "X-Unassigned-Tickets": String(unassigned.length),
      },
    });
  } catch (error) {
    console.error("Ticket ZIP error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not generate this ticket ZIP." }, { status: 500 });
  }
}
