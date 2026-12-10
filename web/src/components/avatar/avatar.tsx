"use client";

import { useEffect, useRef, useState } from "react";
import type { AvatarView } from "@/lib/avatar";

/**
 * آواتار دستیار: یک شخصیت متحرک آماده (SVG)، تصویر دلخواه، ویدئوی واقعی
 * (یک کلیپ ساکت و یک کلیپ در حال صحبت که هنگام صدای دستیار جابه‌جا می‌شوند)،
 * یا چهره‌ی زنده از موتور GPU (liveStream: ویدئو و صدای WebRTC با لب هم‌گام).
 *
 * برای جایگزینی با آواتار سه‌بعدی یا هم‌گام‌سازی لب کافی است کامپوننتی با همین ورودی‌ها بسازید:
 *   state     → idle | listening | thinking | speaking
 *   getLevel  → هر فریم صدا زده می‌شود و باز بودن دهان را بین ۰ و ۱ برمی‌گرداند
 *   userLevel → بلندی صدای مشتری (برای نمایش «در حال شنیدن»)
 * راهنما: docs/avatar.md
 */

export type AvatarState = "idle" | "listening" | "thinking" | "speaking";

type Props = {
  view: AvatarView;
  state: AvatarState;
  getLevel?: () => number;
  userLevel?: number;
  size?: number;
  /** جریان موتور آواتار زنده؛ تا وصل نشده null (کلیپ یا تصویر جایش دیده می‌شود) */
  liveStream?: MediaStream | null;
};

const SKIN = "#f3c9a5";
const SKIN_SHADE = "#e3b08c";
const HAIR = "#2f241d";
const LINE = "#374151";

/** رنگ تیره‌تر/روشن‌تر برای سایه‌ی لباس */
function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v + amount * 255)));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

export function Avatar({ view, state, getLevel, userLevel = 0, size = 168, liveStream = null }: Props) {
  const mouthRef = useRef<SVGEllipseElement>(null);
  const smileRef = useRef<SVGPathElement>(null);
  const imgTalkRef = useRef<HTMLImageElement>(null);
  const imgWrapRef = useRef<HTMLDivElement>(null);
  const vidIdleRef = useRef<HTMLVideoElement>(null);
  const vidTalkRef = useRef<HTMLVideoElement>(null);
  const liveRef = useRef<HTMLVideoElement>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const getLevelRef = useRef(getLevel);
  const stateRef = useRef(state);

  useEffect(() => {
    getLevelRef.current = getLevel;
    stateRef.current = state;
  });

  // حرکت لب: هر فریم بدون رندر دوباره‌ی React
  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    let lastVoice = -Infinity;
    let talking = false;
    const tick = () => {
      const speaking = stateRef.current === "speaking";
      const target = speaking ? Math.max(0, Math.min(1, getLevelRef.current?.() ?? 0)) : 0;
      // باز شدن سریع، بسته شدن نرم‌تر
      smooth += (target - smooth) * (target > smooth ? 0.55 : 0.25);
      if (mouthRef.current) mouthRef.current.setAttribute("ry", (smooth * 7).toFixed(2));
      if (smileRef.current) smileRef.current.style.opacity = String(Math.max(0, 1 - smooth * 5));
      if (imgTalkRef.current) imgTalkRef.current.style.opacity = smooth > 0.22 ? "1" : "0";
      if (imgWrapRef.current) imgWrapRef.current.style.transform = `scale(${1 + smooth * 0.035})`;
      if (vidTalkRef.current) {
        // ویدئوی صحبت تا وقتی صدا هست دیده می‌شود و در مکث‌های کوتاه بین کلمه‌ها نمی‌پرد
        const now = performance.now();
        if (speaking && smooth > 0.12) lastVoice = now;
        const on = speaking && now - lastVoice < 450;
        if (on !== talking) {
          talking = on;
          vidTalkRef.current.style.opacity = on ? "1" : "0";
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // در حالت زنده، تا جریان برسد همان کلیپ، تصویر یا شخصیت آماده نشان داده می‌شود
  const shown =
    view.style === "live" ? (liveStream ? "live" : view.idleVideo ? "video" : view.image ? "image" : "builtin") : view.style;
  const useLive = shown === "live";
  const useVideo = shown === "video" && Boolean(view.idleVideo);
  const useImage = shown === "image" && Boolean(view.image);

  // صدای دستیار از همین ویدئو پخش می‌شود؛ اگر مرورگر پخش با صدا را بست، دکمه‌ی «صدا» نشان داده می‌شود
  useEffect(() => {
    const v = liveRef.current;
    if (!v || !liveStream) return;
    v.srcObject = liveStream;
    v.muted = false;
    v.play()
      .then(() => setAudioBlocked(false))
      .catch(() => {
        v.muted = true;
        void v.play().catch(() => {});
        setAudioBlocked(true);
      });
    return () => {
      v.srcObject = null;
    };
  }, [liveStream, useLive]);

  // پخش خودکار بی‌صدا: ویژگی muted در HTML سرور همیشه نوشته نمی‌شود، پس اینجا هم تنظیم می‌شود
  useEffect(() => {
    if (!useVideo) return;
    for (const v of [vidIdleRef.current, vidTalkRef.current]) {
      if (!v) continue;
      v.muted = true;
      v.defaultMuted = true;
      void v.play().catch(() => {
        // حالت کم‌مصرف آیفون پخش خودکار را می‌بندد؛ تصویر ثابت (poster) دیده می‌شود
      });
    }
  }, [useVideo, view.idleVideo, view.talkingVideo]);

  const ringScale = state === "listening" ? 1 + Math.min(1, userLevel) * 0.12 : state === "speaking" ? 1.06 : 1;
  const ringTone =
    state === "listening" ? "bg-emerald-400" : state === "speaking" ? "" : state === "thinking" ? "bg-amber-400" : "bg-gray-300";
  const label = view.name || "دستیار هوشمند";
  // ویدئو قاب عمودی دارد (مثل تماس تصویری)، بقیه گرد
  const portrait = view.style === "live" || useVideo;
  const height = portrait ? Math.round(size * 1.25) : size;
  const round = portrait ? "rounded-[28px]" : "rounded-full";
  const realistic = useLive || useVideo || useImage;

  return (
    <div className="relative" style={{ width: size, height }} role="img" aria-label={`آواتار ${label}`}>
      <span
        className={`absolute inset-0 opacity-30 transition-transform duration-150 ${round} ${ringTone}`}
        style={{ transform: `scale(${ringScale})`, background: state === "speaking" ? view.color : undefined }}
      />
      <div
        className={`absolute inset-[6px] overflow-hidden border-4 border-white shadow-lg ${portrait ? "rounded-[24px]" : "rounded-full"}`}
        style={{ background: `linear-gradient(180deg, ${shade(view.color, 0.55)} 0%, ${shade(view.color, 0.42)} 100%)` }}
      >
        {useLive ? (
          <>
            <video
              ref={liveRef}
              data-testid="live-avatar"
              className="absolute inset-0 h-full w-full object-cover"
              autoPlay
              playsInline
              disablePictureInPicture
              disableRemotePlayback
            />
            {audioBlocked && (
              <button
                type="button"
                className="absolute inset-x-0 top-2 mx-auto w-max rounded-full bg-black/60 px-3 py-1 text-xs text-white"
                onClick={() => {
                  const v = liveRef.current;
                  if (!v) return;
                  v.muted = false;
                  void v.play().then(() => setAudioBlocked(false)).catch(() => {});
                }}
              >
                🔊 روشن کردن صدا
              </button>
            )}
          </>
        ) : useVideo ? (
          <>
            <video
              ref={vidIdleRef}
              src={view.idleVideo!}
              poster={view.image ?? undefined}
              className="absolute inset-0 h-full w-full object-cover"
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              disablePictureInPicture
              disableRemotePlayback
              aria-hidden
            />
            {view.talkingVideo && (
              <video
                ref={vidTalkRef}
                src={view.talkingVideo}
                className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-150"
                autoPlay
                muted
                loop
                playsInline
                preload="auto"
                disablePictureInPicture
                disableRemotePlayback
                aria-hidden
              />
            )}
          </>
        ) : useImage ? (
          <div ref={imgWrapRef} className="relative h-full w-full transition-transform">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={view.image!} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
            {view.talkingImage && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={imgTalkRef}
                src={view.talkingImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-0"
                draggable={false}
              />
            )}
          </div>
        ) : (
          <BuiltinFigure view={view} state={state} mouthRef={mouthRef} smileRef={smileRef} />
        )}
        {realistic && (
          // چهره‌ی واقعی نباید مشتری را به اشتباه بیندازد: همیشه پیداست که دستیار هوشمند است
          <span
            className={`absolute left-1/2 -translate-x-1/2 rounded-full bg-black/55 whitespace-nowrap text-white ${
              size < 120 ? "bottom-1 px-1.5 py-px text-[9px]" : "bottom-2 px-2 py-0.5 text-[10px]"
            }`}
          >
            دستیار هوشمند
          </span>
        )}
      </div>
      {state === "thinking" && (
        <div className="absolute -top-1 left-0 flex gap-1 rounded-full bg-white px-2.5 py-1.5 shadow-md" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="avatar-dot h-1.5 w-1.5 rounded-full bg-gray-500" style={{ animationDelay: `${i * 0.18}s` }} />
          ))}
        </div>
      )}
      {state === "listening" && (
        <span className="absolute right-2 bottom-2 h-4 w-4 rounded-full border-2 border-white bg-emerald-500" aria-hidden />
      )}
    </div>
  );
}

function BuiltinFigure({
  view,
  state,
  mouthRef,
  smileRef,
}: {
  view: AvatarView;
  state: AvatarState;
  mouthRef: React.RefObject<SVGEllipseElement | null>;
  smileRef: React.RefObject<SVGPathElement | null>;
}) {
  const female = view.character === "female";
  const cloth = view.color;
  const clothDark = shade(cloth, -0.12);
  const scarf = shade(cloth, 0.16);
  const scarfEdge = shade(cloth, 0.3);
  // حالت سر و نگاه
  const head =
    state === "listening" ? "rotate(-4 100 130)" : state === "thinking" ? "rotate(3 100 130)" : "rotate(0 100 130)";
  const look = state === "thinking" ? "translate(2 -2)" : "translate(0 0)";
  const brow = state === "thinking" || state === "listening" ? "translate(0 -2)" : "translate(0 0)";

  return (
    <svg viewBox="22 30 156 156" className="avatar-breathe h-full w-full" aria-hidden>
      {/* بدن و لباس */}
      <path d="M22 205 C24 162 56 146 100 146 C144 146 176 162 178 205 Z" fill={cloth} />
      {female ? (
        <path d="M76 150 C84 170 116 170 124 150 L118 146 L82 146 Z" fill={clothDark} />
      ) : (
        <>
          <rect x="89" y="120" width="22" height="30" rx="8" fill={SKIN_SHADE} />
          <path d="M80 147 L100 176 L120 147 L111 143 L100 158 L89 143 Z" fill="#ffffff" />
          <path d="M97 152 L103 152 L106 176 L100 186 L94 176 Z" fill={shade(cloth, -0.3)} />
          <path d="M70 152 L92 200 L100 186 L84 148 Z" fill={clothDark} />
          <path d="M130 152 L108 200 L100 186 L116 148 Z" fill={clothDark} />
        </>
      )}

      <g style={{ transition: "transform 300ms ease" }} transform={head}>
        {female && (
          // روسری
          <path
            d="M100 34 C56 34 46 76 50 104 C53 128 60 146 74 158 C86 166 114 166 126 158 C140 146 147 128 150 104 C154 76 144 34 100 34 Z"
            fill={scarf}
          />
        )}
        {!female && (
          <>
            <ellipse cx="65" cy="96" rx="6" ry="10" fill={SKIN_SHADE} />
            <ellipse cx="135" cy="96" rx="6" ry="10" fill={SKIN_SHADE} />
          </>
        )}
        {/* صورت */}
        <ellipse cx="100" cy="94" rx="33" ry="39" fill={SKIN} />
        {female ? (
          <>
            <path d="M70 80 C74 60 126 60 130 80 C122 70 78 70 70 80 Z" fill={HAIR} />
            <path d="M64 84 C66 48 134 48 136 84 C128 58 72 58 64 84 Z" fill={scarfEdge} />
          </>
        ) : (
          <path d="M66 86 C60 52 80 40 101 40 C124 40 142 54 134 86 C130 68 120 60 100 60 C82 60 70 68 66 86 Z" fill={HAIR} />
        )}

        {/* ابروها */}
        <g style={{ transition: "transform 250ms ease" }} transform={brow}>
          <path d="M78 79 Q86 74 94 78" stroke={HAIR} strokeWidth="2.6" fill="none" strokeLinecap="round" />
          <path d="M106 78 Q114 74 122 79" stroke={HAIR} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        </g>
        {/* چشم‌ها (پلک زدن با CSS) */}
        <g className="avatar-blink">
          <g style={{ transition: "transform 250ms ease" }} transform={look}>
            <ellipse cx="86" cy="91" rx="4.2" ry="5" fill={HAIR} />
            <ellipse cx="114" cy="91" rx="4.2" ry="5" fill={HAIR} />
            <circle cx="87.4" cy="89.3" r="1.3" fill="#fff" />
            <circle cx="115.4" cy="89.3" r="1.3" fill="#fff" />
            {female && (
              <path d="M82.4 88 L79.4 85.6 M117.6 88 L120.6 85.6" stroke={HAIR} strokeWidth="1.6" strokeLinecap="round" />
            )}
          </g>
        </g>
        {/* بینی و گونه */}
        <path d="M100 96 Q96.5 104 101 106" stroke={SKIN_SHADE} strokeWidth="2" fill="none" strokeLinecap="round" />
        <circle cx="79" cy="106" r="5.5" fill="#f19a95" opacity="0.3" />
        <circle cx="121" cy="106" r="5.5" fill="#f19a95" opacity="0.3" />
        {/* دهان: لبخند در سکوت، باز و بسته شدن هنگام صحبت */}
        <path ref={smileRef} d="M91 114 Q100 121 109 114" stroke="#b4574f" strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <ellipse ref={mouthRef} cx="100" cy="117" rx="7" ry="0" fill="#7a2e2e" />

        {/* هدست منشی */}
        <path d="M58 96 C56 42 144 42 142 96" stroke={LINE} strokeWidth="4" fill="none" strokeLinecap="round" />
        <rect x="51" y="86" width="11" height="20" rx="5" fill={LINE} />
        <rect x="138" y="86" width="11" height="20" rx="5" fill={LINE} />
        <path d="M57 104 Q60 124 82 121" stroke={LINE} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <circle cx="84" cy="121" r="3.4" fill={state === "listening" ? "#10b981" : "#111827"} />
      </g>
    </svg>
  );
}
