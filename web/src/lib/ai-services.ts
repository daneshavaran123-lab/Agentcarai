// سرویس‌های هوش مصنوعی قابل تعویض از پنل: چند موتور گفتار به متن (اصلی و بررسی دوباره)، مدل زبانی و متن به گفتار.
// هر سرویس یا از متغیرهای محیطی سرور می‌آید (شناسه‌ی env) یا در پنل تعریف می‌شود.
// کلیدهای API تعریف‌شده در پنل با AES-256-GCM و کلیدی برگرفته از SETTINGS_SECRET (یا SESSION_SECRET) رمز می‌شوند.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { envCfg, env, liaraConnection, type Cfg } from "./providers/http";
import { makeLlm, type LlmProvider } from "./providers/llm";
import { makeStt, type SttProvider } from "./providers/stt";
import { PiperTts, piperInstall } from "./providers/piper";
import { makeTts, type TtsProvider } from "./providers/tts";
import { getSetting, setSetting } from "./settings";

export type ServiceKind = "stt" | "llm" | "tts";

export type EngineRecord = {
  id: string;
  name: string;
  kind: ServiceKind;
  provider: string;
  /** همان نام‌های متغیرهای محیطی بدون پیشوند: URL ، BASE_URL ، MODEL ، ... */
  config: Record<string, string>;
  /** کلید API رمزشده */
  key?: string;
};

export type AiSettings = {
  engines: EngineRecord[];
  /** موتور اصلی گفتار به متن: env ، شناسه‌ی موتور، یا none */
  sttPrimary: string;
  /** موتور دوم برای بررسی دوباره: خالی = ندارد */
  sttSecondary: string;
  /** off = هرگز، uncertain = فقط موارد نامطمئن یا مبهم، always = همیشه هم‌زمان */
  sttRecheck: "off" | "uncertain" | "always";
  /** اگر موتور اصلی اطمینانی کمتر از این داد، موتور دوم هم بررسی کند */
  sttMinConfidence: number;
  llm: string;
  /** env ، none ، liara (صدای انتخاب‌شده در «امتحان صدا»)، piper (صدای روی سرور خودمان) یا شناسه‌ی موتور */
  tts: string;
  /** صدای انتخاب‌شده از هوش مصنوعی لیارا در صفحه‌ی «امتحان صدا» */
  liaraTts?: { model: string; voice: string } | null;
  /** صدای مشتری برای بازبینی خطاها نگه داشته شود؟ (به مشتری در خوشامد اطلاع دهید) */
  keepAudio: boolean;
  /** صدا بعد از چند روز خودکار پاک شود */
  audioDays: number;
};

export const DEFAULT_AI: AiSettings = {
  engines: [],
  sttPrimary: "env",
  sttSecondary: "",
  sttRecheck: "uncertain",
  sttMinConfidence: 0.6,
  llm: "env",
  tts: "env",
  keepAudio: false,
  audioDays: 30,
};

const KEY = "ai_services";

// ---------- رمز کردن کلیدها ----------

function cryptoKey(): Buffer | null {
  const secret = process.env.SETTINGS_SECRET || process.env.SESSION_SECRET;
  return secret ? createHash("sha256").update(`ai-keys|${secret}`).digest() : null;
}

export function canStoreKeys(): boolean {
  return Boolean(cryptoKey());
}

export function encryptSecret(plain: string): string {
  const key = cryptoKey();
  if (!key) throw new Error("برای ذخیره‌ی کلید در پنل، SESSION_SECRET یا SETTINGS_SECRET باید روی سرور تنظیم شده باشد");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64")}`;
}

export function decryptSecret(stored: string | undefined): string {
  if (!stored?.startsWith("v1:")) return "";
  const key = cryptoKey();
  if (!key) return "";
  try {
    const raw = Buffer.from(stored.slice(3), "base64");
    const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    console.error("کلید ذخیره‌شده‌ی یک سرویس باز نشد (SESSION_SECRET عوض شده؟)");
    return "";
  }
}

// ---------- خواندن تنظیمات ----------

const g = globalThis as unknown as { aiSettings?: { at: number; value: AiSettings } };

export async function getAiSettings(): Promise<AiSettings> {
  const hit = g.aiSettings;
  if (hit && Date.now() - hit.at < 10_000) return hit.value;
  const stored = await getSetting<Partial<AiSettings>>(KEY, {}).catch(() => ({}) as Partial<AiSettings>);
  const value = { ...DEFAULT_AI, ...stored, engines: Array.isArray(stored.engines) ? stored.engines : [] };
  g.aiSettings = { at: Date.now(), value };
  return value;
}

export function invalidateAiSettings() {
  g.aiSettings = undefined;
}

function engineCfg(e: EngineRecord): Cfg {
  return (name, fallback = "") => {
    if (name === "API_KEY") return decryptSecret(e.key) || fallback;
    const v = e.config[name];
    return typeof v === "string" && v.trim() ? v.trim() : fallback;
  };
}

/** موتورهایی که از متغیرهای محیطی سرور می‌آیند */
function envStt(): SttProvider | null {
  return makeStt(env("STT_PROVIDER", "none"), "env", "تنظیمات سرور (STT_*)", envCfg("STT_"));
}
function envTts(): TtsProvider | null {
  return makeTts(env("TTS_PROVIDER", "none"), "env", "تنظیمات سرور (TTS_*)", envCfg("TTS_"));
}
function envLlm(): LlmProvider {
  const p = env("LLM_PROVIDER", env("LLM_BASE_URL") ? "openai" : "mock");
  return makeLlm(p, "env", "تنظیمات سرور (LLM_*)", envCfg("LLM_"));
}

function findEngine(s: AiSettings, kind: ServiceKind, id: string) {
  return s.engines.find((e) => e.kind === kind && e.id === id) ?? null;
}

export async function sttById(id: string): Promise<SttProvider | null> {
  if (!id || id === "none") return null;
  if (id === "env") return envStt();
  const e = findEngine(await getAiSettings(), "stt", id);
  return e ? makeStt(e.provider, e.id, e.name, engineCfg(e)) : null;
}

export async function getPrimaryStt(): Promise<SttProvider | null> {
  return sttById((await getAiSettings()).sttPrimary);
}

export async function getSecondaryStt(): Promise<SttProvider | null> {
  const s = await getAiSettings();
  if (s.sttRecheck === "off" || !s.sttSecondary || s.sttSecondary === s.sttPrimary) return null;
  return sttById(s.sttSecondary);
}

/** همه‌ی موتورهای گفتار به متن قابل استفاده (برای آزمون و انتخاب در پنل) */
export async function listSttEngines(): Promise<{ id: string; name: string; provider: string }[]> {
  const out: { id: string; name: string; provider: string }[] = [];
  const e = envStt();
  if (e) out.push({ id: "env", name: e.name, provider: env("STT_PROVIDER") });
  for (const x of (await getAiSettings()).engines) if (x.kind === "stt") out.push({ id: x.id, name: x.name, provider: x.provider });
  return out;
}

export async function getLlm(): Promise<LlmProvider> {
  const s = await getAiSettings();
  const e = s.llm !== "env" ? findEngine(s, "llm", s.llm) : null;
  return e ? makeLlm(e.provider, e.id, e.name, engineCfg(e)) : envLlm();
}

/** موتور صدای لیارا با مدل و صدای داده‌شده؛ نشانی و کلید از LIARA_AI_URL و LIARA_AI_KEY */
export function liaraTts(model: string, voice: string): TtsProvider | null {
  const conn = liaraConnection();
  if (!conn || !model) return null;
  const cfg: Cfg = (name, fallback = "") =>
    ({ BASE_URL: conn.base, API_KEY: conn.key, MODEL: model, VOICE: voice || "-", TIMEOUT_MS: "30000" })[name] ?? fallback;
  return makeTts("openai", "liara", `صدای لیارا (${model}${voice ? ` · ${voice}` : ""})`, cfg);
}

export async function getTts(): Promise<TtsProvider | null> {
  const s = await getAiSettings();
  if (s.tts === "none") return null;
  if (s.tts === "liara") return s.liaraTts ? liaraTts(s.liaraTts.model, s.liaraTts.voice) : null;
  // اگر Piper نصب نباشد، خطایش در «وضعیت سرور» ثبت می‌شود و پاسخ متنی سر جایش می‌ماند
  if (s.tts === "piper") return new PiperTts();
  const e = s.tts !== "env" ? findEngine(s, "tts", s.tts) : null;
  return e ? makeTts(e.provider, e.id, e.name, engineCfg(e)) : envTts();
}

export async function engineById(kind: ServiceKind, id: string): Promise<SttProvider | LlmProvider | TtsProvider | null> {
  if (kind === "stt") return sttById(id);
  const s = await getAiSettings();
  if (id === "env") return kind === "llm" ? envLlm() : envTts();
  if (kind === "tts" && id === "liara") return s.liaraTts ? liaraTts(s.liaraTts.model, s.liaraTts.voice) : null;
  if (kind === "tts" && id === "piper") return new PiperTts();
  const e = findEngine(s, kind, id);
  if (!e) return null;
  return kind === "llm" ? makeLlm(e.provider, e.id, e.name, engineCfg(e)) : makeTts(e.provider, e.id, e.name, engineCfg(e));
}

/** وضعیت برای صفحه‌ی تماس و پنل */
export async function aiStatus() {
  const [stt, stt2, llm, tts, s] = await Promise.all([getPrimaryStt(), getSecondaryStt(), getLlm(), getTts(), getAiSettings()]);
  return {
    stt: stt?.name ?? null,
    sttId: stt?.id ?? null,
    sttSecondary: stt2?.name ?? null,
    sttRecheck: s.sttRecheck,
    llm: { id: llm.id, name: llm.name, model: llm.model, toolMode: llm.toolMode, mock: llm.id === "mock" },
    tts: tts?.name ?? null,
    ttsId: tts?.id ?? null,
  };
}

// ---------- ذخیره از پنل ----------

/** تنظیمات بدون کلیدها (برای فرستادن به مرورگر) */
export type PublicEngine = Omit<EngineRecord, "key"> & { hasKey: boolean };
export type PublicAiSettings = Omit<AiSettings, "engines"> & { engines: PublicEngine[] };

export function toPublic(s: AiSettings): PublicAiSettings {
  return { ...s, engines: s.engines.map(({ key, ...e }) => ({ ...e, hasKey: Boolean(key) })) };
}

const CONFIG_KEYS = new Set([
  "URL", "BASE_URL", "MODEL", "FILE_FIELD", "EXTRA_FIELDS", "RESPONSE_PATH", "CONFIDENCE_PATH", "RESPONSE_FORMAT",
  "PROMPT", "VOCAB_MAX", "AUTH_HEADER", "AUTH_PREFIX", "TIMEOUT_MS", "TOOL_MODE", "TEMPERATURE", "MAX_TOKENS",
  "BODY_TEMPLATE", "RESPONSE_TYPE", "VOICE", "REASONING_EFFORT",
]);
const PROVIDERS: Record<ServiceKind, string[]> = { stt: ["http", "openai", "chat"], llm: ["openai", "mock"], tts: ["http", "openai"] };

/**
 * ذخیره‌ی تنظیمات. keys: کلید تازه‌ی هر موتور (رشته = جایگزین، null = حذف، نبودن = بدون تغییر)
 */
export async function saveAiSettings(input: PublicAiSettings, keys: Record<string, string | null>): Promise<AiSettings> {
  const current = await getAiSettings();
  const seen = new Set<string>();
  const engines: EngineRecord[] = [];
  for (const e of input.engines ?? []) {
    if (!/^[a-z0-9-]{2,32}$/.test(e.id) || e.id === "env" || e.id === "none" || seen.has(e.id)) {
      throw new Error(`شناسه‌ی «${e.id}» نامعتبر یا تکراری است (فقط حروف کوچک انگلیسی، عدد و -)`);
    }
    if (!["stt", "llm", "tts"].includes(e.kind) || !PROVIDERS[e.kind].includes(e.provider)) throw new Error(`نوع سرویس «${e.id}» نامعتبر است`);
    seen.add(e.id);
    const config: Record<string, string> = {};
    for (const [k, v] of Object.entries(e.config ?? {})) {
      if (CONFIG_KEYS.has(k) && typeof v === "string" && v.trim()) config[k] = v.trim().slice(0, 4000);
    }
    if (config.EXTRA_FIELDS) {
      try {
        JSON.parse(config.EXTRA_FIELDS);
      } catch {
        throw new Error(`فیلدهای اضافه‌ی «${e.name}» JSON معتبر نیست`);
      }
    }
    const prev = current.engines.find((x) => x.id === e.id);
    let key = prev?.key;
    if (keys[e.id] === null) key = undefined;
    else if (typeof keys[e.id] === "string" && keys[e.id]!.trim()) key = encryptSecret(keys[e.id]!.trim());
    engines.push({ id: e.id, name: String(e.name || e.id).slice(0, 60), kind: e.kind, provider: e.provider, config, ...(key ? { key } : {}) });
  }
  const ok = (kind: ServiceKind, id: string, extra: string[]) => extra.includes(id) || engines.some((x) => x.kind === kind && x.id === id);
  const next: AiSettings = {
    engines,
    sttPrimary: ok("stt", input.sttPrimary, ["env", "none"]) ? input.sttPrimary : "env",
    sttSecondary: ok("stt", input.sttSecondary, ["", "env"]) ? input.sttSecondary : "",
    sttRecheck: ["off", "uncertain", "always"].includes(input.sttRecheck) ? input.sttRecheck : "uncertain",
    sttMinConfidence: Math.min(1, Math.max(0, Number(input.sttMinConfidence) || 0)),
    llm: ok("llm", input.llm, ["env"]) ? input.llm : "env",
    tts: ok("tts", input.tts, ["env", "none", ...(current.liaraTts ? ["liara"] : []), ...(piperInstall() || current.tts === "piper" ? ["piper"] : [])])
      ? input.tts
      : "env",
    liaraTts: current.liaraTts ?? null,
    keepAudio: input.keepAudio === true,
    audioDays: Math.min(365, Math.max(1, Math.round(Number(input.audioDays) || 30))),
  };
  await setSetting(KEY, next);
  invalidateAiSettings();
  return next;
}

/** صدای لیارا را از صفحه‌ی «امتحان صدا» انتخاب یا صدا را خاموش می‌کند */
export async function setLiaraVoice(choice: { model: string; voice: string } | null): Promise<AiSettings> {
  const current = await getAiSettings();
  const next: AiSettings = choice
    ? { ...current, tts: "liara", liaraTts: choice }
    : { ...current, tts: ["liara", "piper"].includes(current.tts) ? "none" : current.tts };
  await setSetting(KEY, next);
  invalidateAiSettings();
  return next;
}

/** Piper (صدای روی سرور خودمان) را صدای تماس‌ها می‌کند؛ انتخاب قبلی لیارا برای برگشتن نگه داشته می‌شود */
export async function setPiperVoice(): Promise<AiSettings> {
  const current = await getAiSettings();
  const next: AiSettings = { ...current, tts: "piper" };
  await setSetting(KEY, next);
  invalidateAiSettings();
  return next;
}
