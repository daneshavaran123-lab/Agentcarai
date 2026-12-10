// نگه‌داری صدای مشتری برای بازبینی خطای تشخیص گفتار (فقط وقتی مدیر در پنل روشن کرده باشد)

import { q, q1 } from "./db";
import { getAiSettings } from "./ai-services";

export type IncomingAudio = { data: Buffer; mime: string };

export async function saveCallAudio(callId: string, audio: IncomingAudio | null | undefined): Promise<number | null> {
  if (!audio?.data.length) return null;
  const s = await getAiSettings();
  if (!s.keepAudio) return null;
  const row = await q1<{ id: number }>("INSERT INTO call_audio (call_id, mime, data) VALUES ($1, $2, $3) RETURNING id", [
    callId,
    audio.mime || "audio/wav",
    audio.data,
  ]);
  return row?.id ?? null;
}

let lastPurge = 0;

/** صداهای قدیمی‌تر از مدت تعیین‌شده را پاک می‌کند (حداکثر یک بار در ساعت) */
export async function purgeOldAudio(force = false) {
  if (!force && Date.now() - lastPurge < 3600_000) return;
  lastPurge = Date.now();
  const s = await getAiSettings();
  await q("DELETE FROM call_audio WHERE created_at < now() - make_interval(days => $1)", [s.audioDays]);
}
