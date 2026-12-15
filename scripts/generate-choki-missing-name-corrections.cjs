const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const QRCode = require('qrcode');
const { PNG } = require('pngjs');
const ZXing = require('html5-qrcode/third_party/zxing-js.umd.js');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_DIR = path.join(ROOT, 'public');
const OUTPUT_DIR = path.join(ROOT, 'output', 'choki-dhani');
const NAME_DIR = path.join(OUTPUT_DIR, 'name-and-qr');
const CORRECTION_DIR = path.join(OUTPUT_DIR, 'corrections');
const PREVIEW_DIR = path.join(CORRECTION_DIR, 'previews');
const SUPERSEDED_DIR = path.join(OUTPUT_DIR, 'superseded');
const MANIFEST_PATH = path.join(OUTPUT_DIR, 'manifest.json');
const REPORT_PATH = path.join(CORRECTION_DIR, 'additional-name-tickets-report.json');
const PAGE_SCALE = 0.24;
const QR_SIZE = 165;
const NAME_MAX_SIZE = 22;
const NAME_WIDTH_INSET = 24;

const NAME_745 = 'Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf';
const NAME_945 = 'Choki Dhani member valid any one day basis of name 9.45 (1).pdf';
const tasks = [
  { source: NAME_745, prefix: 'IKD', start: 1, end: 50, width: 3, name: 'Indra Kumar Daga' },
  { source: NAME_945, prefix: 'KK', start: 1, end: 50, width: 3, name: 'Kamlesh Kejriwal' },
  { source: NAME_945, prefix: 'KKS', start: 1, end: 50, width: 3, name: 'Kishor Kumar Sharma' },
  { source: NAME_945, prefix: 'MGR', start: 1, end: 50, width: 3, name: 'Madan Gopal Rathi' },
  { source: NAME_945, prefix: 'MKA', start: 1, end: 50, width: 3, name: 'Mahendra Kumar Agarwal (CL)' },
  { source: NAME_945, prefix: 'PB', start: 1, end: 50, width: 3, name: 'Pawan Bhuwania' },
  { source: NAME_945, prefix: 'PRJ', start: 1, end: 50, width: 3, name: 'Prem Ratan Jhanwar' },
  { source: NAME_945, prefix: 'RK', start: 1, end: 50, width: 3, name: 'Rajkumar Mundhra' },
  // The supplied roster and existing SGARG0501-SGARG1000 output use four
  // digits, so the requested 001-500 shorthand becomes SGARG0001-SGARG0500.
  { source: NAME_945, prefix: 'SGARG', start: 1, end: 500, width: 4, name: 'Sandeep Garg' },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function idFor(task, number) {
  return `${task.prefix}${String(number).padStart(task.width, '0')}`;
}

function idsFor(task) {
  return Array.from({ length: task.end - task.start + 1 }, (_, offset) => idFor(task, task.start + offset));
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function outputPath(task) {
  const range = `${idFor(task, task.start)}-${idFor(task, task.end)}`;
  return path.join(NAME_DIR, `${range}__${slug(task.name)}__name-and-qr.pdf`);
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function extractPageContent(doc, page) {
  const entry = page.node.Contents();
  const streams = entry && typeof entry.size === 'function'
    ? Array.from({ length: entry.size() }, (_, index) => doc.context.lookup(entry.lookup(index)))
    : [doc.context.lookup(entry)];
  return streams.map(stream => {
    assert(stream?.contents, 'Page has no readable content stream');
    try { return zlib.inflateSync(stream.contents).toString('latin1'); }
    catch { return Buffer.from(stream.contents).toString('latin1'); }
  }).join('\n');
}

function pageText(doc, page) {
  const content = extractPageContent(doc, page);
  return Array.from(content.matchAll(/<([0-9a-f]+)>\s*Tj/gi), match => Buffer.from(match[1], 'hex').toString('latin1'));
}

function getBox(doc, page) {
  const content = extractPageContent(doc, page);
  const rect = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+re\b/g;
  const matches = [];
  let match;
  while ((match = rect.exec(content))) {
    const [x, y, w, h] = match.slice(1).map(Number);
    if (x > 600 && x < 1200 && y > 2400 && y < 2500 && w > 1300 && w < 1500 && h > 850 && h < 1100) {
      matches.push({ x, y, w, h });
    }
  }
  assert(matches.length === 1, `Expected one designated white box; found ${matches.length}`);
  const { x, y, w, h } = matches[0];
  const { width, height } = page.getSize();
  const box = { x: x * PAGE_SCALE, y: height - (y + h) * PAGE_SCALE, w: w * PAGE_SCALE, h: h * PAGE_SCALE };
  assert(box.x >= 0 && box.y >= 0 && box.x + box.w <= width && box.y + box.h <= height,
    'Detected white box falls outside the page');
  return box;
}

function decodeQr(pngBytes) {
  const image = PNG.sync.read(pngBytes);
  const packedRgb = new Int32Array(image.width * image.height);
  for (let index = 0; index < packedRgb.length; index++) {
    packedRgb[index] = (image.data[index * 4] << 16) | (image.data[index * 4 + 1] << 8) | image.data[index * 4 + 2];
  }
  const bitmap = new ZXing.BinaryBitmap(
    new ZXing.HybridBinarizer(new ZXing.RGBLuminanceSource(packedRgb, image.width, image.height)),
  );
  return new ZXing.MultiFormatReader(false).decodeWithState(bitmap).getText();
}

function fittedFontSize(font, name, maxWidth) {
  return Math.min(NAME_MAX_SIZE, NAME_MAX_SIZE * (maxWidth / font.widthOfTextAtSize(name, NAME_MAX_SIZE)));
}

async function qrPng(ticketId, maskPattern) {
  return QRCode.toBuffer(ticketId, {
    type: 'png', errorCorrectionLevel: 'H', margin: 4, scale: 16, maskPattern,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
}

async function verifiedQrPng(ticketId) {
  let lastError;
  for (let maskPattern = 0; maskPattern <= 7; maskPattern++) {
    const pngBytes = await qrPng(ticketId, maskPattern);
    try {
      const decoded = decodeQr(pngBytes);
      if (decoded === ticketId) return { pngBytes, maskPattern, decoded };
      lastError = new Error(`Decoded ${decoded}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`Could not decode generated QR for ${ticketId} with any mask: ${lastError?.message ?? 'unknown decoder error'}`);
}

function existingNameRecords(manifest) {
  const records = new Map();
  for (const batch of manifest.batches ?? []) {
    if (batch.status !== 'processed' || batch.mode !== 'name-and-qr') continue;
    const match = batch.range.match(/^([A-Z]+)(\d+)-([A-Z]+)(\d+)$/i);
    if (!match || match[1].toUpperCase() !== match[3].toUpperCase()) continue;
    const [, rawPrefix, first, , last] = match;
    const prefix = rawPrefix.toUpperCase();
    for (let number = Number(first); number <= Number(last); number++) {
      const ticketId = `${prefix}${String(number).padStart(first.length, '0')}`;
      records.set(ticketId, { name: batch.name, file: batch.output, range: batch.range });
    }
  }
  return records;
}

function readTemplate(source) {
  const sourcePath = path.join(SOURCE_DIR, source);
  assert(fs.existsSync(sourcePath), `Missing source artwork: ${source}`);
  const bytes = fs.readFileSync(sourcePath);
  return { path: sourcePath, bytes, sha256: sha256(bytes) };
}

async function createBatch(task, templateData, previousRecords, allRequestedIds) {
  const sourceDoc = await PDFDocument.load(templateData.bytes, { ignoreEncryption: true });
  assert(sourceDoc.getPageCount() === 1, `Expected one-page name artwork: ${task.source}`);
  const sourcePage = sourceDoc.getPage(0);
  const box = getBox(sourceDoc, sourcePage);
  const { width, height } = sourcePage.getSize();
  const out = await PDFDocument.create();
  const [template] = await out.embedPages([sourcePage]);
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  const expectedIds = idsFor(task);
  const sampleIndices = [...new Set([0, Math.floor((expectedIds.length - 1) * 0.618), expectedIds.length - 1])];
  const sampleChecks = [];
  const maskPatternCounts = new Array(8).fill(0);
  const fontSize = fittedFontSize(font, task.name, box.w - NAME_WIDTH_INSET);
  const textWidth = font.widthOfTextAtSize(task.name, fontSize);
  const textX = box.x + (box.w - textWidth) / 2;
  const textY = box.y + box.h - 33;
  const textHeight = font.heightAtSize(fontSize);
  const qrX = box.x + (box.w - QR_SIZE) / 2;
  const qrY = box.y + 20;
  assert(textX >= box.x && textX + textWidth <= box.x + box.w, `Name exceeds white box for ${task.name}`);
  assert(textY >= box.y && textY + textHeight <= box.y + box.h, `Name is outside white box for ${task.name}`);
  assert(qrX >= box.x && qrY >= box.y && qrX + QR_SIZE <= box.x + box.w && qrY + QR_SIZE <= box.y + box.h,
    `QR exceeds white box for ${task.name}`);
  assert(textY - textHeight * 0.2 > qrY + QR_SIZE, `Name overlaps the QR for ${task.name}`);

  for (let index = 0; index < expectedIds.length; index++) {
    const ticketId = expectedIds[index];
    assert(!allRequestedIds.has(ticketId), `Duplicate requested ticket ID: ${ticketId}`);
    allRequestedIds.add(ticketId);
    const previous = previousRecords.get(ticketId);
    if (previous && previous.name === task.name) {
      throw new Error(`Refusing to generate already-correct ticket ${ticketId} (${previous.file}).`);
    }
    const { pngBytes, decoded, maskPattern } = await verifiedQrPng(ticketId);
    maskPatternCounts[maskPattern]++;
    if (global.gc && index % 25 === 24) global.gc();
    if (sampleIndices.includes(index)) sampleChecks.push({ page: index + 1, expected: ticketId, decoded, maskPattern });
    const image = await out.embedPng(pngBytes);
    const page = out.addPage([width, height]);
    page.drawPage(template, { x: 0, y: 0, width, height });
    page.drawImage(image, { x: qrX, y: qrY, width: QR_SIZE, height: QR_SIZE });
    page.drawText(task.name, { x: textX, y: textY, size: fontSize, font, color: rgb(0, 0, 0) });
  }

  const bytes = await out.save({ useObjectStreams: true, objectsPerTick: 100 });
  const verified = await PDFDocument.load(bytes, { ignoreEncryption: true });
  assert(verified.getPageCount() === expectedIds.length, `Page count mismatch for ${task.prefix}`);
  const dimensionTolerance = 0.01;
  for (let index = 0; index < verified.getPageCount(); index++) {
    const page = verified.getPage(index);
    const size = page.getSize();
    assert(Math.abs(size.width - width) < dimensionTolerance && Math.abs(size.height - height) < dimensionTolerance,
      `Page dimensions changed on ${task.prefix} page ${index + 1}`);
    const text = pageText(verified, page);
    assert(text.length === 1 && text[0] === task.name, `Name verification failed for ${expectedIds[index]}: ${JSON.stringify(text)}`);
  }

  const file = outputPath(task);
  const existingOutput = fs.existsSync(file);
  if (existingOutput) {
    const existing = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true });
    assert(existing.getPageCount() === expectedIds.length, `Existing correction has the wrong page count: ${file}`);
    for (let index = 0; index < existing.getPageCount(); index++) {
      const page = existing.getPage(index);
      const size = page.getSize();
      assert(Math.abs(size.width - width) < dimensionTolerance && Math.abs(size.height - height) < dimensionTolerance,
        `Existing correction page size mismatch: ${file} page ${index + 1}`);
      assert(pageText(existing, page).length === 1 && pageText(existing, page)[0] === task.name,
        `Existing correction has an incorrect name: ${file} page ${index + 1}`);
      assert((extractPageContent(existing, page).match(/\/Image[^\s/]*\s+Do\b/g) ?? []).length === 1,
        `Existing correction is missing its page QR image: ${file} page ${index + 1}`);
    }
  }
  return {
    task, file, bytes, ids: expectedIds, box, width, height, fontSize,
    outputBytes: bytes.length, sampleChecks, maskPatternCounts, existingOutput,
  };
}

async function writePreview(batch, sampleId, filename) {
  const fullDoc = await PDFDocument.load(batch.bytes, { ignoreEncryption: true });
  const pageIndex = batch.ids.indexOf(sampleId);
  assert(pageIndex >= 0, `Preview ticket ${sampleId} not found in ${path.basename(batch.file)}`);
  const preview = await PDFDocument.create();
  const [page] = await preview.copyPages(fullDoc, [pageIndex]);
  preview.addPage(page);
  const bytes = await preview.save({ useObjectStreams: true });
  const verify = await PDFDocument.load(bytes, { ignoreEncryption: true });
  assert(verify.getPageCount() === 1 && pageText(verify, verify.getPage(0))[0] === batch.task.name,
    `Preview verification failed for ${sampleId}`);
  const target = path.join(PREVIEW_DIR, filename);
  assert(!fs.existsSync(target), `Refusing to overwrite existing preview: ${target}`);
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  fs.writeFileSync(target, bytes);
  return { file: path.relative(ROOT, target), ticketId: sampleId, name: batch.task.name, pageCount: 1 };
}

async function main() {
  assert(fs.existsSync(MANIFEST_PATH), 'Existing generation manifest is missing.');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const previousRecords = existingNameRecords(manifest);
  const allRequestedIds = new Set();
  const archivedFiles = [
    {
      from: path.join(NAME_DIR, 'IKD028-IKD050__indra-kumar__name-and-qr.pdf'),
      to: path.join(SUPERSEDED_DIR, 'IKD028-IKD050__wrong-name-Indra-Kumar__superseded.pdf'),
    },
    {
      from: path.join(OUTPUT_DIR, 'samples', 'sample_name_qr_IKD028_Indra-Kumar.pdf'),
      to: path.join(SUPERSEDED_DIR, 'previews', 'sample_name_qr_IKD028__wrong-name-Indra-Kumar__superseded.pdf'),
    },
    {
      from: path.join(OUTPUT_DIR, 'app-preview', 'IKD028-day-card.pdf'),
      to: path.join(SUPERSEDED_DIR, 'previews', 'IKD028-day-card__wrong-name-Indra-Kumar__superseded.pdf'),
    },
  ];
  for (const file of archivedFiles) {
    assert(fs.existsSync(file.from), `Incorrect IKD preview/output was not found: ${file.from}`);
    assert(!fs.existsSync(file.to), `Refusing to overwrite archived PDF: ${file.to}`);
  }

  const prepared = tasks.map(task => {
    const ids = idsFor(task);
    const existing = ids.map(id => previousRecords.get(id)).filter(Boolean);
    const correct = existing.filter(record => record.name === task.name);
    const incorrect = existing.filter(record => record.name !== task.name);
    const missing = ids.length - existing.length;
    return {
      task,
      ids,
      missing,
      corrected: incorrect.length,
      skippedCorrect: correct.length,
      previousOverlaps: existing.map((record, index) => ({ id: ids.find(id => previousRecords.get(id) === record), ...record })),
    };
  });
  assert(prepared.reduce((sum, item) => sum + item.missing, 0) === 877, 'Expected 877 missing requested tickets.');
  assert(prepared.reduce((sum, item) => sum + item.corrected, 0) === 23, 'Expected 23 incorrect IKD tickets to correct.');
  assert(prepared.reduce((sum, item) => sum + item.skippedCorrect, 0) === 0, 'An already-correct requested ticket was found; stop to avoid duplicate output.');

  const sourceNames = Array.from(new Set(tasks.map(task => task.source)));
  const templates = new Map(sourceNames.map(source => [source, readTemplate(source)]));
  const previewDestinations = [
    path.join(PREVIEW_DIR, 'sample_IKD001_Indra-Kumar-Daga.pdf'),
    path.join(PREVIEW_DIR, 'sample_KK001_Kamlesh-Kejriwal.pdf'),
  ];
  for (const file of previewDestinations) assert(!fs.existsSync(file), `Refusing to overwrite existing preview: ${file}`);
  assert(!fs.existsSync(REPORT_PATH), `Refusing to overwrite existing report: ${REPORT_PATH}`);
  const batches = [];
  for (const task of tasks) {
    const batch = await createBatch(task, templates.get(task.source), previousRecords, allRequestedIds);
    batches.push(batch);
    if (global.gc) global.gc();
  }

  const outputs = batches.map(batch => ({ path: batch.file, bytes: batch.bytes, exists: batch.existingOutput }));
  for (const output of outputs.filter(item => !item.exists)) fs.writeFileSync(output.path, output.bytes, { flag: 'wx' });

  const previewRows = [];
  const ikdBatch = batches.find(batch => batch.task.prefix === 'IKD');
  const kkBatch = batches.find(batch => batch.task.prefix === 'KK');
  previewRows.push(await writePreview(ikdBatch, 'IKD001', 'sample_IKD001_Indra-Kumar-Daga.pdf'));
  previewRows.push(await writePreview(kkBatch, 'KK001', 'sample_KK001_Kamlesh-Kejriwal.pdf'));

  const archivedResults = [];
  for (const file of archivedFiles) {
    const bytes = fs.readFileSync(file.from);
    const digest = sha256(bytes);
    fs.mkdirSync(path.dirname(file.to), { recursive: true });
    fs.renameSync(file.from, file.to);
    assert(sha256(fs.readFileSync(file.to)) === digest, `Archived PDF bytes changed while moving ${path.basename(file.from)}.`);
    archivedResults.push({ from: path.relative(ROOT, file.from), to: path.relative(ROOT, file.to), sha256: digest, preservedBytes: true });
  }

  const report = {
    generated: batches.reduce((sum, batch) => sum + batch.ids.length, 0),
    corrected: prepared.reduce((sum, item) => sum + item.corrected, 0),
    missingGenerated: prepared.reduce((sum, item) => sum + item.missing, 0),
    skippedAlreadyCorrect: prepared.reduce((sum, item) => sum + item.skippedCorrect, 0),
    duplicateIdsAmongNewTickets: 0,
    existingIncorrectOverlap: prepared.flatMap(item => item.previousOverlaps.map(row => ({
      id: row.id,
      oldName: row.name,
      newName: item.task.name,
      previousRange: row.range,
    }))),
    archivedPreviousIncorrectPdfs: archivedResults,
    ranges: batches.map(batch => ({
      range: `${idFor(batch.task, batch.task.start)}-${idFor(batch.task, batch.task.end)}`,
      name: batch.task.name,
      sourceArtwork: batch.task.source,
      ticketCount: batch.ids.length,
      pageCount: batch.ids.length,
      pageSize: { width: batch.width, height: batch.height },
      qrSizePt: QR_SIZE,
      nameFontSizePt: batch.fontSize,
      whiteBox: batch.box,
      everyQrDecoded: true,
      everyPageNameVerified: true,
      sampledQrChecks: batch.sampleChecks,
      qrMaskPatternCounts: batch.maskPatternCounts,
      output: path.relative(ROOT, batch.file),
      existingOutputValidated: batch.existingOutput,
      sha256: sha256(batch.bytes),
    })),
    previews: previewRows,
    existingCorrectRangesLeftUnchanged: [
      'KK051-KK100', 'KKS051-KKS100', 'MGR051-MGR100', 'MKA051-MKA100',
      'PB051-PB100', 'PRJ051-PRJ100', 'RK051-RK100', 'SGARG0501-SGARG1000',
      'IKD051-IKD100',
    ],
    sourceIntegrity: sourceNames.map(source => ({ source, sha256: templates.get(source).sha256, unchanged: sha256(fs.readFileSync(templates.get(source).path)) === templates.get(source).sha256 })),
  };
  assert(report.generated === 900 && report.corrected === 23 && report.missingGenerated === 877,
    'Final ticket counts do not match the requested work.');
  assert(report.sourceIntegrity.every(item => item.unchanged), 'One or more source PDFs changed during generation.');
  fs.mkdirSync(CORRECTION_DIR, { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log(JSON.stringify({
    report: path.relative(ROOT, REPORT_PATH), generated: report.generated,
    missingGenerated: report.missingGenerated, corrected: report.corrected,
    skippedAlreadyCorrect: report.skippedAlreadyCorrect, previews: report.previews,
    archivedPreviousIncorrectPdfs: report.archivedPreviousIncorrectPdfs,
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
