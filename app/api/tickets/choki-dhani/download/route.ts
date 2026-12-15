import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OUTPUT_DIRECTORY = path.join(
  process.cwd(),
  "output",
  "choki-dhani",
  "name-and-qr",
);

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET() {
  let pdfNames: string[];
  try {
    pdfNames = (await readdir(OUTPUT_DIRECTORY))
      .filter((name) => name.toLowerCase().endsWith(".pdf"))
      .sort((left, right) => left.localeCompare(right));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return errorResponse(
        "The Choki Dhani name-and-QR output folder has not been created yet.",
        404,
      );
    }
    return errorResponse("Could not read the Choki Dhani output folder.", 500);
  }

  if (pdfNames.length === 0) {
    return errorResponse(
      "No Choki Dhani name-and-QR PDFs are available to download.",
      404,
    );
  }

  const zip = new JSZip();
  for (const name of pdfNames) {
    const filePath = path.join(OUTPUT_DIRECTORY, name);
    try {
      const details = await stat(filePath);
      if (!details.isFile() || details.size === 0) continue;
    } catch {
      return errorResponse(`Could not access output PDF: ${name}`, 500);
    }
    zip.file(name, createReadStream(filePath), { compression: "STORE" });
  }

  if (Object.keys(zip.files).length === 0) {
    return errorResponse(
      "No readable Choki Dhani name-and-QR PDFs are available to download.",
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
      "X-Pdf-Count": String(Object.keys(zip.files).length),
    },
  });
}
