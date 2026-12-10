import { revalidatePath } from "next/cache";
import { adminOr401 } from "@/lib/auth";
import { AVATAR_MAX_BYTES, AVATAR_VIDEO_MAX_BYTES, sniffImage, sniffVideo } from "@/lib/avatar";
import { q, q1 } from "@/lib/db";
import { getAvatar, setSetting, type AvatarSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Slot = "main" | "talking" | "idleVideo" | "talkingVideo";
type Field = "imageId" | "talkingImageId" | "idleVideoId" | "talkingVideoId";
const FIELD: Record<Slot, Field> = {
  main: "imageId",
  talking: "talkingImageId",
  idleVideo: "idleVideoId",
  talkingVideo: "talkingVideoId",
};
const isVideoSlot = (slot: Slot) => slot === "idleVideo" || slot === "talkingVideo";

function slotOf(v: unknown): Slot | null {
  return v === "main" || v === "talking" || v === "idleVideo" || v === "talkingVideo" ? v : null;
}

const dropAsset = (id: number | null) =>
  id ? q("DELETE FROM assets WHERE id = $1 AND kind = 'avatar'", [id]) : Promise.resolve();

async function replaceAsset(slot: Slot, newId: number | null): Promise<AvatarSettings> {
  const avatar = await getAvatar();
  const old = avatar[FIELD[slot]];
  const next: AvatarSettings = { ...avatar, [FIELD[slot]]: newId };
  if (slot === "main" && newId && next.style === "builtin") next.style = "image";
  // در حالت «زنده» کلیپ فقط جایگزین است و حالت عوض نمی‌شود
  if (slot === "idleVideo" && newId && next.style !== "live") next.style = "video";
  if (slot === "main" && !newId) {
    // بدون تصویر اصلی، تصویر دهان‌باز هم بی‌معنی است
    await dropAsset(next.talkingImageId);
    next.talkingImageId = null;
    if (next.style === "image") next.style = "builtin";
  }
  if (slot === "idleVideo" && !newId) {
    // بدون ویدئوی حالت عادی، ویدئوی صحبت هم نمایش داده نمی‌شود
    await dropAsset(next.talkingVideoId);
    next.talkingVideoId = null;
    if (next.style === "video") next.style = next.imageId ? "image" : "builtin";
  }
  await setSetting("avatar", next);
  if (old && old !== newId) await dropAsset(old);
  revalidatePath("/admin/settings");
  return next;
}

/** بارگذاری تصویر یا ویدئوی آواتار (فرم: file و slot=main|talking|idleVideo|talkingVideo) */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const slot = slotOf(form?.get("slot"));
  if (!slot) return Response.json({ error: "نوع فایل نامعتبر است" }, { status: 400 });
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "فایلی انتخاب نشده" }, { status: 400 });
  const video = isVideoSlot(slot);
  if (video && file.size > AVATAR_VIDEO_MAX_BYTES) {
    return Response.json({ error: "حجم ویدئو باید کمتر از ۸ مگابایت باشد" }, { status: 413 });
  }
  if (!video && file.size > AVATAR_MAX_BYTES) {
    return Response.json({ error: "حجم تصویر باید کمتر از ۲ مگابایت باشد" }, { status: 413 });
  }
  if (slot === "talkingVideo" && !(await getAvatar()).idleVideoId) {
    return Response.json({ error: "اول ویدئوی حالت عادی را بارگذاری کنید" }, { status: 400 });
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  const mime = video ? sniffVideo(buf) : sniffImage(buf);
  if (!mime) {
    return Response.json(
      { error: video ? "فقط ویدئوی MP4 (کدک H.264) یا WebM؛ فایل MOV آیفون را اول به MP4 تبدیل کنید" : "فقط تصویر PNG، JPG یا WebP" },
      { status: 400 },
    );
  }
  const row = await q1<{ id: number }>(
    "INSERT INTO assets (kind, mime, data) VALUES ('avatar', $1, $2) RETURNING id",
    [mime, Buffer.from(buf)],
  );
  const avatar = await replaceAsset(slot, row!.id);
  return Response.json({ ok: true, id: row!.id, avatar });
}

/** حذف تصویر یا ویدئو: ‎?slot=main|talking|idleVideo|talkingVideo‎ */
export async function DELETE(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const slot = slotOf(new URL(req.url).searchParams.get("slot"));
  if (!slot) return Response.json({ error: "نوع فایل نامعتبر است" }, { status: 400 });
  const avatar = await replaceAsset(slot, null);
  return Response.json({ ok: true, avatar });
}
