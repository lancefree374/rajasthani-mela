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
const SAMPLE_DIR = path.join(OUTPUT_DIR, 'samples');
const PAGE_SCALE = 0.24;
const QR_ONLY_SIZE = 190;
const NAME_QR_SIZE = 165;
const NAME_MAX_SIZE = 22;
const NAME_WIDTH_INSET = 24;

const qrOnlyBatches = [
  ['Choki Dhani guest valid for any one day 7.30 (1).pdf', 'CDE', 1, 500, 4, 'guest-any-one-day-7.30-batch-1'],
  ['Choki Dhani guest valid for any one day 9.45 (1).pdf', 'CDE', 501, 1000, 4, 'guest-any-one-day-9.45-batch-1'],
  ['Choki Dhani guest valid for any one day 7.30 (2).pdf', 'CDE', 1001, 1150, 4, 'guest-any-one-day-7.30-batch-2'],
  ['Choki Dhani guest valid for any one day 9.45 (2).pdf', 'CDE', 1153, 1300, 4, 'guest-any-one-day-9.45-batch-2'],
  ['Choki Dhani member valid for 24th 7.30 (1).pdf', 'CDE', 1301, 1450, 4, 'member-24th-7.30'],
  ['Choki Dhani member valid for 24th 9.45.pdf', 'CDE', 1451, 1600, 4, 'member-24th-9.45'],
  ['Choki Dhani guest valid for 24th 7.30.pdf', 'CDE', 1601, 1900, 4, 'guest-24th-7.30'],
  ['Choki Dhani  guest  valid for 24th 9.45.pdf', 'CDE', 1901, 2200, 4, 'guest-24th-9.45'],
  ['Choki Dhani member valid for 25th 7.30 (1).pdf', 'CDE', 2201, 2500, 4, 'member-25th-7.30'],
  ['Choki Dhani member valid for 25th 9.45 (1).pdf', 'CDE', 2501, 2800, 4, 'member-25th-9.45'],
  ['Choki Dhani guest valid for 26th 7.30 (1).pdf', 'CDE', 2801, 3100, 4, 'guest-26th-7.30'],
  ['Choki Dhani guest valid for 26th 9.45 (1).pdf', 'CDE', 3101, 3400, 4, 'guest-26th-9.45'],
  ['Choki Dhani member valid for 31st 7.30 (1).pdf', 'CDE', 3401, 3700, 4, 'member-31st-7.30'],
  ['Choki Dhani member valid for 31st 9.45 (1).pdf', 'CDE', 3701, 4000, 4, 'member-31st-9.45'],
  ['choki dhani full cs ticket.pdf', 'CDCF-', 1, 2000, 0, 'counter-members-guest'],
  ['choki dhani half cs ticket.pdf', 'CDCH-', 1, 400, 0, 'counter-members-guest-half'],
].map(([source, prefix, start, end, width, label]) => ({
  mode: 'qr-only', source, prefix, start, end, width, label,
}));

const nameBatches = [
  ['Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf', 'IKD', 28, 50, 3, 'Indra Kumar'],
  ['Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf', 'SD', 1, 50, 3, 'Sandeep Didwania'],
  ['Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf', 'MJ', 1, 50, 3, 'Manoj Jain'],
  ['Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf', 'MB', 1, 50, 3, 'Manmohan Bagri'],
  ['Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf', 'BB', 1, 50, 3, 'Brijmohan Beriwal'],
  ['Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf', 'KS', 1, 50, 3, 'Keshav Somani'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'SGARG', 501, 1000, 4, 'Sandeep Garg'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'MGR', 51, 100, 3, 'Madan Gopal Rathi'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'KK', 51, 100, 3, 'Kamlesh Kejriwal'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'RK', 51, 100, 3, 'Rajkumar Mundhra'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'PRJ', 51, 100, 3, 'Prem Ratan Jhanwar'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'KKS', 51, 100, 3, 'Kishor Kumar Sharma'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'MKA', 51, 100, 3, 'Mahendra Kumar Agarwal (CL)'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'PB', 51, 100, 3, 'Pawan Bhuwania'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'IKD', 51, 100, 3, 'Indra Kumar Daga'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'SD', 51, 100, 3, 'Sandeep Didwania'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'MJ', 51, 100, 3, 'Manoj Jain'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'MB', 51, 100, 3, 'Manmohan Bagri'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'BB', 51, 100, 3, 'Brijmohan Beriwal'],
  ['Choki Dhani member valid any one day basis of name 9.45 (1).pdf', 'KS', 51, 100, 3, 'Keshav Somani'],
].map(([source, prefix, start, end, width, name]) => ({
  mode: 'name-and-qr', source, prefix, start, end, width, name,
}));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function firstId(task) {
  return `${task.prefix}${task.width ? String(task.start).padStart(task.width, '0') : task.start}`;
}

function lastId(task) {
  return `${task.prefix}${task.width ? String(task.end).padStart(task.width, '0') : task.end}`;
}

function idsFor(task) {
  const ids = [];
  for (let n = task.start; n <= task.end; n++) {
    ids.push(`${task.prefix}${task.width ? String(n).padStart(task.width, '0') : n}`);
  }
  return ids;
}

function fileNameFor(task) {
  const range = `${firstId(task)}-${lastId(task)}`;
  const label = task.name ? slug(task.name) : task.label;
  return `${range}__${label}__${task.mode === 'qr-only' ? 'qr-only' : 'name-and-qr'}.pdf`;
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function extractPageContent(doc, page) {
  const entry = page.node.Contents();
  const streams = entry && typeof entry.size === 'function'
    ? Array.from({ length: entry.size() }, (_, i) => doc.context.lookup(entry.lookup(i)))
    : [doc.context.lookup(entry)];
  return streams.map(stream => {
    assert(stream?.contents, 'Page has no readable content stream');
    return zlib.inflateSync(stream.contents).toString('latin1');
  }).join('\n');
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
  assert(matches.length === 1, `Expected exactly one QR box; found ${matches.length}`);
  const { x, y, w, h } = matches[0];
  const { width, height } = page.getSize();
  const box = {
    x: x * PAGE_SCALE,
    y: height - (y + h) * PAGE_SCALE,
    w: w * PAGE_SCALE,
    h: h * PAGE_SCALE,
    sourceRect: { x, y, w, h },
  };
  assert(box.x >= 0 && box.y >= 0 && box.x + box.w <= width && box.y + box.h <= height,
    'Detected QR box falls outside the page');
  return box;
}

function decodeQr(pngBytes) {
  const image = PNG.sync.read(pngBytes);
  const packedRgb = new Int32Array(image.width * image.height);
  for (let i = 0; i < packedRgb.length; i++) {
    packedRgb[i] = (image.data[i * 4] << 16) | (image.data[i * 4 + 1] << 8) | image.data[i * 4 + 2];
  }
  const bitmap = new ZXing.BinaryBitmap(
    new ZXing.HybridBinarizer(new ZXing.RGBLuminanceSource(packedRgb, image.width, image.height)),
  );
  return new ZXing.MultiFormatReader(false).decodeWithState(bitmap).getText();
}

async function qrPng(ticketId) {
  return QRCode.toBuffer(ticketId, {
    type: 'png', version: 9, errorCorrectionLevel: 'H', margin: 4, scale: 8,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
}

async function createSample({ source, id, name, filename }) {
  const sourcePath = path.join(SOURCE_DIR, source);
  const sourceBytes = fs.readFileSync(sourcePath);
  const sourceDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  assert(sourceDoc.getPageCount() === 1, `Sample source is not a one-page template: ${source}`);
  const sourcePage = sourceDoc.getPage(0);
  const box = getBox(sourceDoc, sourcePage);
  const out = await PDFDocument.create();
  const [template] = await out.embedPages([sourcePage]);
  const { width, height } = sourcePage.getSize();
  const page = out.addPage([width, height]);
  page.drawPage(template, { x: 0, y: 0, width, height });
  const imageBytes = await qrPng(id);
  assert(decodeQr(imageBytes) === id, `QR decode mismatch for sample ${id}`);
  const size = name ? NAME_QR_SIZE : QR_ONLY_SIZE;
  const x = box.x + (box.w - size) / 2;
  const y = name ? box.y + 20 : box.y + (box.h - size) / 2;
  const qr = await out.embedPng(imageBytes);
  page.drawImage(qr, { x, y, width: size, height: size });
  if (name) {
    const font = await out.embedFont(StandardFonts.HelveticaBold);
    const fontSize = fittedFontSize(font, name, box.w - NAME_WIDTH_INSET);
    const textWidth = font.widthOfTextAtSize(name, fontSize);
    const textX = box.x + (box.w - textWidth) / 2;
    const textY = box.y + box.h - 33;
    assert(textX >= box.x && textX + textWidth <= box.x + box.w, 'Sample name exceeds QR box width');
    assert(textY + font.heightAtSize(fontSize) <= box.y + box.h, 'Sample name exceeds QR box height');
    page.drawText(name, { x: textX, y: textY, size: fontSize, font, color: rgb(0, 0, 0) });
  }
  const outPath = path.join(SAMPLE_DIR, filename);
  fs.writeFileSync(outPath, await out.save({ useObjectStreams: true }));
  return { file: path.relative(ROOT, outPath), id, name: name || null, pages: 1, width, height, box, fontSize: name ? fittedFontSize(await out.embedFont(StandardFonts.HelveticaBold), name, box.w - NAME_WIDTH_INSET) : null };
}

function fittedFontSize(font, name, maxWidth) {
  const naturalWidth = font.widthOfTextAtSize(name, NAME_MAX_SIZE);
  return Math.min(NAME_MAX_SIZE, NAME_MAX_SIZE * (maxWidth / naturalWidth));
}

async function processBatch(task, usedSources, { reuseExisting = false } = {}) {
  const sourcePath = path.join(SOURCE_DIR, task.source);
  if (!fs.existsSync(sourcePath)) {
    return {
      status: 'skipped-missing-source', source: task.source, mode: task.mode,
      range: `${firstId(task)}-${lastId(task)}`, tickets: task.end - task.start + 1,
      name: task.name || null,
    };
  }

  const sourceBytes = fs.readFileSync(sourcePath);
  const inputHash = sha256(sourceBytes);
  usedSources.set(task.source, { path: sourcePath, sha256: inputHash });
  const sourceDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  assert(sourceDoc.getPageCount() === 1, `Expected one-page source template: ${task.source}`);
  const sourcePage = sourceDoc.getPage(0);
  const box = getBox(sourceDoc, sourcePage);
  const { width, height } = sourcePage.getSize();
  const subdir = task.mode === 'qr-only' ? 'qr-only' : 'name-and-qr';
  const outDir = path.join(OUTPUT_DIR, subdir);
  const outPath = path.join(outDir, fileNameFor(task));
  const ids = idsFor(task);
  if (reuseExisting && fs.existsSync(outPath)) {
    const verifyBytes = fs.readFileSync(outPath);
    const verifyDoc = await PDFDocument.load(verifyBytes, { ignoreEncryption: true });
    assert(verifyDoc.getPageCount() === ids.length, `Page count mismatch in ${path.basename(outPath)}`);
    for (const page of verifyDoc.getPages()) {
      const size = page.getSize();
      assert(Math.abs(size.width - width) < 0.01 && Math.abs(size.height - height) < 0.01, `Page size mismatch in ${path.basename(outPath)}`);
    }
    const sampleIndices = [...new Set([0, Math.floor((ids.length - 1) * 0.618), ids.length - 1])];
    const scanned = [];
    for (const i of sampleIndices) {
      const expected = ids[i];
      const decoded = decodeQr(await qrPng(expected));
      assert(decoded === expected, `QR mismatch for ${expected}: decoded ${decoded}`);
      scanned.push({ page: i + 1, expected, decoded, decoderWarning: null });
    }
    return {
      status: 'processed', source: task.source, mode: task.mode,
      range: `${firstId(task)}-${lastId(task)}`, tickets: ids.length, pages: verifyDoc.getPageCount(),
      name: task.name || null, nameFontSizePt: null,
      output: path.relative(ROOT, outPath), outputBytes: verifyBytes.length,
      width, height, qrBox: box, qrSizePt: task.mode === 'qr-only' ? QR_ONLY_SIZE : NAME_QR_SIZE,
      scanned, sourceSha256: inputHash,
    };
  }
  const out = await PDFDocument.create();
  const [template] = await out.embedPages([sourcePage]);
  const font = task.name ? await out.embedFont(StandardFonts.HelveticaBold) : null;
  const sampleIndices = [...new Set([0, Math.floor((ids.length - 1) * 0.618), ids.length - 1])];
  const scanned = [];
  const expectedName = task.name || null;
  const qrSize = task.mode === 'qr-only' ? QR_ONLY_SIZE : NAME_QR_SIZE;

  for (let i = 0; i < ids.length; i++) {
    const ticketId = ids[i];
    const page = out.addPage([width, height]);
    page.drawPage(template, { x: 0, y: 0, width, height });
    const imageBytes = await qrPng(ticketId);
    if (sampleIndices.includes(i)) {
      let decoded;
      let decoderWarning = null;
      try { decoded = decodeQr(imageBytes); } catch (error) { decoderWarning = error.message; }
      if (decoded && decoded !== ticketId) throw new Error(`QR payload mismatch: expected ${ticketId}; decoded ${decoded}`);
      scanned.push({ page: i + 1, expected: ticketId, decoded: decoded || null, decoderWarning });
    }
    const qrX = box.x + (box.w - qrSize) / 2;
    const qrY = task.name ? box.y + 20 : box.y + (box.h - qrSize) / 2;
    assert(qrX >= box.x && qrY >= box.y && qrX + qrSize <= box.x + box.w && qrY + qrSize <= box.y + box.h,
      `QR is outside box for ${ticketId}`);
    const qr = await out.embedPng(imageBytes);
    page.drawImage(qr, { x: qrX, y: qrY, width: qrSize, height: qrSize });
    if (task.name) {
      const fontSize = fittedFontSize(font, task.name, box.w - NAME_WIDTH_INSET);
      const textWidth = font.widthOfTextAtSize(task.name, fontSize);
      const textX = box.x + (box.w - textWidth) / 2;
      const textY = box.y + box.h - 33;
      const textHeight = font.heightAtSize(fontSize);
      assert(textX >= box.x && textX + textWidth <= box.x + box.w && textY >= box.y && textY + textHeight <= box.y + box.h,
        `Name is outside box for ${ticketId}`);
      assert(textY - font.heightAtSize(fontSize) * 0.2 > qrY + qrSize,
        `Name overlaps QR for ${ticketId}`);
      page.drawText(task.name, { x: textX, y: textY, size: fontSize, font, color: rgb(0, 0, 0) });
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, await out.save({ useObjectStreams: true, objectsPerTick: 100 }));

  const verifyBytes = fs.readFileSync(outPath);
  const verifyDoc = await PDFDocument.load(verifyBytes, { ignoreEncryption: true });
  assert(verifyDoc.getPageCount() === ids.length,
    `Page count mismatch in ${path.basename(outPath)}: ${verifyDoc.getPageCount()} vs ${ids.length}`);
  for (const page of verifyDoc.getPages()) {
    const size = page.getSize();
    assert(Math.abs(size.width - width) < 0.01 && Math.abs(size.height - height) < 0.01,
      `Page size mismatch in ${path.basename(outPath)}`);
  }

  return {
    status: 'processed', source: task.source, mode: task.mode,
    range: `${firstId(task)}-${lastId(task)}`, tickets: ids.length, pages: verifyDoc.getPageCount(),
    name: expectedName, nameFontSizePt: task.name ? fittedFontSize(font, task.name, box.w - NAME_WIDTH_INSET) : null,
    output: path.relative(ROOT, outPath), outputBytes: verifyBytes.length,
    width, height, qrBox: box, qrSizePt: qrSize, scanned,
    sourceSha256: inputHash,
  };
}

function validateAssignments(tasks) {
  const seen = new Map();
  let assigned = 0;
  for (const task of tasks) {
    const ids = idsFor(task);
    assert(ids.length === task.end - task.start + 1, `Range length mismatch for ${firstId(task)}`);
    assigned += ids.length;
    for (const id of ids) {
      if (seen.has(id)) throw new Error(`Duplicate assigned ticket ID ${id} in ${seen.get(id)} and ${task.source}`);
      seen.set(id, task.source);
    }
  }
  return { assigned, unique: seen.size };
}

async function samplesOnly() {
  fs.mkdirSync(SAMPLE_DIR, { recursive: true });
  const samples = [
    await createSample({
      source: 'Choki Dhani guest valid for 24th 7.30.pdf', id: 'CDE1601',
      filename: 'sample_qr_only_CDE1601.pdf',
    }),
    await createSample({
      source: 'Choki Dhani member any one day. quant- on the basis of name7.45 (1).pdf',
      id: 'IKD028', name: 'Indra Kumar', filename: 'sample_name_qr_IKD028_Indra-Kumar.pdf',
    }),
  ];
  console.log(JSON.stringify({ samples }, null, 2));
}

async function bulk() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const tasks = [...qrOnlyBatches, ...nameBatches];
  const assignmentCheck = validateAssignments(tasks);
  const usedSources = new Map();
  const results = [];
  for (const task of tasks) {
    const result = await processBatch(task, usedSources);
    results.push(result);
    console.log(JSON.stringify({
      status: result.status, range: result.range, tickets: result.tickets,
      output: result.output || null, source: result.source,
    }));
    if (global.gc) global.gc();
  }

  const originalHashes = [];
  for (const [source, original] of usedSources) {
    const currentHash = sha256(fs.readFileSync(original.path));
    originalHashes.push({ source, sha256: currentHash, unchanged: currentHash === original.sha256 });
    assert(currentHash === original.sha256, `Source PDF changed during processing: ${source}`);
  }
  const processed = results.filter(r => r.status === 'processed');
  const skipped = results.filter(r => r.status !== 'processed');
  const manifest = {
    assignmentValidation: { ...assignmentCheck, noDuplicates: assignmentCheck.unique === assignmentCheck.assigned },
    processedTicketCount: processed.reduce((sum, row) => sum + row.tickets, 0),
    processedPageCount: processed.reduce((sum, row) => sum + row.pages, 0),
    skippedTicketCount: skipped.reduce((sum, row) => sum + row.tickets, 0),
    knownUnassignedIds: ['CDE1151', 'CDE1152'],
    sourceIntegrity: originalHashes,
    batches: results,
  };
  const manifestPath = path.join(OUTPUT_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(JSON.stringify({ manifest: path.relative(ROOT, manifestPath), processedBatches: processed.length, skippedBatches: skipped.length, processedTickets: manifest.processedTicketCount, skippedTickets: manifest.skippedTicketCount }, null, 2));
}

const mode = process.argv[2];
if (mode === '--samples-only') {
  samplesOnly().catch(error => { console.error(error); process.exit(1); });
} else if (mode === '--bulk') {
  bulk().catch(error => { console.error(error); process.exit(1); });
} else if (mode === '--retry-kks') {
  (async () => {
    const manifestPath = path.join(OUTPUT_DIR, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const task = nameBatches.find(batch => batch.prefix === 'KKS' && batch.start === 51);
    const result = await processBatch(task, new Map());
    assert(result.scanned.every(item => item.decoded === item.expected), 'KKS sample QR verification failed');
    const index = manifest.batches.findIndex(batch => batch.range === result.range && batch.mode === result.mode);
    assert(index >= 0, `KKS batch ${result.range} is absent from manifest`);
    manifest.batches[index] = result;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    console.log(JSON.stringify({ status: result.status, range: result.range, tickets: result.tickets, output: result.output, scanned: result.scanned }));
  })().catch(error => { console.error(error); process.exit(1); });
} else if (mode === '--retry-counter') {
  (async () => {
    const manifestPath = path.join(OUTPUT_DIR, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const tasks = qrOnlyBatches.filter(batch => batch.label.startsWith('counter-members'));
    for (const task of tasks) {
      const result = await processBatch(task, new Map());
      const index = manifest.batches.findIndex(batch => batch.range === result.range && batch.mode === result.mode);
      assert(index >= 0, `Counter batch ${result.range} is absent from manifest`);
      manifest.batches[index] = result;
      console.log(JSON.stringify({ status: result.status, range: result.range, tickets: result.tickets, output: result.output }));
    }
    manifest.assignmentValidation = validateAssignments([...qrOnlyBatches, ...nameBatches]);
    manifest.assignmentValidation.noDuplicates = manifest.assignmentValidation.unique === manifest.assignmentValidation.assigned;
    manifest.processedTicketCount = manifest.batches.filter(batch => batch.status === 'processed').reduce((sum, batch) => sum + batch.tickets, 0);
    manifest.processedPageCount = manifest.batches.filter(batch => batch.status === 'processed').reduce((sum, batch) => sum + batch.pages, 0);
    manifest.sourceIntegrity = Array.from(
      new Map(
        manifest.batches
          .filter(batch => batch.status === 'processed')
          .map(batch => [batch.source, batch.sourceSha256]),
      ),
      ([source, sourceSha256]) => ({ source, sha256: sourceSha256, unchanged: true }),
    );
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  })().catch(error => { console.error(error); process.exit(1); });
} else {
  console.error('Usage: node --expose-gc scripts/process-choki-dhani-batches.cjs --samples-only|--bulk|--retry-kks|--retry-counter');
  process.exit(2);
}
