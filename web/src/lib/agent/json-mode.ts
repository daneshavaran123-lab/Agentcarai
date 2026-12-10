// خواندن خروجی مدل در حالت JSON (ابزارها از طریق متن).
// مدل‌های متن‌باز کوچک (مثل درنا، Qwen یا Gemma) همیشه دقیقاً قالب خواسته‌شده را نمی‌دهند:
// بلوک ```json، متن قبل یا بعد از JSON، چند JSON پشت سر هم، نام‌های دیگر برای کلیدها،
// args به شکل رشته، یا بخش فکر کردن (<think>…</think>). این تابع همه را می‌خواند،
// و اگر خروجی شبیه JSON خراب بود، آن را «نامعتبر» برمی‌گرداند تا به مشتری نشان داده نشود.

export type ModelOutput =
  | { kind: "tool"; name: string; args: Record<string, unknown> }
  | { kind: "reply"; text: string; endCall: boolean }
  | { kind: "text"; text: string }
  | { kind: "invalid" };

const TOOL_TYPES = new Set(["tool", "tool_call", "function", "function_call", "action", "call"]);
const REPLY_TYPES = new Set(["reply", "answer", "message", "response", "text"]);

/** همه‌ی شیءهای JSON سطح بالا در متن، به ترتیب (با رعایت رشته‌ها و نویسه‌های گریز) */
export function jsonObjectsIn(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      if (depth > 0) inStr = true;
    } else if (c === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (c === "}" && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) {
        const v = parseLoose(text.slice(start, i + 1));
        if (v) out.push(v);
        start = -1;
      }
    }
  }
  return out;
}

function parseLoose(s: string): Record<string, unknown> | null {
  for (const attempt of [s, s.replace(/,\s*([}\]])/g, "$1")]) {
    try {
      const v = JSON.parse(attempt);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* ادامه */
    }
  }
  return null;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function argsOf(o: Record<string, unknown>): Record<string, unknown> {
  const fn = o.function && typeof o.function === "object" ? (o.function as Record<string, unknown>) : undefined;
  for (const v of [o.args, o.arguments, o.parameters, o.input, fn?.arguments, fn?.parameters]) {
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    if (typeof v === "string" && v.trim().startsWith("{")) {
      const parsed = parseLoose(v.trim());
      if (parsed) return parsed;
    }
  }
  return {};
}

function asTool(o: Record<string, unknown>): { name: string; args: Record<string, unknown> } | null {
  const type = str(o.type)?.toLowerCase();
  const fn = o.function && typeof o.function === "object" ? (o.function as Record<string, unknown>) : undefined;
  const name = str(o.name) ?? str(o.tool) ?? str(o.tool_name) ?? (typeof o.function === "string" ? str(o.function) : undefined) ?? str(fn?.name);
  if (!name) return null;
  // {"type":"reply","name":...} ابزار نیست؛ بدون type، وجود نام ابزار و نبود متن پاسخ کافی است
  if (type && !TOOL_TYPES.has(type)) return null;
  if (!type && replyTextOf(o) !== undefined && !("args" in o || "arguments" in o || "parameters" in o)) return null;
  return { name, args: argsOf(o) };
}

function replyTextOf(o: Record<string, unknown>): string | undefined {
  for (const v of [o.text, o.reply, o.message, o.content, o.response, o.answer]) {
    if (typeof v === "string") return v;
  }
  return undefined;
}

function asReply(o: Record<string, unknown>): { text: string; endCall: boolean } | null {
  const type = str(o.type)?.toLowerCase();
  if (type && !REPLY_TYPES.has(type)) return null;
  const text = replyTextOf(o);
  if (text === undefined || !text.trim()) return null;
  return { text: text.trim(), endCall: o.end_call === true || o.endCall === true || o.end_call === "true" };
}

export function parseModelOutput(raw: string): ModelOutput {
  const text = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*<\/think>/i, "") // آغاز بخش فکر کردن بریده شده باشد
    .replace(/```(?:json|JSON)?/g, "")
    .trim();
  if (!text) return { kind: "invalid" };
  const objects = jsonObjectsIn(text);
  for (const o of objects) {
    const t = asTool(o);
    if (t) return { kind: "tool", ...t };
    const r = asReply(o);
    if (r) return { kind: "reply", ...r };
  }
  // JSON نداد: اگر متن معمولی است همان را بگو؛ اگر تکه‌ای از JSON یا قالب ابزار در آن است، نشان نده
  if (objects.length || /[{}]|"type"\s*:|"args"\s*:|\btype\s*:\s*"?(tool|reply)/.test(text)) return { kind: "invalid" };
  return { kind: "text", text };
}
