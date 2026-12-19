"use client";

import { useEffect, useMemo, useState } from "react";
import JSZip from "jszip";
import QRCode from "qrcode";
import { Download, Loader2, Search, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BadgeAttendee, BadgeCategory } from "@/lib/badge-data";
import type { TicketCategory } from "@/lib/ticket-data";

type RosterResponse = {
  attendees: BadgeAttendee[];
  counts: Record<BadgeCategory, number>;
  total: number;
};

type TicketSummary = { totals: Record<TicketCategory, number>; total: number; eventDates: string[]; chokiPrintFormatTotals: { qr_only: number; name_qr: number }; chokiPrintingReady: boolean; datedTemplateCapacity: { guest: number; counter_sale: number; member: number; member_named: number; member_generic: number } };
type PrintableTicketCategory = "guest" | "counter_sale" | "member" | "member_complimentary" | "member_generic" | "member_any_one_day_entry" | "parking" | "choki_dhani" | "vendor" | "family";

const PAGE_SIZE = 30;
const CATEGORY_LABELS: Record<BadgeCategory, string> = {
  trustee: "Trustee",
  executive: "Executive committee",
  reception: "Reception committee",
};
const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
  trustee: "Trustee",
  executive: "Executive",
  reception: "Reception",
  guest: "Guest Entry Tickets",
  choki_dhani: "Choki Dhani",
  counter_sale: "Counter Sale",
  member_complimentary: "Member complimentary (named)",
  member_generic: "Generic Member",
  member_any_one_day_entry: "Member Any One Day (24th-31st)",
  parking: "Parking",
  vendor: "Vendor",
  family: "Family badges",
};

function ticketCategoryDescription(key: TicketCategory, summary: TicketSummary) {
  if (key === "choki_dhani") {
    const printStatus = summary.chokiPrintingReady
      ? "Includes QR-only guest/member tickets, full and half counter-member guest tickets, and named-member name + QR PDFs."
      : "Universal PDF export is paused because the source IDs do not match the configured print ranges.";
    return `${summary.totals.choki_dhani.toLocaleString()} tickets: ${summary.chokiPrintFormatTotals.qr_only.toLocaleString()} QR-only and ${summary.chokiPrintFormatTotals.name_qr.toLocaleString()} name + QR. ${printStatus} Each ID allows one Gate scan and one Dinner scan during the event.`;
  }
  if (key === "trustee" || key === "executive" || key === "reception") return "Personalized name + QR badge.";
  if (key === "guest") {
    const finalDate = summary.eventDates.at(-1);
    const finalDateLabel = finalDate
      ? new Date(`${finalDate}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
      : "31 Dec";
    return `QR-only; ${summary.datedTemplateCapacity.guest.toLocaleString()} of 20,050 IDs have dated slots. The remaining 50 are printed with the ${finalDateLabel} guest design and included in that date’s Guest ZIP.`;
  }
  if (key === "counter_sale") return `QR-only; dated designs cover ${summary.datedTemplateCapacity.counter_sale.toLocaleString()}, leaving 100 IDs without a dated slot.`;
  if (key === "member_complimentary") return "Named member tickets: 288 members × 32 IDs each (4 per member per event day), printed with name + QR. Includes VINOD KR AGARWAL (T-001-1/1 to T-001-1/32). All 9,216 named IDs have dated PDF slots.";
  if (key === "member_generic") return `Generic member tickets are QR-only. Dated designs cover ${summary.datedTemplateCapacity.member_generic.toLocaleString()} of 9,850; 66 IDs have no dated slot and are reported in the ZIP.`;
  if (key === "member_any_one_day_entry") return "2,000 QR-only tickets for any one day between 24th and 31st December 2026. QR payloads use exact registration numbers from the supplied workbook.";
  if (key === "parking") return "QR-only using the supplied Parking square. A Parking scan frequency/location rule is not present in the workbook.";
  if (key === "family") return "A6 Family passes with QR IDs Fam-1–Fam-300. Each pass allows one Gate entry per event day; Dinner Area scans are not allowed.";
  return "QR-only Vendor passes use IDs VENDOR1–VENDOR1000. Each QR allows one Gate entry per event day and no Dinner Area entry. The ZIP includes the A6 printable pass PDF and individual PNG QR codes.";
}

function safeFilename(attendee: BadgeAttendee) {
  const name = attendee.name.normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
  return `${attendee.regNum}_${name || "attendee"}.jpg`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load badge template ${src}.`));
    image.src = src;
  });
}

async function makeBadge(attendee: BadgeAttendee): Promise<Blob> {
  const [template, qrSource] = await Promise.all([
    loadImage(attendee.template),
    QRCode.toDataURL(attendee.regNum, {
      errorCorrectionLevel: "Q",
      margin: 2,
      width: 420,
      color: { dark: "#111111", light: "#ffffff" },
    }),
  ]);
  const qr = await loadImage(qrSource);
  const canvas = document.createElement("canvas");
  canvas.width = template.naturalWidth;
  canvas.height = template.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not create a badge image.");
  context.drawImage(template, 0, 0);

  const trustee = attendee.category === "trustee";
  const qrSize = trustee ? Math.round(canvas.width * 0.205) : Math.round(canvas.width * 0.15);
  const centerX = canvas.width / 2;
  const qrY = trustee ? canvas.height * 0.707 : canvas.height * 0.72;
  const nameY = trustee ? canvas.height * 0.673 : canvas.height * 0.69;
  // Keep committee names within the narrower upper portion of the white panel,
  // where its gold border curves inward around long lines.
  const textWidth = canvas.width * (trustee ? 0.51 : 0.52);

  context.save();
  context.fillStyle = "#321414";
  context.textAlign = "center";
  context.textBaseline = "middle";
  let fontSize = canvas.width * (trustee ? 0.04 : 0.035);
  let nameLines: string[] = [];
  do {
    context.font = `700 ${Math.round(fontSize)}px Arial, sans-serif`;
    const words = attendee.name.trim().split(/\s+/);
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > textWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    nameLines = lines;
    if (lines.length <= 3 && lines.every((part) => context.measureText(part).width <= textWidth)) break;
    fontSize -= 1;
  } while (fontSize > 16);
  const lineHeight = Math.round(fontSize * 1.08);
  nameLines.forEach((line, index) => {
    context.fillText(line, centerX, nameY + (index - (nameLines.length - 1) / 2) * lineHeight, textWidth);
  });
  context.imageSmoothingEnabled = false;
  context.fillStyle = "#ffffff";
  context.fillRect(centerX - qrSize / 2 - 5, qrY - 5, qrSize + 10, qrSize + 10);
  context.drawImage(qr, centerX - qrSize / 2, qrY, qrSize, qrSize);
  if (trustee) {
    context.fillStyle = "#321414";
    context.font = `700 ${Math.round(canvas.width * 0.022)}px Arial, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(attendee.regNum, centerX, qrY + qrSize + canvas.height * 0.014, canvas.width * 0.4);
  }
  context.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Badge image export failed.")), "image/jpeg", 0.98);
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printableCategory(category: TicketCategory, chokiReady = false): PrintableTicketCategory | undefined {
  if (category === "guest" || category === "counter_sale" || category === "member_complimentary" || category === "member_generic" || category === "member_any_one_day_entry" || category === "parking" || category === "family") return category;
  if (category === "choki_dhani" && chokiReady) return category;
  if (category === "vendor") return category;
  return undefined;
}

async function ticketApiError(response: Response, fallback: string) {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("application/json")) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    return data?.error || fallback;
  }
  return `Ticket download failed (${response.status}). The server returned a web page instead of an API response; the ticket download route may be missing from this deployment.`;
}

function assertTicketDownloadType(response: Response, expectedType: string) {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes(expectedType)) {
    throw new Error(`Ticket download returned ${contentType || "an unknown response"} instead of ${expectedType}. Restart or redeploy the app so its ticket API route is available.`);
  }
}

export default function BadgeDashboard() {
  const [roster, setRoster] = useState<RosterResponse | null>(null);
  const [ticketSummary, setTicketSummary] = useState<TicketSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [category, setCategory] = useState<"all" | BadgeCategory>("all");
  const [selectedCategories, setSelectedCategories] = useState<BadgeCategory[]>(["trustee", "executive", "reception"]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [packaging, setPackaging] = useState(false);
  const [progress, setProgress] = useState(0);
  const [runTotal, setRunTotal] = useState(0);
  const [generation, setGeneration] = useState({ total: 0, successful: 0, failed: 0 });
  const [ticketCategory, setTicketCategory] = useState<PrintableTicketCategory>("guest");
  const [ticketDay, setTicketDay] = useState(1);
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketBusyCategory, setTicketBusyCategory] = useState<PrintableTicketCategory | "individual" | null>(null);
  const [ticketError, setTicketError] = useState("");
  const [ticketResult, setTicketResult] = useState("");
  const [ticketId, setTicketId] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/badges", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load the badge roster.");
        if (active) setRoster(data);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load the badge roster.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    fetch("/api/tickets", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not reconcile the ticket roster.");
        setTicketSummary(data);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not reconcile the ticket roster."));
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (roster?.attendees ?? []).filter((attendee) =>
      (category === "all" || attendee.category === category) &&
      (!query || attendee.name.toLowerCase().includes(query) || attendee.regNum.toLowerCase().includes(query)),
    );
  }, [roster, category, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  function selectCategory(value: "all" | BadgeCategory) {
    setCategory(value);
    setPage(0);
  }

  async function downloadOne(attendee: BadgeAttendee) {
    setBusy(true);
    setError("");
    try {
      const blob = await makeBadge(attendee);
      downloadBlob(blob, safeFilename(attendee));
      setGeneration((current) => ({ total: current.total + 1, successful: current.successful + 1, failed: current.failed }));
    } catch (cause) {
      setGeneration((current) => ({ total: current.total + 1, successful: current.successful, failed: current.failed + 1 }));
      setError(cause instanceof Error ? cause.message : `Could not generate ${attendee.regNum}.`);
    } finally {
      setBusy(false);
    }
  }

  async function generateZip(attendees: BadgeAttendee[], filename: string) {
    if (busy || attendees.length === 0) return;
    setBusy(true);
    setError("");
    setProgress(0);
    setRunTotal(attendees.length);
    setPackaging(false);
    const zip = new JSZip();
    const failedRows: Array<{ attendee: BadgeAttendee; reason: string }> = [];
    let successful = 0;
    for (let index = 0; index < attendees.length; index += 1) {
      const attendee = attendees[index];
      try {
        zip.file(`${attendee.category}/${safeFilename(attendee)}`, await makeBadge(attendee), { compression: "STORE" });
        successful += 1;
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : "Image generation failed";
        failedRows.push({ attendee, reason });
      }
      setProgress(index + 1);
      setGeneration({ total: index + 1, successful, failed: failedRows.length });
      if (index % 4 === 3) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (failedRows.length) {
      const csv = ["registration_id,name,error", ...failedRows.map(({ attendee, reason }) =>
        [attendee.regNum, attendee.name, reason].map((field) => `"${field.replace(/"/g, '""')}"`).join(","),
      )].join("\r\n");
      zip.file("generation-errors.csv", csv);
      setError(`${failedRows.length} badge${failedRows.length === 1 ? "" : "s"} failed. Successful files and an error report are included in the ZIP.`);
    }
    try {
      setPackaging(true);
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" }, (metadata) => {
      setProgress(attendees.length + Math.round(metadata.percent / 100));
      });
      downloadBlob(blob, filename);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not prepare the badge ZIP file.");
    } finally {
      setPackaging(false);
      setBusy(false);
    }
  }

  function generateAll() {
    if (roster) void generateZip(roster.attendees, "rajasthani-mela-badges.zip");
  }

  function generateBadgeCategory(categoryKey: BadgeCategory) {
    if (!roster) return;
    const attendees = roster.attendees.filter((attendee) => attendee.category === categoryKey);
    void generateZip(attendees, `rajasthani-mela-${categoryKey}-badges.zip`);
  }

  function toggleSelectedCategory(value: BadgeCategory) {
    setSelectedCategories((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value]);
  }

  function generateSelectedCategories() {
    if (!roster) return;
    const selected = roster.attendees.filter((attendee) => selectedCategories.includes(attendee.category));
    void generateZip(selected, "rajasthani-mela-selected-badges.zip");
  }

  async function downloadTicketZip(
    category: PrintableTicketCategory = ticketCategory,
    day = ticketDay,
    includeUnassignedGuestOnly = false,
  ) {
    setTicketBusy(true);
    setTicketBusyCategory(category);
    setTicketError("");
    setTicketResult("");
    try {
      const response = category === "choki_dhani"
        ? await fetch("/api/tickets/choki-dhani/download", { method: "GET" })
        : await fetch("/api/tickets/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ category, day, includeUnassignedGuestOnly }),
          });
      if (!response.ok) {
        throw new Error(await ticketApiError(response, "Ticket PDF generation failed."));
      }
      assertTicketDownloadType(response, "application/zip");
      const blob = await response.blob();
      const dateLabel = ticketSummary?.eventDates[day - 1] ?? day;
      const filename = category === "choki_dhani"
        ? "Choki-Dhani-Tickets.zip"
        : category === "member_any_one_day_entry"
        ? "member-any-one-day-24th-31st.zip"
        : includeUnassignedGuestOnly
        ? "rajasthani-mela-guest-31st-remaining-50.zip"
        : category === "parking" || category === "vendor" || category === "family"
        ? `rajasthani-mela-${category}.zip`
        : `rajasthani-mela-${category}-${dateLabel}.zip`;
      downloadBlob(blob, filename);
      const count = response.headers.get(category === "choki_dhani" ? "X-Pdf-Count" : "X-Generated-Tickets") ?? "0";
      const unassigned = response.headers.get("X-Unassigned-Tickets") ?? "0";
      setTicketResult(category === "choki_dhani"
        ? `${Number(count).toLocaleString()} Choki Dhani PDFs downloaded.`
        : `${Number(count).toLocaleString()} ${category === "member_any_one_day_entry" ? "Member Any One Day tickets" : category === "vendor" ? "Vendor QR codes" : category === "family" ? "Family badges" : "tickets"} generated.`);
    } catch (cause) {
      setTicketError(cause instanceof Error ? cause.message : "Ticket PDF generation failed.");
    } finally {
      setTicketBusy(false);
      setTicketBusyCategory(null);
    }
  }

  async function downloadIndividualTicket() {
    const id = ticketId.trim();
    if (!id) return;
    setTicketBusy(true);
    setTicketBusyCategory("individual");
    setTicketError("");
    setTicketResult("");
    try {
      const response = await fetch(`/api/tickets/generate?regNum=${encodeURIComponent(id)}`);
      if (!response.ok) {
        throw new Error(await ticketApiError(response, "Could not generate this ticket PDF."));
      }
      const imageResponse = response.headers.get("Content-Type")?.includes("image/png") ?? false;
      downloadBlob(await response.blob(), `${id.replace(/[^\p{L}\p{N}_-]/gu, "_")}.${imageResponse ? "png" : "pdf"}`);
      setTicketResult(imageResponse ? "QR image downloaded." : "PDF downloaded.");
    } catch (cause) {
      setTicketError(cause instanceof Error ? cause.message : "Could not generate this ticket PDF.");
    } finally {
      setTicketBusy(false);
      setTicketBusyCategory(null);
    }
  }

  return (
    <section className="space-y-6" aria-labelledby="badge-dashboard-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="badge-dashboard-title" className="text-xl font-bold">Badge generation</h2>
          <p className="text-sm text-muted-foreground">Personalized from the reconciled Excel roster and original badge artwork.</p>
        </div>
        <div className="flex flex-wrap gap-2">
        <Button onClick={generateSelectedCategories} disabled={!roster || busy || selectedCategories.length === 0} variant="outline" size="lg" className="gap-2"><Download className="h-4 w-4" />Download selected categories ZIP</Button>
        <Button onClick={generateAll} disabled={!roster || busy} size="lg" className="gap-2">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {packaging ? "Packaging ZIP…" : busy ? `Generating ${Math.min(progress, runTotal)} / ${runTotal}` : "Generate all & download ZIP"}
        </Button>
        </div>
      </div>

      {loading && <p className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">Reading and cross-checking both Excel workbooks…</p>}
      {error && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>}

      {roster && <>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">Total badges</p>
            <p className="mt-1 flex items-center gap-2 text-2xl font-bold"><Users className="h-5 w-5 text-primary" />{roster.total}</p>
          </div>
          {(Object.keys(CATEGORY_LABELS) as BadgeCategory[]).map((key) => (
            <div key={key} className={`rounded-2xl border bg-card p-4 transition ${category === key ? "border-primary ring-1 ring-primary/30" : ""}`}>
              <button onClick={() => selectCategory(key)} className="block w-full text-left">
                <p className="text-xs text-muted-foreground">{CATEGORY_LABELS[key]}</p>
                <p className="mt-1 text-2xl font-bold">{roster.counts[key]}</p>
              </button>
              <Button variant="outline" size="sm" className="mt-3 w-full gap-2" disabled={busy} onClick={() => generateBadgeCategory(key)}>
                <Download className="h-4 w-4" />Download this category ZIP
              </Button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-xl border bg-card px-4 py-3">
          <span className="w-full text-sm font-semibold">Include categories in the selected ZIP</span>
          {(Object.keys(CATEGORY_LABELS) as BadgeCategory[]).map((key) => <label key={key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selectedCategories.includes(key)} onChange={() => toggleSelectedCategory(key)} disabled={busy} />
            {CATEGORY_LABELS[key]} ({roster.counts[key]})
          </label>)}
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => {
            const example = roster.attendees.find((attendee) => attendee.category === key);
            return example ? <button key={key} onClick={() => selectCategory(key as BadgeCategory)} className="overflow-hidden rounded-2xl border bg-card text-left">
              <div className="aspect-[3/2] overflow-hidden bg-muted"><img src={example.template} alt={`${label} original badge template`} className="h-full w-full object-contain" /></div>
              <div className="flex items-center justify-between p-3 text-sm"><span className="font-semibold">{label}</span><span className="text-muted-foreground">{roster.counts[key as BadgeCategory]} badges</span></div>
            </button> : null;
          })}
        </div>

        {generation.total > 0 && <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm">
          <span>Generated: <strong>{generation.total}</strong></span>
          <span className="text-emerald-700">Successful: <strong>{generation.successful}</strong></span>
          <span className={generation.failed ? "text-destructive" : "text-muted-foreground"}>Failed: <strong>{generation.failed}</strong></span>
        </div>}

        <div className="space-y-3 rounded-2xl border bg-card p-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Find by attendee or registration ID" className="pl-9" />
            </div>
            <select aria-label="Filter badges by category" value={category} onChange={(event) => selectCategory(event.target.value as "all" | BadgeCategory)} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
              <option value="all">All categories</option>
              {(Object.keys(CATEGORY_LABELS) as BadgeCategory[]).map((key) => <option key={key} value={key}>{CATEGORY_LABELS[key]}</option>)}
            </select>
          </div>
          <div className="divide-y">
            {pageItems.map((attendee) => <div key={attendee.regNum} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0"><p className="truncate font-medium">{attendee.name}</p><p className="text-xs text-muted-foreground">{attendee.regNum} · {CATEGORY_LABELS[attendee.category]}</p></div>
              <Button variant="outline" size="sm" className="shrink-0 gap-2" disabled={busy} onClick={() => downloadOne(attendee)}><Download className="h-4 w-4" /><span className="hidden sm:inline">Download</span></Button>
            </div>)}
            {pageItems.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No attendees match this search.</p>}
          </div>
          <div className="flex items-center justify-between border-t pt-3 text-sm">
            <span className="text-muted-foreground">{filtered.length} badges</span>
            <div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Previous</Button><span>{page + 1} / {pageCount}</span><Button variant="outline" size="sm" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</Button></div>
          </div>
        </div>
      </>}

      {ticketSummary && <div className="space-y-3 rounded-2xl border bg-card p-4">
        <div>
          <h3 className="font-semibold">Event ticket source</h3>
          <p className="text-sm text-muted-foreground">{ticketSummary.total.toLocaleString()} unique QR IDs reconciled from the source sheets · Event dates: {ticketSummary.eventDates.map((date) => new Date(`${date}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })).join(", ")}</p>
        </div>
        <div className="flex flex-col gap-3 rounded-xl bg-muted/40 p-3 sm:flex-row sm:items-center">
          <label htmlFor="ticket-download-day" className="text-sm font-medium">Choose date for dated tickets</label>
          <select id="ticket-download-day" aria-label="Ticket PDF date" value={ticketDay} onChange={(event) => setTicketDay(Number(event.target.value))} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
            {ticketSummary.eventDates.map((date, index) => <option key={date} value={index + 1}>{new Date(`${date}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</option>)}
          </select>
          <span className="text-sm text-muted-foreground">Date applies to Guest, Counter Sale, and Member PDFs. Parking, Vendor, and Family QR exports are date-independent.</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(TICKET_CATEGORY_LABELS) as TicketCategory[]).filter((key) => ticketSummary.totals[key] > 0).map((key) => (
            <div key={key} className="rounded-xl border p-3">
              <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{TICKET_CATEGORY_LABELS[key]}</span><strong>{ticketSummary.totals[key].toLocaleString()}</strong></div>
              <p className="mt-1 text-xs text-muted-foreground">{ticketCategoryDescription(key, ticketSummary)}</p>
              {key === "trustee" || key === "executive" || key === "reception" ? (
                <Button variant="outline" size="sm" className="mt-3 w-full gap-2" disabled={!roster || busy} onClick={() => generateBadgeCategory(key)}>
                  <Download className="h-4 w-4" />Download badge ZIP
                </Button>
) : printableCategory(key, ticketSummary.chokiPrintingReady) ? (
                <>
                  <Button size="sm" className="mt-3 w-full gap-2" disabled={ticketBusy} onClick={() => void downloadTicketZip(printableCategory(key, ticketSummary.chokiPrintingReady)!)}>
                    {ticketBusyCategory === key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    {ticketBusyCategory === key ? "Preparing download..." : key === "member_any_one_day_entry" ? "Download Member Any One Day PDF" : key === "parking" ? "Download Parking PDF ZIP" : key === "vendor" ? "Download Vendor Badge + QR ZIP" : key === "family" ? "Download Family Badge + QR ZIP" : key === "choki_dhani" ? "Download all Choki Dhani ticket PDFs ZIP" : `Download ${new Date(`${ticketSummary.eventDates[ticketDay - 1]}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} PDF ZIP`}
                  </Button>
                  {key === "guest" && (
                    <Button variant="outline" size="sm" className="mt-2 w-full gap-2" disabled={ticketBusy} onClick={() => void downloadTicketZip("guest", ticketSummary.eventDates.length, true)}>
                      {ticketBusyCategory === "guest" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                      Download remaining 50 (31 Dec)
                    </Button>
                  )}
                </>
              ) : (
                  <Button variant="outline" size="sm" className="mt-3 w-full" disabled title="The source IDs do not match the configured universal ticket ranges">Choki template validation needed</Button>
              )}
            </div>
          ))}
        </div>
        <div className="space-y-4 border-t pt-4">
          <div>
            <h3 className="font-semibold">Generate a selected ticket PDF ZIP</h3>
            <p className="text-sm text-muted-foreground">Use this for Guest, Counter Sale, or all Member tickets for the selected date.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <select aria-label="Ticket category" value={ticketCategory} onChange={(event) => setTicketCategory(event.target.value as PrintableTicketCategory)} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
              <option value="guest">Guest</option><option value="counter_sale">Counter Sale</option><option value="member">Member (both types)</option><option value="member_complimentary">Member complimentary</option><option value="member_generic">Generic Member</option><option value="member_any_one_day_entry">Member Any One Day (24th-31st)</option><option value="family">Family badges</option>
            </select>
            <Button onClick={() => void downloadTicketZip()} disabled={ticketBusy} className="gap-2">
              {ticketBusyCategory === ticketCategory ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {ticketBusyCategory === ticketCategory ? "Generating PDF and ZIP…" : ticketCategory === "member_any_one_day_entry" ? "Generate Member Any One Day PDF ZIP" : "Generate dated PDF ZIP"}
            </Button>
          </div>
          {ticketError && <p role="alert" className="text-sm text-destructive">{ticketError}</p>}
          {ticketResult && <p role="status" className="text-sm text-emerald-700">{ticketResult}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input value={ticketId} onChange={(event) => setTicketId(event.target.value)} placeholder="Download one ticket by registration ID" aria-label="Ticket registration ID" />
            <Button variant="outline" onClick={() => void downloadIndividualTicket()} disabled={ticketBusy || !ticketId.trim()}>{ticketBusyCategory === "individual" ? "Generating…" : "Download individual QR/PDF"}</Button>
          </div>
            <p className="text-xs text-muted-foreground">Choki Dhani uses the supplied universal templates without assigning dates or meal sittings. Vendor passes use VENDOR1–VENDOR1000 QR IDs, each valid for one Gate entry per event day. Family passes use Fam-1–Fam-300 IDs with the same daily Gate-only rule.</p>
        </div>
      </div>}
    </section>
  );
}
