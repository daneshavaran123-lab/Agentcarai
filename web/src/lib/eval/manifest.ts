// فهرست نمونه‌ها (اکسل یا CSV): نام فایل صوتی، متن درست، خودرو، برچسب

import ExcelJS from "exceljs";
import { cellText } from "../excel";
import { normalizeFa } from "../persian";

export type ManifestRow = { file: string; text: string; car: string; tags: string };

const HEAD: Record<keyof ManifestRow, string[]> = {
  file: ["file", "filename", "فایل", "نام فایل", "اسم فایل", "صدا"],
  text: ["text", "reference", "transcript", "متن", "متن درست", "جمله"],
  car: ["car", "model", "خودرو", "ماشین", "نام خودرو", "خودروی درست"],
  tags: ["tags", "tag", "برچسب", "برچسب‌ها", "توضیح", "لهجه"],
};

function mapHeader(cells: string[]): Partial<Record<keyof ManifestRow, number>> {
  const out: Partial<Record<keyof ManifestRow, number>> = {};
  cells.forEach((c, i) => {
    const n = normalizeFa(c);
    for (const [k, names] of Object.entries(HEAD) as [keyof ManifestRow, string[]][]) {
      if (out[k] === undefined && names.some((x) => normalizeFa(x) === n)) out[k] = i;
    }
  });
  return out;
}

/** CSV ساده با نقل‌قول («,» یا «;» یا تب) */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t", "،"].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export async function parseManifest(data: Buffer, filename: string): Promise<ManifestRow[]> {
  let grid: string[][];
  if (/\.xlsx$/i.test(filename)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(data as unknown as ExcelJS.Buffer);
    const ws = wb.worksheets.find((w) => w.rowCount > 1) ?? wb.worksheets[0];
    if (!ws) throw new Error("فایل اکسل خالی است");
    grid = [];
    ws.eachRow((r) => {
      const cells: string[] = [];
      r.eachCell({ includeEmpty: true }, (c, col) => (cells[col - 1] = cellText(c.value)));
      grid.push(Array.from(cells, (c) => c ?? ""));
    });
  } else {
    grid = parseCsv(data.toString("utf8"));
  }
  if (!grid.length) throw new Error("فایل فهرست خالی است");
  const head = mapHeader(grid[0]);
  if (head.file === undefined || head.text === undefined) {
    throw new Error("ستون‌های «فایل» و «متن» در ردیف اول پیدا نشد (ستون‌های اختیاری: «خودرو»، «برچسب»)");
  }
  const at = (r: string[], k: keyof ManifestRow) => (head[k] === undefined ? "" : (r[head[k]!] ?? "").trim());
  return grid
    .slice(1)
    .map((r) => ({ file: at(r, "file"), text: at(r, "text"), car: at(r, "car"), tags: at(r, "tags") }))
    .filter((r) => r.file);
}

/** «Rec 01.WAV» و «rec 01» یکی‌اند */
export const fileKey = (name: string) =>
  normalizeFa(name.split(/[\\/]/).pop() ?? name)
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .trim();
