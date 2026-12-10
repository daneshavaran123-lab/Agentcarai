// خواندن مقدار سلول اکسل به متن

import type ExcelJS from "exceljs";

export function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("").trim();
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text).trim();
    if ("error" in v) return "";
  }
  return String(v).trim();
}

/**
 * فایل اکسل را باز می‌کند. بعضی برنامه‌ها (مثلاً کتابخانه‌های ‎.NET‎) فایل را درست ولی به شکلی می‌سازند
 * که exceljs نمی‌خواند: نشانه‌ی BOM اول فایل‌های XML، یا پیشوند فضای نام روی برچسب‌ها (‎<x:sheet>‎).
 * اگر فایل باز نشد، این‌ها یکدست و دوباره امتحان می‌شود.
 */
export async function loadWorkbook(buffer: Buffer | ArrayBuffer): Promise<ExcelJS.Workbook> {
  const { default: Excel } = await import("exceljs");
  const first = new Excel.Workbook();
  try {
    await first.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    return first;
  } catch (e) {
    const fixed = await repairXlsx(buffer);
    if (!fixed) throw e;
    const wb = new Excel.Workbook();
    await wb.xlsx.load(fixed as unknown as ExcelJS.Buffer);
    return wb;
  }
}

const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

/** متن یک بخش XML را یکدست می‌کند؛ اگر چیزی عوض نشد همان را برمی‌گرداند. */
export function normalizeXlsxXml(text: string): string {
  let out = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const m = out.match(new RegExp(`xmlns:([A-Za-z_][\\w.-]*)="${MAIN_NS.replace(/[./]/g, "\\$&")}"`));
  if (m) {
    const p = m[1];
    out = out
      .replace(new RegExp(`<${p}:`, "g"), "<")
      .replace(new RegExp(`</${p}:`, "g"), "</")
      .replace(new RegExp(`xmlns:${p}="`, "g"), 'xmlns="');
  }
  return out;
}

async function repairXlsx(buffer: Buffer | ArrayBuffer): Promise<Buffer | null> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(buffer);
  let changed = false;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !/\.(xml|rels)$/i.test(name)) continue;
    const text = await entry.async("string");
    const fixed = normalizeXlsxXml(text);
    if (fixed !== text) {
      zip.file(name, fixed);
      changed = true;
    }
  }
  return changed ? zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) : null;
}
