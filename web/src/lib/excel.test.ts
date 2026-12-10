import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { cellText, loadWorkbook, normalizeXlsxXml } from "./excel";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

/** همان شکلی که برنامه‌های ‎.NET‎ می‌سازند: BOM اول هر XML و پیشوند ‎x:‎ روی برچسب‌ها */
async function dotnetStyle(buf: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !/\.(xml|rels)$/i.test(name)) continue;
    let t = await entry.async("string");
    if (t.includes(`xmlns="${MAIN}"`)) {
      t = t.replace(/<(\/?)([A-Za-z])/g, "<$1x:$2").replace(`xmlns="${MAIN}"`, `xmlns:x="${MAIN}"`);
    }
    zip.file(name, "﻿" + t);
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

test("پیشوند فضای نام و BOM برداشته می‌شود", () => {
  const src = `﻿<?xml version="1.0"?><x:sst xmlns:x="${MAIN}"><x:si><x:t>پژو</x:t></x:si></x:sst>`;
  assert.equal(normalizeXlsxXml(src), `<?xml version="1.0"?><sst xmlns="${MAIN}"><si><t>پژو</t></si></sst>`);
  const plain = `<?xml version="1.0"?><sst xmlns="${MAIN}"/>`;
  assert.equal(normalizeXlsxXml(plain), plain);
});

test("اکسل ساخته‌شده با برنامه‌های ‎.NET‎ هم خوانده می‌شود", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("خودروها");
  ws.addRow(["برند", "مدل", "قیمت"]);
  ws.addRow(["کیا", "سراتو", 1500]);
  const odd = await dotnetStyle(Buffer.from(await wb.xlsx.writeBuffer()));
  await assert.rejects(new ExcelJS.Workbook().xlsx.load(odd as unknown as ExcelJS.Buffer));

  const read = await loadWorkbook(odd);
  const sheet = read.getWorksheet("خودروها");
  assert.ok(sheet);
  assert.equal(cellText(sheet.getCell("B2").value), "سراتو");
  assert.equal(cellText(sheet.getCell("C2").value), "1500");
});
