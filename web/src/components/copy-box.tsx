"use client";

import { useState } from "react";
import { SOURCE } from "@/lib/labels";

/** یک متن (لینک یا کد) با دکمه‌ی کپی */
export function CopyBox({ value, multiline = false, rtl = false }: { value: string; multiline?: boolean; /** متن فارسی (مثلاً پیام آماده) */ rtl?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-2">
      {multiline ? (
        <pre
          dir={rtl ? "rtl" : undefined}
          className={`${rtl ? "font-sans text-sm leading-7 whitespace-pre-wrap" : "ltr overflow-x-auto text-xs leading-5"} block flex-1 rounded-lg bg-white px-3 py-2 ring-1 ring-gray-200`}
        >
          {value}
        </pre>
      ) : (
        <code className="ltr block flex-1 overflow-x-auto rounded-lg bg-white px-3 py-2 text-xs whitespace-nowrap ring-1 ring-gray-200">{value}</code>
      )}
      <button
        type="button"
        className="btn-ghost shrink-0 !py-1 text-xs"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          });
        }}
      >
        {copied ? "کپی شد" : "کپی"}
      </button>
    </div>
  );
}

/** ساخت لینک اختصاصی برای هر محل (بیو، استوری، کد QR، پیامک، بنر و ...) */
export function LinkBuilder({ origin }: { origin: string }) {
  const [source, setSource] = useState("instagram");
  const [custom, setCustom] = useState("");
  const [chat, setChat] = useState(false);
  const [compact, setCompact] = useState(false);
  const raw = (source === "custom" ? custom : source).trim().toLowerCase();
  const valid = /^[a-z0-9_-]{1,24}$/.test(raw);
  const params = new URLSearchParams();
  if (valid) params.set("source", raw);
  if (chat) params.set("mode", "chat");
  const qs = params.toString();
  const url = `${origin}${compact ? "/embed" : "/call"}${qs ? `?${qs}` : ""}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={source} onChange={(e) => setSource(e.target.value)} className="input !w-auto">
          {Object.entries(SOURCE).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
          <option value="custom">نام دلخواه…</option>
        </select>
        {source === "custom" && (
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="مثلاً ig_story یا banner1"
            className="input ltr !w-48"
            aria-label="نام دلخواه مبدأ"
          />
        )}
        <label className="flex items-center gap-1 text-xs text-gray-600">
          <input type="checkbox" checked={chat} onChange={(e) => setChat(e.target.checked)} /> اول گفت‌وگوی متنی
        </label>
        <label className="flex items-center gap-1 text-xs text-gray-600">
          <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} /> نسخه‌ی جمع‌وجور (برای اپلیکیشن)
        </label>
      </div>
      {source === "custom" && custom && !valid && (
        <p className="text-xs text-red-600">فقط حروف کوچک انگلیسی، عدد، - و _ (حداکثر ۲۴ حرف)</p>
      )}
      <CopyBox value={url} />
    </div>
  );
}
