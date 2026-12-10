import { revalidatePath } from "next/cache";
import { adminOr401 } from "@/lib/auth";
import { AVATAR_MAX_BYTES, sniffImage } from "@/lib/avatar";
import { q, q1 } from "@/lib/db";
import { getAvatar, setSetting, type AvatarSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Slot = "main" | "talking";
const FIELD: Record<Slot, "imageId" | "talkingImageId"> = { main: "imageId", talking: "talkingImageId" };

function slotOf(v: unknown): Slot | null {
  return v === "main" || v === "talking" ? v : null;
}

async function replaceImage(slot: Slot, newId: number | null): Promise<AvatarSettings> {
  const avatar = await getAvatar();
  const old = avatar[FIELD[slot]];
  const next: AvatarSettings = { ...avatar, [FIELD[slot]]: newId };
  if (slot === "main" && newId) next.style = "image";
  if (slot === "main" && !newId) {
    // بدون تصویر اصلی، تصویر دهان‌باز هم بی‌معنی است
    if (next.talkingImageId) await q("DELETE FROM assets WHERE id = $1 AND kind = 'avatar'", [next.talkingImageId]);
    next.talkingImageId = null;
    next.style = "builtin";
  }
  await setSetting("avatar", next);
  if (old && old !== newId) await q("DELETE FROM assets WHERE id = $1 AND kind = 'avatar'", [old]);
  revalidatePath("/admin/settings");
  return next;
}

/** بارگذاری تصویر آواتار (فرم: file و slot=main|talking) */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const slot = slotOf(form?.get("slot"));
  if (!slot) return Response.json({ error: "نوع تصویر نامعتبر است" }, { status: 400 });
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "فایلی انتخاب نشده" }, { status: 400 });
  if (file.size > AVATAR_MAX_BYTES) return Response.json({ error: "حجم تصویر باید کمتر از ۲ مگابایت باشد" }, { status: 413 });
  const buf = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(buf);
  if (!mime) return Response.json({ error: "فقط تصویر PNG، JPG یا WebP" }, { status: 400 });
  const row = await q1<{ id: number }>(
    "INSERT INTO assets (kind, mime, data) VALUES ('avatar', $1, $2) RETURNING id",
    [mime, Buffer.from(buf)],
  );
  const avatar = await replaceImage(slot, row!.id);
  return Response.json({ ok: true, id: row!.id, avatar });
}

/** حذف تصویر: ‎?slot=main|talking‎ */
export async function DELETE(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const slot = slotOf(new URL(req.url).searchParams.get("slot"));
  if (!slot) return Response.json({ error: "نوع تصویر نامعتبر است" }, { status: 400 });
  const avatar = await replaceImage(slot, null);
  return Response.json({ ok: true, avatar });
}
