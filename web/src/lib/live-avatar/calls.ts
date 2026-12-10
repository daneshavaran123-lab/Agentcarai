// پیوند هر تماس با جلسه‌اش در موتور آواتار زنده

import { q, q1 } from "../db";
import { textForSpeech } from "../speech-text";
import { decodeSession, encodeSession, engineConfigured, engineSpeak, type EngineSession } from "./engine";

export async function callAvatar(callId: string): Promise<{ active: boolean; session: EngineSession | null } | null> {
  const row = await q1<{ status: string; avatar_session: string | null }>(
    "SELECT status, avatar_session FROM calls WHERE id = $1",
    [callId],
  );
  if (!row) return null;
  return { active: row.status === "active", session: decodeSession(row.avatar_session) };
}

export async function setCallSession(callId: string, session: EngineSession | null): Promise<void> {
  await q("UPDATE calls SET avatar_session = $2 WHERE id = $1", [callId, session === null ? null : encodeSession(session)]);
}

/**
 * پاسخ دستیار را چهره‌ی زنده بگوید. false = نشد (جلسه نیست، موتور در دسترس نیست):
 * آن‌وقت همان صدای معمولی برای مرورگر فرستاده می‌شود.
 */
export async function sayLive(callId: string, text: string): Promise<boolean> {
  if (!engineConfigured() || !text.trim()) return false;
  const c = await callAvatar(callId);
  if (!c?.active || c.session === null) return false;
  try {
    // عدد، کد مدل و قیمت با حروف، همان‌طور که گفته می‌شود (مثل صدای معمولی)
    await engineSpeak(c.session, textForSpeech(text));
    return true;
  } catch (e) {
    console.error("live avatar speak failed", e);
    // جلسه در موتور تمام شده: پاک شود تا نوبت‌های بعد صدای معمولی بگیرند
    if (e instanceof Error && /not found/i.test(e.message)) await setCallSession(callId, null).catch(() => {});
    return false;
  }
}
