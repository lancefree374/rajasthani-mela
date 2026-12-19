import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OUTPUT_DIRECTORY = path.join(process.cwd(), "output", "choki-dhani");
const PRINT_FORMAT_DIRECTORIES = ["qr-only", "name-and-qr"] as const;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function findPdfFiles(directory: string, archiveDirectory: string): Promise<Array<{ path: string; name: string }>> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const filePath = path.join(directory, entry.name);
    const archivePath = path.posix.join(archiveDirectory, entry.name);
    if (entry.isDirectory()) return findPdfFiles(filePath, archivePath);
    if (entry.isFile() && entry.name.toLowerCase().endsWith(".pdf")) {
      return [{ path: filePath, name: archivePath }];
    }
    return [];
  }));
  return files.flat();
}

export async function GET() {
  let pdfFiles: Array<{ path: string; name: string }>;
  try {
    const filesByFormat = await Promise.all(PRINT_FORMAT_DIRECTORIES.map(async (format) => {
      const directory = path.join(OUTPUT_DIRECTORY, format);
      try {
        return await findPdfFiles(directory, format);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
    }));
    pdfFiles = filesByFormat.flat().sort((left, right) => left.name.localeCompare(right.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return errorResponse(
        "The Choki Dhani PDF output folders have not been created yet.",
        404,
      );
    }
    return errorResponse("Could not read the Choki Dhani output folder.", 500);
  }

  if (pdfFiles.length === 0) {
    return errorResponse(
      "No Choki Dhani PDFs are available to download.",
      404,
    );
  }

  const zip = new JSZip();
  let addedPdfCount = 0;
  for (const file of pdfFiles) {
    try {
      const details = await stat(file.path);
      if (!details.isFile() || details.size === 0) continue;
    } catch {
      return errorResponse(`Could not access output PDF: ${file.name}`, 500);
    }
    zip.file(file.name, createReadStream(file.path), { compression: "STORE" });
    addedPdfCount += 1;
  }

  if (addedPdfCount === 0) {
    return errorResponse(
      "No readable Choki Dhani PDFs are available to download.",
      404,
    );
  }

  const nodeStream = zip.generateNodeStream({
    type: "nodebuffer",
    compression: "STORE",
    streamFiles: true,
  });
  const body = Readable.toWeb(nodeStream as never) as ReadableStream<Uint8Array>;
  return new NextResponse(body as never, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="Choki-Dhani-Tickets.zip"',
      "Cache-Control": "no-store",
      "X-Pdf-Count": String(addedPdfCount),
    },
  });
}
