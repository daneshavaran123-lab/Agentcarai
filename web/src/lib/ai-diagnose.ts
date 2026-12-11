// آزمایش اتصال واقعی به سرویس‌های هوش مصنوعی برای صفحه‌ی «وضعیت سرور» (فقط مدیر، فقط با درخواست)

import { getLlm, getPrimaryStt, getTts } from "./ai-services";
import { encodeWav } from "./eval/audio";
import { authHeaders, envCfg, liaraConnection } from "./providers/http";

type Check = { ok: boolean; ms: number; detail: string };

const short = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** نیم ثانیه سکوت به شکل WAV برای آزمایش مسیر صدا */
function silence(): Buffer {
  return encodeWav({ rate: 16000, samples: new Float32Array(8000) });
}

export type Diagnosis = {
  llm: (Check & { name: string; model: string }) | null;
  stt: (Check & { name: string }) | null;
  tts: (Check & { name: string }) | null;
  models: { ok: boolean; detail: string; missing: string[]; sample: string[] } | null;
};

export async function diagnoseAi(): Promise<Diagnosis> {
  const [llm, stt, tts] = await Promise.all([getLlm(), getPrimaryStt(), getTts()]);
  const run = async <T,>(fn: () => Promise<T>) => {
    const t0 = Date.now();
    try {
      const v = await fn();
      return { v, ms: Date.now() - t0, err: null as string | null };
    } catch (e) {
      return { v: null, ms: Date.now() - t0, err: short(e instanceof Error ? e.message : String(e)) };
    }
  };
  const [l, s, t, m] = await Promise.all([
    llm.id === "mock"
      ? null
      : run(() =>
          llm.chat({
            // همان شکل گفت‌وگوی واقعی: اول خوشامد دستیار، بعد پیام مشتری
            messages: [
              { role: "system", content: "Reply with one short Persian sentence." },
              { role: "assistant", content: "سلام، در خدمتم." },
              { role: "user", content: "سلام" },
            ],
            temperature: 0,
          }),
        ),
    stt ? run(() => stt.transcribe(silence(), "audio/wav", "test.wav")) : null,
    tts ? run(() => tts.synthesize("سلام")) : null,
    listLiaraModels(),
  ]);
  const llmModel = llm.model;
  const sttModel = envCfg("STT_")("MODEL");
  return {
    llm: l && {
      name: llm.name,
      model: llmModel,
      ok: !l.err,
      ms: l.ms,
      detail: l.err ?? (l.v?.content.trim() ? `جواب: ${short(l.v.content.trim(), 120)}` : "جواب خالی بود"),
    },
    stt: s && { name: stt!.name, ok: !s.err, ms: s.ms, detail: s.err ?? "صدا رسید و پاسخ آمد (برای سکوت، متن خالی طبیعی است)" },
    tts: t && { name: tts!.name, ok: !t.err, ms: t.ms, detail: t.err ?? `${t.v?.audio.length ?? 0} بایت صدا (${t.v?.mime})` },
    models: m && {
      ...m,
      missing: m.ids ? [...new Set([llmModel, ...(stt?.id === "env" ? [sttModel] : [])])].filter((x) => x && !m.ids!.includes(x)) : [],
      sample: m.ids ? m.ids.filter((x) => /gemini|tts|whisper/i.test(x)).slice(0, 40) : [],
    },
  };
}

/** فهرست مدل‌های سرویس لیارا (‎/models‎)، اگر LIARA_AI_URL و LIARA_AI_KEY گذاشته شده باشند */
async function listLiaraModels(): Promise<{ ok: boolean; detail: string; ids: string[] | null } | null> {
  const conn = liaraConnection();
  if (!conn) return null;
  const cfg = (n: string, f = "") => (n === "API_KEY" ? conn.key : f);
  try {
    const res = await fetch(`${conn.base}/models`, { headers: authHeaders(cfg), signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}: ${short(text, 200)}`, ids: null };
    const data = JSON.parse(text) as { data?: { id?: string }[] } | { id?: string }[];
    const list = Array.isArray(data) ? data : (data.data ?? []);
    const ids = list.map((x) => String(x?.id ?? "")).filter(Boolean);
    return { ok: true, detail: `${ids.length} مدل`, ids };
  } catch (e) {
    return { ok: false, detail: short(e instanceof Error ? e.message : String(e), 200), ids: null };
  }
}

