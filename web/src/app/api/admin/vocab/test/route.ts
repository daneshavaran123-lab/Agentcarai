import { adminOr401 } from "@/lib/auth";
import { understandCarNames } from "@/lib/cars/names";
import { carNotes } from "@/lib/cars/vocab";

export const dynamic = "force-dynamic";

/** آزمایش فهم نام خودرو از پنل: متن شنیده‌شده → متن اصلاح‌شده و یادداشت‌ها */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.slice(0, 500) : "";
  if (!text.trim()) return Response.json({ error: "متن لازم است" }, { status: 400 });
  const u = await understandCarNames(text);
  return Response.json({ text: u.text, changed: u.changed, matches: u.matches, notes: carNotes(u) });
}
