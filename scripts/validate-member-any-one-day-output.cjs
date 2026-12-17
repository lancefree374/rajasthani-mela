const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { PDFDocument, PDFName, PDFDict } = require('pdf-lib');
const { PNG } = require('pngjs');
const ZXing = require('html5-qrcode/third_party/zxing-js.umd.js');

const root = path.resolve(__dirname, '..');
const outputDir = path.join(root, 'output', 'tickets', 'member-any-one-day');
const pdfPath = path.join(outputDir, 'member-any-one-day-24th-31st-2000-tickets.pdf');
const panel = { left: 222, right: 556, bottom: 462, top: 652 };
const samples = new Map([[0, 'ENTMEMA1D-1'], [999, 'ENTMEMA1D-1000'], [1999, 'ENTMEMA1D-2000']]);

function assert(value, message) { if (!value) throw new Error(message); }
function decodedImage(doc, page) {
  const resources = doc.context.lookup(page.node.Resources());
  const objects = doc.context.lookup(resources.lookup(PDFName.of('XObject'), PDFDict));
  return objects.keys().map((key) => doc.context.lookup(objects.get(key))).find((object) => object.dict?.get(PDFName.of('Subtype'))?.toString() === '/Image');
}
function readPayload(image) {
  const width = Number(image.dict.get(PDFName.of('Width')).asNumber());
  const height = Number(image.dict.get(PDFName.of('Height')).asNumber());
  const pixels = zlib.inflateSync(image.contents);
  assert(pixels.length === width * height * 3, `Unsupported embedded QR pixel format (${pixels.length} bytes).`);
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i += 1) {
    png.data[i * 4] = pixels[i * 3];
    png.data[i * 4 + 1] = pixels[i * 3 + 1];
    png.data[i * 4 + 2] = pixels[i * 3 + 2];
    png.data[i * 4 + 3] = 255;
  }
  const rgb = new Int32Array(width * height);
  for (let i = 0; i < rgb.length; i += 1) rgb[i] = (png.data[i * 4] << 16) | (png.data[i * 4 + 1] << 8) | png.data[i * 4 + 2];
  const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.RGBLuminanceSource(rgb, width, height)));
  return new ZXing.MultiFormatReader(false).decodeWithState(bitmap).getText();
}
function pageStreams(doc, page) {
  const contents = page.node.Contents();
  const refs = contents && typeof contents.size === 'function'
    ? Array.from({ length: contents.size() }, (_, index) => contents.lookup(index))
    : [contents];
  return refs.map((ref) => zlib.inflateSync(doc.context.lookup(ref).contents).toString('latin1'));
}

async function main() {
  const doc = await PDFDocument.load(await fs.readFile(pdfPath), { ignoreEncryption: true });
  assert(doc.getPageCount() === 2000, `PDF page count is ${doc.getPageCount()}.`);
  const checkedSamples = [];
  for (let index = 0; index < doc.getPageCount(); index += 1) {
    const page = doc.getPage(index);
    const image = decodedImage(doc, page);
    assert(image, `Page ${index + 1} is missing its QR image.`);
    const qrLayer = pageStreams(doc, page).at(-1) ?? '';
    assert(!/\bBT\b/.test(qrLayer), `Page ${index + 1} contains page-level text that may print a name.`);
    const positions = Array.from(qrLayer.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) cm/g));
    const position = positions.find((item) => Number(item[1]) > 0 || Number(item[2]) > 0);
    const scales = Array.from(qrLayer.matchAll(/([\d.]+) 0 0 \1 0 0 cm/g));
    const scale = scales.find((item) => Number(item[1]) > 10);
    assert(position && scale && /\/Image[^\s]* Do/.test(qrLayer), `Could not locate QR placement on page ${index + 1}.`);
    const x = Number(position[1]);
    const y = Number(position[2]);
    const width = Number(scale[1]);
    const height = width;
    assert(x >= panel.left && x + width <= panel.right && y >= panel.bottom && y + height <= panel.top, `QR on page ${index + 1} extends outside the designated white box: ${JSON.stringify({ x, y, width, height, panel })}.`);
    if (samples.has(index)) {
      const payload = readPayload(image);
      assert(payload === samples.get(index), `Page ${index + 1} QR payload mismatch: ${payload}.`);
      checkedSamples.push({ page: index + 1, expected: samples.get(index), decoded: payload, qrBoundsPt: { x, y, width, height } });
    }
  }
  const reportPath = path.join(outputDir, 'generation-report.json');
  const report = JSON.parse(await fs.readFile(reportPath, 'utf8'));
  report.outputValidation = {
    pageCount: doc.getPageCount(),
    qrImagesOnEveryPage: true,
    qrBoundsInsideWhiteBoxOnEveryPage: true,
    pageLevelNamesPresent: false,
    scannedQrSamples: checkedSamples,
    samplePageNumbers: [1, 1000, 2000],
    note: 'Actual embedded QR image streams were decoded with ZXing. Page-level content has no text; original text remains part of the untouched background artwork.',
  };
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify(report.outputValidation, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
