"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, type AvatarState } from "@/components/avatar/avatar";
import type { AvatarView } from "@/lib/avatar";
import type { AvatarSettings } from "@/lib/settings";

const COLORS = ["#1d4ed8", "#0f766e", "#7c3aed", "#be123c", "#b45309", "#334155"];

/** بخش «آواتار دستیار» در فرم تنظیمات؛ فیلدها با همان فرم ذخیره می‌شوند و تصویرها جدا بارگذاری می‌شوند */
export function AvatarSettingsSection({ avatar, origin }: { avatar: AvatarSettings; origin: string }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(avatar.enabled);
  const [style, setStyle] = useState<AvatarSettings["style"]>(avatar.style);
  const [name, setName] = useState(avatar.name);
  const [character, setCharacter] = useState<AvatarSettings["character"]>(avatar.character);
  const [color, setColor] = useState(avatar.color);
  const [preview, setPreview] = useState<AvatarState>("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const image = avatar.imageId ? `/api/avatar/${avatar.imageId}` : null;
  const talkingImage = image && avatar.talkingImageId ? `/api/avatar/${avatar.talkingImageId}` : null;
  const view: AvatarView = {
    enabled,
    style: style === "image" && image ? "image" : "builtin",
    name,
    character,
    color,
    image,
    talkingImage,
  };

  function demo(state: AvatarState) {
    if (timer.current) clearTimeout(timer.current);
    setPreview(state);
    timer.current = setTimeout(() => setPreview("idle"), state === "speaking" ? 4000 : 2500);
  }

  const demoLevel = () => {
    const t = performance.now();
    if (Math.sin(t / 260) > 0.75) return 0;
    return 0.35 + 0.3 * Math.sin(t / 47) + 0.2 * Math.sin(t / 83);
  };

  async function upload(slot: "main" | "talking", file: File | undefined) {
    if (!file) return;
    setError("");
    setBusy(slot);
    try {
      const form = new FormData();
      form.set("slot", slot);
      form.set("file", file);
      const res = await fetch("/api/admin/avatar", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "بارگذاری ناموفق بود");
      if (slot === "main") setStyle("image");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "بارگذاری ناموفق بود");
    } finally {
      setBusy(null);
    }
  }

  async function remove(slot: "main" | "talking") {
    setError("");
    setBusy(slot);
    try {
      const res = await fetch(`/api/admin/avatar?slot=${slot}`, { method: "DELETE" });
      if (!res.ok) throw new Error("حذف ناموفق بود");
      if (slot === "main") setStyle("builtin");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حذف ناموفق بود");
    } finally {
      setBusy(null);
    }
  }

  const snippet = `<script src="${origin}/widget.js" defer></script>`;

  return (
    <section className="card space-y-4">
      <h2 className="text-lg font-bold">آواتار دستیار و ابزارک سایت</h2>
      <div className="grid gap-6 md:grid-cols-[auto_1fr]">
        <div className="flex flex-col items-center gap-3">
          <Avatar view={view} state={preview} getLevel={demoLevel} userLevel={preview === "listening" ? 0.5 : 0} size={150} />
          <div className="font-bold">{name || "دستیار هوشمند"}</div>
          <div className="flex gap-1">
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => demo("speaking")}>صحبت</button>
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => demo("listening")}>گوش دادن</button>
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => demo("thinking")}>فکر کردن</button>
          </div>
        </div>

        <div className="space-y-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="avatarEnabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            نمایش آواتار در صفحه‌ی تماس و ابزارک
          </label>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-gray-700">نام دستیار</span>
              <input name="avatarName" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="مثلاً سارا" className="input" />
              <span className="mt-1 block text-xs text-gray-500">دستیار خودش را با این نام معرفی می‌کند؛ خالی = «دستیار هوشمند»</span>
            </label>
            <div>
              <span className="mb-1 block text-sm font-medium text-gray-700">رنگ</span>
              <div className="flex flex-wrap items-center gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`رنگ ${c}`}
                    onClick={() => setColor(c)}
                    className={`h-8 w-8 rounded-full ring-offset-2 ${color === c ? "ring-2 ring-gray-900" : ""}`}
                    style={{ background: c }}
                  />
                ))}
                <input type="color" name="avatarColor" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-sm">
            <span className="font-medium text-gray-700">ظاهر:</span>
            <label className="flex items-center gap-1">
              <input type="radio" name="avatarStyle" value="builtin" checked={style === "builtin"} onChange={() => setStyle("builtin")} />
              شخصیت متحرک آماده
            </label>
            <label className="flex items-center gap-1">
              <input type="radio" name="avatarStyle" value="image" checked={style === "image"} onChange={() => setStyle("image")} />
              تصویر دلخواه
            </label>
          </div>

          {style === "builtin" ? (
            <div className="flex flex-wrap gap-4 text-sm">
              <span className="font-medium text-gray-700">شخصیت:</span>
              <label className="flex items-center gap-1">
                <input type="radio" name="avatarCharacter" value="female" checked={character === "female"} onChange={() => setCharacter("female")} />
                خانم
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="avatarCharacter" value="male" checked={character === "male"} onChange={() => setCharacter("male")} />
                آقا
              </label>
            </div>
          ) : (
            <>
              <input type="hidden" name="avatarCharacter" value={character} />
              <div className="grid gap-3 md:grid-cols-2">
                <ImageSlot
                  title="تصویر اصلی"
                  hint="مربعی، دست‌کم ۴۰۰×۴۰۰، صورت در وسط"
                  url={image}
                  busy={busy === "main"}
                  onPick={(f) => upload("main", f)}
                  onRemove={() => remove("main")}
                />
                <ImageSlot
                  title="تصویر دهان باز (اختیاری)"
                  hint="همان تصویر با دهان باز؛ برای حرکت لب هنگام صحبت"
                  url={talkingImage}
                  busy={busy === "talking"}
                  disabled={!image}
                  onPick={(f) => upload("talking", f)}
                  onRemove={() => remove("talking")}
                />
              </div>
            </>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <p className="text-xs leading-6 text-gray-500">
            صدای دستیار از سرویس متن به گفتار می‌آید؛ صدایی هم‌خوان با شخصیت انتخاب کنید (TTS_VOICE یا تنظیمات سرویس). برای آواتار سه‌بعدی: docs/avatar.md
          </p>
        </div>
      </div>

      <div className="rounded-xl bg-gray-50 p-4">
        <div className="mb-2 text-sm font-medium">افزودن دستیار به سایت نمایشگاه</div>
        <p className="mb-2 text-xs leading-6 text-gray-500">
          این خط را پیش از <code className="ltr">&lt;/body&gt;</code> در سایت بگذارید؛ یک دکمه‌ی «گفت‌وگو با مشاور» پایین صفحه ظاهر می‌شود. سایت باید HTTPS باشد تا میکروفون کار کند.
        </p>
        <div className="flex gap-2">
          <code className="ltr block flex-1 overflow-x-auto rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-gray-200 whitespace-nowrap">{snippet}</code>
          <button
            type="button"
            className="btn-ghost !py-1 text-xs"
            onClick={() => {
              void navigator.clipboard?.writeText(snippet).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? "کپی شد" : "کپی"}
          </button>
        </div>
        <p className="mt-2 text-xs text-gray-500">
          پیش‌نمایش: <a className="text-brand-600" href="/embed" target="_blank" rel="noreferrer">/embed</a> · تنظیمات اختیاری: <code className="ltr">data-position=&quot;right&quot;</code>، <code className="ltr">data-label</code>، <code className="ltr">data-color</code>
        </p>
        <p className="mt-1 text-xs text-gray-500">
          لینک اینستاگرام، اپلیکیشن و پیام‌رسان‌ها: <a className="text-brand-600" href="/admin/channels">صفحه‌ی کانال‌ها</a>
        </p>
      </div>
    </section>
  );
}

function ImageSlot({
  title,
  hint,
  url,
  busy,
  disabled,
  onPick,
  onRemove,
}: {
  title: string;
  hint: string;
  url: string | null;
  busy: boolean;
  disabled?: boolean;
  onPick: (f: File | undefined) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`flex items-center gap-3 rounded-xl border border-gray-200 p-3 ${disabled ? "opacity-50" : ""}`}>
      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full bg-gray-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt="" className="h-full w-full object-cover" />}
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-medium">{title}</div>
        <div className="text-xs text-gray-500">{hint}</div>
        <div className="mt-2 flex gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              onPick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button type="button" disabled={disabled || busy} className="btn-ghost !px-2 !py-1 text-xs" onClick={() => input.current?.click()}>
            {busy ? "…" : url ? "تعویض" : "انتخاب تصویر"}
          </button>
          {url && (
            <button type="button" disabled={busy} className="text-xs text-red-600" onClick={onRemove}>
              حذف
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
