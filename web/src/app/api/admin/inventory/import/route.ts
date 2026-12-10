import { adminOr401 } from "@/lib/auth";
import { importInventory } from "@/lib/inventory";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "فایلی انتخاب نشده" }, { status: 400 });
  if (!/\.xlsx$/i.test(file.name)) return Response.json({ error: "فقط فایل ‎.xlsx‎ (اکسل جدید) پشتیبانی می‌شود" }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) return Response.json({ error: "حجم فایل بیش از ۱۰ مگابایت است" }, { status: 413 });
  try {
    const result = await importInventory(Buffer.from(await file.arrayBuffer()), file.name, form.get("fullSync") === "on");
    return Response.json(result);
  } catch (e) {
    console.error("import failed", e);
    return Response.json({ error: e instanceof Error ? e.message : "خطا در خواندن فایل" }, { status: 400 });
  }
}
