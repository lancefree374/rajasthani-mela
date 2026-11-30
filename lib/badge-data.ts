import fs from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";

export type BadgeCategory = "trustee" | "executive" | "reception";

export interface BadgeAttendee {
  name: string;
  regNum: string;
  position: string;
  category: BadgeCategory;
  template: string;
}

const TEMPLATE_BY_CATEGORY: Record<BadgeCategory, string> = {
  trustee: "/trustee.jpeg",
  executive: "/exe-committee.jpeg",
  reception: "/reception-committee.jpeg",
};

const SUMMARY_FILE = "Summary with Data Pool 29-11-2026.xlsx";
const DATA_POOL_FILE = "data pool.xlsx";
const CATEGORY_PREFIXES: Array<[RegExp, BadgeCategory]> = [
  [/^T-(?:P-)?\d+$/i, "trustee"],
  [/^EXE-\d+$/i, "executive"],
  [/^RECEP-\d+$/i, "reception"],
];

let cachedRoster: Promise<BadgeAttendee[]> | undefined;
const workbookZipCache = new Map<string, Promise<JSZip>>();

function decodeXml(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    const key = entity.toLowerCase();
    if (key === "amp") return "&";
    if (key === "lt") return "<";
    if (key === "gt") return ">";
    if (key === "quot") return '"';
    if (key === "apos") return "'";
    const point = key.startsWith("#x") ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
    return Number.isFinite(point) ? String.fromCodePoint(point) : match;
  });
}

function attribute(tag: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return decodeXml(tag.match(new RegExp(`(?:^|\\s)${escaped}="([^"]*)"`))?.[1] ?? "");
}

function textNodes(xml: string, tagName: string): string[] {
  const tag = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return Array.from(xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "g")))
    .map((match) => decodeXml(match[1]));
}

export async function worksheetRows(filename: string, sheetName: string): Promise<Map<string, string>[]> {
  let zipPromise = workbookZipCache.get(filename);
  if (!zipPromise) {
    const filePath = path.join(process.cwd(), "public", filename);
    zipPromise = fs.readFile(filePath).then((contents) => JSZip.loadAsync(contents));
    workbookZipCache.set(filename, zipPromise);
  }
  let zip: JSZip;
  try {
    zip = await zipPromise;
  } catch (error) {
    workbookZipCache.delete(filename);
    throw error;
  }
  const workbookXml = await zip.file("xl/workbook.xml")?.async("string");
  const relationsXml = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!workbookXml || !relationsXml) throw new Error(`Could not read workbook structure: ${filename}`);

  const relationTargets = new Map<string, string>();
  for (const match of Array.from(relationsXml.matchAll(/<Relationship\b([^>]*?)\/?\s*>/g))) {
    const id = attribute(match[1], "Id");
    const target = attribute(match[1], "Target");
    relationTargets.set(id, target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : `xl/${target}`);
  }

  let sheetPath = "";
  for (const match of Array.from(workbookXml.matchAll(/<sheet\b([^>]*?)\/?\s*>/g))) {
    if (attribute(match[1], "name") === sheetName) {
      const relationId = attribute(match[1], "r:id");
      sheetPath = relationTargets.get(relationId) ?? "";
      break;
    }
  }
  if (!sheetPath) throw new Error(`Sheet '${sheetName}' is missing from ${filename}`);

  const sheetXml = await zip.file(sheetPath)?.async("string");
  const sharedXml = await zip.file("xl/sharedStrings.xml")?.async("string");
  if (!sheetXml) throw new Error(`Could not read '${sheetName}' from ${filename}`);
  const sharedStrings = sharedXml
    ? Array.from(sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)).map((match) => textNodes(match[1], "t").join(""))
    : [];

  const rows: Map<string, string>[] = [];
  for (const rowMatch of Array.from(sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g))) {
    const row = new Map<string, string>();
    for (const cellMatch of Array.from(rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g))) {
      const ref = attribute(cellMatch[1], "r");
      const type = attribute(cellMatch[1], "t");
      const body = cellMatch[2] ?? "";
      const rawValue = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "";
      let value = decodeXml(rawValue);
      if (type === "s") value = sharedStrings[Number(rawValue)] ?? "";
      if (type === "inlineStr") value = textNodes(body, "t").join("");
      if (ref) row.set(ref.replace(/\d+$/, ""), value);
    }
    rows.push(row);
  }
  return rows;
}

function rosterFromRows(rows: Map<string, string>[]): Array<Omit<BadgeAttendee, "category" | "template">> {
  const headerIndex = rows.findIndex((row) =>
    row.get("B")?.trim().toLowerCase() === "name" &&
    row.get("C")?.trim().toLowerCase().startsWith("reg") &&
    row.get("D")?.trim().toLowerCase() === "position",
  );
  if (headerIndex < 0) throw new Error("The BADGES sheet is missing its Name, Reg. Number, and Position headers.");
  return rows.slice(headerIndex + 1)
    .map((row) => ({
      name: row.get("B")?.trim() ?? "",
      regNum: row.get("C")?.trim().toUpperCase() ?? "",
      position: row.get("D")?.trim() ?? "",
    }))
    .filter((row) => row.name && row.regNum);
}

function parseExpectedCounts(rows: Map<string, string>[]): Record<BadgeCategory, number> {
  const counts: Record<BadgeCategory, number> = { trustee: 0, executive: 0, reception: 0 };
  const aliases: Record<string, BadgeCategory> = {
    TRUSTEE: "trustee",
    EXECUTIVE: "executive",
    RECEPTION: "reception",
  };
  for (const row of rows) {
    const category = aliases[row.get("C")?.trim().toUpperCase() ?? ""];
    const count = Number(row.get("D"));
    if (category && Number.isInteger(count)) counts[category] = count;
  }
  return counts;
}

async function loadRoster(): Promise<BadgeAttendee[]> {
  const [summaryRows, sourceRows, summarySheet] = await Promise.all([
    worksheetRows(SUMMARY_FILE, "BADGES"),
    worksheetRows(DATA_POOL_FILE, "BADGES"),
    worksheetRows(SUMMARY_FILE, "SUMMARY"),
  ]);
  const primary = rosterFromRows(summaryRows);
  const secondary = rosterFromRows(sourceRows);
  const sourceById = new Map(secondary.map((row) => [row.regNum, row]));
  if (sourceById.size !== secondary.length || primary.length !== secondary.length) {
    throw new Error("The two workbook badge rosters have duplicate or mismatched registration IDs.");
  }

  const seen = new Set<string>();
  const records = primary.map((attendee) => {
    if (seen.has(attendee.regNum)) throw new Error(`Duplicate badge registration ID: ${attendee.regNum}`);
    seen.add(attendee.regNum);
    const other = sourceById.get(attendee.regNum);
    if (!other || other.name.trim().toUpperCase() !== attendee.name.trim().toUpperCase() || other.position !== attendee.position) {
      throw new Error(`The two workbook rosters disagree for ${attendee.regNum}.`);
    }
    const category = CATEGORY_PREFIXES.find(([pattern]) => pattern.test(attendee.regNum))?.[1];
    if (!category) throw new Error(`No badge category is defined for ${attendee.regNum}.`);
    return { ...attendee, category, template: TEMPLATE_BY_CATEGORY[category] };
  });

  const actualCounts: Record<BadgeCategory, number> = { trustee: 0, executive: 0, reception: 0 };
  for (const record of records) actualCounts[record.category] += 1;
  const expectedCounts = parseExpectedCounts(summarySheet);
  for (const category of Object.keys(actualCounts) as BadgeCategory[]) {
    if (!expectedCounts[category] || expectedCounts[category] !== actualCounts[category]) {
      throw new Error(`The ${category} roster count (${actualCounts[category]}) does not match the summary (${expectedCounts[category]}).`);
    }
  }
  return records;
}

export function getBadgeRoster(): Promise<BadgeAttendee[]> {
  cachedRoster ??= loadRoster().catch((error) => {
    cachedRoster = undefined;
    throw error;
  });
  return cachedRoster;
}

export async function getBadgeAttendee(regNum: string): Promise<BadgeAttendee | undefined> {
  const normalized = regNum.trim().toUpperCase();
  return (await getBadgeRoster()).find((attendee) => attendee.regNum === normalized);
}
