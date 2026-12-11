"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, type AvatarState } from "@/components/avatar/avatar";
import type { AvatarView } from "@/lib/avatar";
import { encodeWav16k } from "@/lib/wav";

type Msg = { role: "user" | "assistant" | "note"; text: string };
type Phase = "idle" | "connecting" | "listening" | "recording" | "thinking" | "speaking" | "ended";
type Config = { shopName: string; stt: boolean; tts: boolean; demo: boolean; avatar?: AvatarView; liveIce?: RTCIceServer[] };
type AudioPayload = { mime: string; base64: string } | null;

// تنظیمات تشخیص صدا (VAD)
const MIN_THRESHOLD = 0.012; // حداقل بلندی برای «حرف زدن»
const START_FRAMES = 3; // چند بسته‌ی پشت سر هم تا شروع ضبط
const END_SILENCE_MS = 850; // سکوت لازم برای پایان جمله
const MIN_SPEECH_MS = 350;
const MAX_UTTERANCE_MS = 15000;
const PREROLL_FRAMES = 15;

// وقتی صدای منشی پخش نمی‌شود (بدون متن به گفتار)، حرکت لب برای هر حرف چند میلی‌ثانیه شبیه‌سازی می‌شود
const SIM_MS_PER_CHAR = 55;
const SIM_MAX_MS = 12000;

// آواتار زنده (موتور GPU)
const LIVE_CONNECT_MS = 10000; // بیشتر از این طول بکشد، تماس با آواتار معمولی ادامه می‌یابد
const LIVE_POLL_MS = 400; // پرسیدن «هنوز حرف می‌زند؟»
const LIVE_START_MS = 10000; // اگر تا این مدت شروع به گفتن نکرد، دوباره گوش بده

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function iceGathered(pc: RTCPeerConnection, ms: number): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timer);
      resolve();
    };
    const check = () => pc.iceGatheringState === "complete" && done();
    const timer = setTimeout(done, ms);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

function connected(pc: RTCPeerConnection, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (err?: Error) => {
      pc.removeEventListener("connectionstatechange", check);
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };
    const check = () => {
      if (pc.connectionState === "connected") finish();
      else if (pc.connectionState === "failed" || pc.connectionState === "closed") finish(new Error(pc.connectionState));
    };
    const timer = setTimeout(() => finish(new Error("timeout")), ms);
    pc.addEventListener("connectionstatechange", check);
    check();
  });
}

type LivePrep = { pc: RTCPeerConnection; stream: MediaStream };

async function avatarApi(callId: string, action: string, extra: Record<string, unknown> = {}): Promise<Response> {
  return fetch("/api/call/avatar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callId, action, ...extra }),
    keepalive: action === "drop" || action === "interrupt",
  });
}

const PHASE_TEXT: Record<Phase, string> = {
  idle: "تماس صوتی یا گفت‌وگوی متنی را انتخاب کنید",
  connecting: "در حال اتصال…",
  listening: "بفرمایید، گوش می‌دهم…",
  recording: "در حال شنیدن…",
  thinking: "یک لحظه…",
  speaking: "دستیار در حال صحبت است",
  ended: "تماس تمام شد",
};

// در گفت‌وگوی متنی بعضی وضعیت‌ها متن دیگری دارند
const CHAT_PHASE_TEXT: Partial<Record<Phase, string>> = {
  listening: "پیامتان را بنویسید",
  thinking: "در حال نوشتن پاسخ…",
  ended: "گفت‌وگو تمام شد",
};

type Mode = "voice" | "chat";

type InApp = "instagram" | "social" | "webview" | null;

/**
 * مرورگر داخل برنامه‌ها: اینستاگرام، فیسبوک و تلگرام معمولاً اجازه‌ی میکروفون نمی‌دهند؛
 * WebView اپلیکیشن خود نمایشگاه اگر طبق راهنما ساخته شده باشد، میکروفون را می‌دهد.
 */
function inAppBrowser(): InApp {
  const ua = navigator.userAgent;
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|Telegram/i.test(ua)) return "social";
  if (/; wv\)/.test(ua)) return "webview";
  return null;
}

/** اگر لینک بدون ?source= باز شده، از مرورگر داخل برنامه یا صفحه‌ی قبلی حدس زده می‌شود */
function guessSource(inApp: InApp): string | null {
  if (inApp === "instagram" || /(^|\.)instagram\.com$/.test(referrerHost())) return "instagram";
  if (/Telegram/i.test(navigator.userAgent) || /(^|\.)t\.me$/.test(referrerHost())) return "telegram";
  return null;
}

function referrerHost(): string {
  try {
    return document.referrer ? new URL(document.referrer).hostname : "";
  } catch {
    return "";
  }
}

type Platform = "android" | "ios" | "other";
function platform(): Platform {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return "other";
}

/** نشانی همین صفحه (با محل آمدن مشتری) برای باز کردن در مرورگر اصلی گوشی */
function pageUrl(source: string | null): URL {
  const u = new URL(window.location.href);
  if (source && !u.searchParams.get("source")) u.searchParams.set("source", source);
  return u;
}

/** اندروید: لینکی که صفحه را در کروم باز می‌کند (اگر کروم نبود، همین‌جا باز می‌شود) */
function chromeIntent(u: URL): string {
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u.toString())};end`;
}

/** کپی متن؛ مرورگر داخل برنامه‌ها گاهی clipboard ندارد */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    el.remove();
    return ok;
  }
}

/** آیا این مرورگر می‌تواند میکروفون بگیرد و صدا ضبط کند */
function voiceSupported(): boolean {
  const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
  return Boolean(
    window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === "function" && (w.AudioContext || w.webkitAudioContext),
  );
}

function newAudioContext(): AudioContext {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) throw new Error("این مرورگر پخش صدا را پشتیبانی نمی‌کند");
  return new Ctor();
}

function toAvatarState(phase: Phase, simTalking: boolean): AvatarState {
  if (phase === "speaking" || simTalking) return "speaking";
  if (phase === "thinking" || phase === "connecting") return "thinking";
  if (phase === "listening" || phase === "recording") return "listening";
  return "idle";
}

export function CallClient({
  variant = "page",
  source = null,
  preferChat = false,
}: {
  variant?: "page" | "embed";
  /** محل آمدن مشتری (website / instagram / app / ...) که در پنل نشان داده می‌شود */
  source?: string | null;
  /** گفت‌وگوی متنی گزینه‌ی اصلی باشد (?mode=chat) */
  preferChat?: boolean;
}) {
  const embed = variant === "embed";
  const [config, setConfig] = useState<Config | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  /** سرور در دسترس نیست (مثلاً پایگاه داده وصل نیست): دکمه‌ها خاموش و پیام روشن برای مشتری */
  const [down, setDown] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [level, setLevel] = useState(0);
  const [text, setText] = useState("");
  const [micOk, setMicOk] = useState(true);
  const [bargeIn, setBargeIn] = useState(false);
  const [simTalking, setSimTalking] = useState(false);
  const [mode, setMode] = useState<Mode>("voice");
  const [env, setEnv] = useState<{ inApp: InApp; voice: boolean; platform: Platform; source: string | null }>({
    inApp: null,
    voice: true,
    platform: "other",
    source,
  });
  /** راهنمای میکروفون: داخل برنامه‌ها (باز کردن در مرورگر) یا اجازه‌ی رد‌شده */
  const [micHelp, setMicHelp] = useState<null | "inapp" | "denied">(null);
  const [copied, setCopied] = useState(false);
  /** ویدئو و صدای موتور آواتار زنده (وقتی وصل است) */
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);

  const phaseRef = useRef<Phase>("idle");
  const callIdRef = useRef<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const analyserBuf = useRef<Float32Array<ArrayBuffer> | null>(null);
  const simRef = useRef({ until: 0, timer: 0 as ReturnType<typeof setTimeout> | 0 });
  const bargeRef = useRef(false);
  const vad = useRef({ noise: 0.005, voiced: 0, silenceMs: 0, speechMs: 0, totalMs: 0, chunks: [] as Float32Array[], preroll: [] as Float32Array[], frame: 0 });
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const modeRef = useRef<Mode>("voice");
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const liveRef = useRef(false);
  /** هر گفتن آواتار زنده یک شماره دارد؛ قطع صحبت یا پاسخ تازه، پیگیری قبلی را بی‌اثر می‌کند */
  const liveTalkRef = useRef(0);

  const go = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  useEffect(() => {
    fetch("/api/call/config")
      .then((r) => {
        if (!r.ok) throw new Error(`config ${r.status}`);
        return r.json() as Promise<Config>;
      })
      .then(setConfig)
      .catch(() => {
        setDown(true);
        setConfig({ shopName: "نمایشگاه", stt: false, tts: false, demo: false });
      });
  }, []);

  useEffect(() => {
    bargeRef.current = bargeIn;
  }, [bargeIn]);

  // فقط در مرورگر معلوم می‌شود (بعد از نخستین نمایش)
  useEffect(() => {
    const inApp = inAppBrowser();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnv({ inApp, voice: voiceSupported(), platform: platform(), source: source ?? guessSource(inApp) });
  }, [source]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  // اگر کاربر صفحه را بست، تماس را ببند
  useEffect(() => {
    const onHide = () => {
      if (callIdRef.current && phaseRef.current !== "ended") {
        navigator.sendBeacon("/api/call/end", JSON.stringify({ callId: callIdRef.current }));
      }
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  const add = (m: Msg) => setMessages((prev) => [...prev, m]);

  /** باز بودن دهان آواتار (۰ تا ۱): از صدای در حال پخش، یا شبیه‌سازی‌شده */
  const mouthLevel = useCallback(() => {
    const an = analyserRef.current;
    if (an) {
      if (!analyserBuf.current || analyserBuf.current.length !== an.fftSize) analyserBuf.current = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(analyserBuf.current);
      let sum = 0;
      for (const x of analyserBuf.current) sum += x * x;
      const rms = Math.sqrt(sum / analyserBuf.current.length);
      return Math.min(1, Math.max(0, (rms - 0.012) * 7));
    }
    const now = performance.now();
    if (now < simRef.current.until) {
      // مکث کوتاه بین «کلمه‌ها»
      if (Math.sin(now / 260) > 0.75) return 0;
      return 0.35 + 0.3 * Math.sin(now / 47) + 0.2 * Math.sin(now / 83);
    }
    return 0;
  }, []);

  const simulateTalk = useCallback((text: string) => {
    const ms = Math.min(SIM_MAX_MS, Math.max(900, text.length * SIM_MS_PER_CHAR));
    simRef.current.until = performance.now() + ms;
    if (simRef.current.timer) clearTimeout(simRef.current.timer);
    setSimTalking(true);
    simRef.current.timer = setTimeout(() => setSimTalking(false), ms);
  }, []);

  const stopSimTalk = useCallback(() => {
    simRef.current.until = 0;
    if (simRef.current.timer) clearTimeout(simRef.current.timer);
    setSimTalking(false);
  }, []);

  const resetVad = () => {
    vad.current = { ...vad.current, voiced: 0, silenceMs: 0, speechMs: 0, totalMs: 0, chunks: [], preroll: [] };
  };

  const stopPlayback = useCallback(() => {
    try {
      sourceRef.current?.stop();
    } catch {
      /* قبلاً متوقف شده */
    }
    sourceRef.current = null;
    analyserRef.current = null;
    stopSimTalk();
    // آواتار زنده وسط حرف: موتور هم ساکت شود
    if (liveRef.current && phaseRef.current === "speaking" && callIdRef.current) {
      liveTalkRef.current++;
      void avatarApi(callIdRef.current, "interrupt").catch(() => {});
    }
  }, [stopSimTalk]);

  /** بستن اتصال آواتار زنده؛ report=true یعنی به سرور هم بگو تا بقیه‌ی تماس صدای معمولی بگیرد */
  const dropLive = useCallback((report: boolean) => {
    liveTalkRef.current++;
    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      pc.onconnectionstatechange = null;
      pc.close();
    }
    const wasLive = liveRef.current;
    liveRef.current = false;
    setLiveStream(null);
    if (report && callIdRef.current && (wasLive || pc)) void avatarApi(callIdRef.current, "drop").catch(() => {});
  }, []);

  const releaseAudio = () => {
    stopPlayback();
    dropLive(false);
    nodeRef.current?.disconnect();
    nodeRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
  };

  const finishCallRef = useRef<() => Promise<void>>(async () => {});
  const finishCall = useCallback(async () => {
    if (phaseRef.current === "ended") return;
    go("ended");
    releaseAudio();
    const id = callIdRef.current;
    if (id) await fetch("/api/call/end", { method: "POST", body: JSON.stringify({ callId: id }), keepalive: true }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go]);
  useEffect(() => {
    finishCallRef.current = finishCall;
  }, [finishCall]);

  // ابزارک سایت: وقتی پنجره‌ی ابزارک بسته می‌شود، تماس هم تمام شود
  useEffect(() => {
    if (!embed) return;
    const onMsg = (e: MessageEvent) => {
      if (e.source === window.parent && (e.data as { type?: string } | null)?.type === "carshop:end") void finishCallRef.current();
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [embed]);

  /** پخش پاسخ صوتی؛ بعد از پایان به حالت گوش دادن برمی‌گردد */
  const play = useCallback(
    async (audio: AudioPayload, endAfter: boolean, text = "") => {
      const ctx = ctxRef.current;
      let played = false;
      if (audio && ctx) {
        try {
          const bytes = Uint8Array.from(atob(audio.base64), (c) => c.charCodeAt(0));
          const buf = await ctx.decodeAudioData(bytes.buffer);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          // صدا از تحلیلگر می‌گذرد تا لب آواتار با آن هماهنگ شود
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          src.connect(analyser);
          analyser.connect(ctx.destination);
          sourceRef.current = src;
          analyserRef.current = analyser;
          go("speaking");
          played = true;
          await new Promise<void>((resolve) => {
            src.onended = () => resolve();
            src.start();
          });
          if (sourceRef.current === src) {
            sourceRef.current = null;
            analyserRef.current = null;
          }
        } catch (e) {
          console.error("playback failed", e);
        }
      }
      if (!played && text) simulateTalk(text);
      if (endAfter) {
        await finishCall();
        return;
      }
      // اگر کاربر وسط پخش شروع به حرف زدن نکرده، دوباره گوش بده
      if (phaseRef.current === "speaking" || phaseRef.current === "thinking") {
        resetVad();
        go("listening");
      }
    },
    [finishCall, go, simulateTalk],
  );

  /** آواتار زنده دارد حرف می‌زند: تا موتور بگوید تمام شد، بعد دوباره گوش بده */
  const followLive = useCallback(
    async (text: string, endAfter: boolean) => {
      const callId = callIdRef.current;
      if (!callId) return;
      const token = ++liveTalkRef.current;
      go("speaking");
      const t0 = performance.now();
      const maxMs = Math.min(120_000, 12_000 + text.length * 150);
      let started = false;
      let quiet = 0;
      while (true) {
        await sleep(LIVE_POLL_MS);
        if (liveTalkRef.current !== token || phaseRef.current !== "speaking") return; // قطع شد یا پاسخ تازه آمد
        const speaking = await avatarApi(callId, "status")
          .then((r) => (r.ok ? (r.json() as Promise<{ speaking?: boolean }>) : { speaking: false }))
          .then((d) => Boolean(d.speaking))
          .catch(() => false);
        if (liveTalkRef.current !== token) return;
        if (speaking) {
          started = true;
          quiet = 0;
        } else if (started) {
          if (++quiet >= 2) break;
        } else if (performance.now() - t0 > LIVE_START_MS) break;
        if (performance.now() - t0 > maxMs) break;
      }
      if (endAfter) {
        await finishCall();
        return;
      }
      if (phaseRef.current === "speaking") {
        resetVad();
        go("listening");
      }
    },
    [finishCall, go],
  );

  /**
   * آماده کردن اتصال آواتار زنده (ساخت offer و جمع کردن مسیرهای شبکه)؛ هم‌زمان با شروع تماس اجرا می‌شود
   * تا خوش‌آمد زودتر گفته شود. null = مرورگر WebRTC ندارد یا نشد.
   */
  const prepareLive = useCallback(async (): Promise<LivePrep | null> => {
    if (typeof RTCPeerConnection === "undefined") return null;
    const pc = new RTCPeerConnection({ iceServers: config?.liveIce ?? [] });
    pcRef.current = pc;
    const stream = new MediaStream();
    pc.ontrack = (e) => {
      if (!stream.getTracks().includes(e.track)) stream.addTrack(e.track);
    };
    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });
    try {
      await pc.setLocalDescription(await pc.createOffer());
      // موتور trickle ندارد: همه‌ی candidateها باید در همان SDP باشند
      await iceGathered(pc, 2500);
      if (!pc.localDescription) throw new Error("no local description");
      return { pc, stream };
    } catch (e) {
      console.warn("live avatar unavailable", e);
      if (pcRef.current === pc) dropLive(false);
      return null;
    }
  }, [config?.liveIce, dropLive]);

  /** اتصال به موتور آواتار زنده؛ false = نشد و تماس با آواتار معمولی ادامه می‌یابد */
  const connectLive = useCallback(
    async (callId: string, prep: LivePrep | null): Promise<boolean> => {
      if (!prep || pcRef.current !== prep.pc) return false;
      const { pc, stream } = prep;
      try {
        const local = pc.localDescription;
        if (!local) throw new Error("no local description");
        const res = await avatarApi(callId, "offer", { sdp: local.sdp, type: local.type });
        if (!res.ok) throw new Error(`offer ${res.status}`);
        const answer = (await res.json()) as RTCSessionDescriptionInit;
        if (pcRef.current !== pc) return false;
        await pc.setRemoteDescription(answer);
        await connected(pc, LIVE_CONNECT_MS);
        if (pcRef.current !== pc) return false;
        liveRef.current = true;
        setLiveStream(stream);
        // اگر وسط تماس قطع شد، بقیه‌ی تماس با صدای معمولی
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "failed" || pc.connectionState === "closed") dropLive(true);
        };
        return true;
      } catch (e) {
        console.warn("live avatar unavailable", e);
        if (pcRef.current === pc) dropLive(true);
        return false;
      }
    },
    [dropLive],
  );

  const sendTurn = useCallback(
    async (body: FormData | { text: string }) => {
      const callId = callIdRef.current;
      if (!callId) return;
      go("thinking");
      try {
        let res: Response;
        if (body instanceof FormData) {
          body.set("callId", callId);
          body.set("withAudio", String(Boolean(config?.tts) && modeRef.current === "voice"));
          if (liveRef.current) body.set("live", "true");
          body.set("stream", "true");
          res = await fetch("/api/call/turn", { method: "POST", body });
        } else {
          res = await fetch("/api/call/turn", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ callId, text: body.text, withAudio: Boolean(config?.tts) && modeRef.current === "voice", live: liveRef.current }),
          });
        }
        type TurnData = {
          userText?: string;
          reply?: string;
          endCall?: boolean;
          audio?: AudioPayload;
          live?: boolean;
          error?: string;
        };
        let data: TurnData;
        let ok = res.ok;
        let shownHeard = false;
        let shownReply = false;
        if ((res.headers.get("content-type") ?? "").includes("ndjson") && res.body) {
          // پاسخ مرحله‌ای: متن شنیده‌شده و متن پاسخ زودتر می‌رسند و همان لحظه نشان داده می‌شوند
          data = {};
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (value) buf += dec.decode(value, { stream: true });
            let nl: number;
            while ((nl = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (!line) continue;
              const msg = JSON.parse(line) as TurnData & { type?: string; status?: number };
              if (msg.type === "heard" && msg.userText) {
                add({ role: "user", text: msg.userText });
                shownHeard = true;
              } else if (msg.type === "reply" && msg.reply) {
                // متن پاسخ پیش از آماده شدن صدا نشان داده می‌شود
                add({ role: "assistant", text: msg.reply });
                shownReply = true;
              } else if (msg.type === "done") {
                data = msg;
                ok = (msg.status ?? 200) < 400;
              }
            }
            if (done) break;
          }
        } else {
          data = (await res.json()) as TurnData;
        }
        if (!ok) {
          add({ role: "note", text: data.error ?? "خطا در ارتباط" });
          go("listening");
          return;
        }
        if (body instanceof FormData && data.userText && !shownHeard) add({ role: "user", text: data.userText });
        if (data.reply && !shownReply) add({ role: "assistant", text: data.reply });
        if (data.live) await followLive(data.reply ?? "", Boolean(data.endCall));
        else await play(data.audio ?? null, Boolean(data.endCall), data.reply ?? "");
      } catch {
        add({ role: "note", text: "ارتباط با سرور قطع شد." });
        go("listening");
      }
    },
    [config?.tts, followLive, go, play],
  );

  /** پردازش هر بسته‌ی صدای میکروفون: تشخیص شروع و پایان حرف */
  const onFrame = useCallback(
    (frame: Float32Array) => {
      const ctx = ctxRef.current;
      if (!ctx) return;
      const v = vad.current;
      const frameMs = (frame.length / ctx.sampleRate) * 1000;
      let sum = 0;
      for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
      const rms = Math.sqrt(sum / frame.length);
      if (++v.frame % 3 === 0) setLevel(Math.min(1, rms * 12));
      const threshold = Math.max(MIN_THRESHOLD, v.noise * 3);
      const p = phaseRef.current;

      if (p === "speaking" && bargeRef.current) {
        // قطع صحبت دستیار وقتی کاربر بلند حرف می‌زند
        if (rms > Math.max(0.05, threshold * 4)) v.voiced++;
        else v.voiced = 0;
        if (v.voiced >= 5) {
          stopPlayback();
          v.chunks = [frame];
          v.speechMs = frameMs;
          v.silenceMs = 0;
          v.totalMs = frameMs;
          go("recording");
        }
        return;
      }

      if (p === "listening") {
        if (rms < threshold) v.noise = v.noise * 0.95 + rms * 0.05;
        v.preroll.push(frame);
        if (v.preroll.length > PREROLL_FRAMES) v.preroll.shift();
        if (rms > threshold) v.voiced++;
        else v.voiced = 0;
        if (v.voiced >= START_FRAMES) {
          v.chunks = [...v.preroll];
          v.speechMs = frameMs * START_FRAMES;
          v.silenceMs = 0;
          v.totalMs = 0;
          go("recording");
        }
        return;
      }

      if (p === "recording") {
        v.chunks.push(frame);
        v.totalMs += frameMs;
        if (rms < threshold * 0.8) v.silenceMs += frameMs;
        else {
          v.silenceMs = 0;
          v.speechMs += frameMs;
        }
        if (v.silenceMs >= END_SILENCE_MS || v.totalMs >= MAX_UTTERANCE_MS) {
          const chunks = v.chunks;
          const speechMs = v.speechMs;
          resetVad();
          if (speechMs < MIN_SPEECH_MS) {
            go("listening");
            return;
          }
          const form = new FormData();
          form.append("audio", encodeWav16k(chunks, ctx.sampleRate), "speech.wav");
          void sendTurn(form);
        }
      }
    },
    [go, sendTurn, stopPlayback],
  );

  async function startCall(m: Mode) {
    if (!config) return;
    setMicHelp(null);
    const socialApp = env.inApp === "instagram" || env.inApp === "social";
    // مرورگری که اصلاً میکروفون ندارد (بیشتر داخل برنامه‌ها): راهنما به جای تماس نیمه‌کاره
    if (m === "voice" && config.stt && !env.voice) {
      setMicHelp(socialApp ? "inapp" : "denied");
      return;
    }
    setMessages([]);
    modeRef.current = m;
    setMode(m);
    go("connecting");

    if (m === "voice") {
      try {
        const ctx = newAudioContext();
        ctxRef.current = ctx;
        await ctx.resume();
      } catch (e) {
        console.error(e);
      }
    }

    if (m === "voice" && config.stt && ctxRef.current) {
      const ctx = ctxRef.current;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
        streamRef.current = stream;
        await ctx.audioWorklet.addModule("/audio/recorder-worklet.js");
        const node = new AudioWorkletNode(ctx, "recorder-processor");
        node.port.onmessage = (e) => onFrame(e.data as Float32Array);
        ctx.createMediaStreamSource(stream).connect(node);
        nodeRef.current = node;
        setMicOk(true);
      } catch (e) {
        console.error(e);
        setMicOk(false);
        releaseAudio();
        setMicHelp(socialApp ? "inapp" : "denied");
        go("idle");
        return;
      }
    }

    // آواتار زنده: اتصال هم‌زمان با شروع تماس آماده می‌شود
    const wantLive = m === "voice" && config.avatar?.enabled && config.avatar.style === "live";
    const livePrep = wantLive ? prepareLive() : Promise.resolve(null);
    try {
      const res = await fetch("/api/call/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ withAudio: config.tts && m === "voice", mode: m, source: env.source }),
      });
      const data = (await res.json()) as { callId?: string; greeting?: string; audio?: AudioPayload; error?: string };
      if (!res.ok || !data.callId) throw new Error(data.error ?? "خطا");
      callIdRef.current = data.callId;
      add({ role: "assistant", text: data.greeting ?? "" });
      resetVad();
      go("thinking");
      // آواتار زنده: اول وصل شو، بعد خوش‌آمد را با چهره بگو؛ اگر نشد همان صدای معمولی
      if (wantLive && (await connectLive(data.callId, await livePrep))) {
        const said = await avatarApi(data.callId, "say").then((r) => r.ok).catch(() => false);
        if (said) {
          await followLive(data.greeting ?? "", false);
          return;
        }
        dropLive(true);
      }
      if (phaseRef.current === "ended") return;
      await play(data.audio ?? null, false, data.greeting ?? "");
      if (m === "chat") inputRef.current?.focus();
    } catch (e) {
      add({ role: "note", text: e instanceof Error ? e.message : "شروع تماس ناموفق بود" });
      releaseAudio();
      go("idle");
    }
  }

  function sendText(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || !callIdRef.current || phaseRef.current === "ended") return;
    stopPlayback();
    setText("");
    add({ role: "user", text: t });
    void sendTurn({ text: t });
  }

  const inCall = !["idle", "ended"].includes(phase);
  const chat = mode === "chat";
  const socialApp = env.inApp === "instagram" || env.inApp === "social";
  // داخل اینستاگرام دکمه‌ی تماس صوتی هم دیده می‌شود؛ اگر میکروفون نبود، راهنما نشان داده می‌شود
  const voiceAvailable = Boolean(config?.stt) && (env.voice || socialApp);
  // داخل اینستاگرام و مانند آن، گفت‌وگوی متنی گزینه‌ی اول است چون میکروفون اغلب کار نمی‌کند
  const chatFirst = preferChat || socialApp || !voiceAvailable;
  const phaseText = (chat && CHAT_PHASE_TEXT[phase]) || PHASE_TEXT[phase];
  const avatar = config?.avatar;
  const showAvatar = Boolean(avatar?.enabled);
  const assistantName = avatar?.name || "دستیار هوشمند";
  // آواتار ویدئویی قاب عمودی دارد و بزرگ‌تر نشان داده می‌شود تا چهره دیده شود
  const videoAvatar = avatar?.style === "video" || avatar?.style === "live";
  const avatarSize = chat && inCall ? (videoAvatar ? 112 : 88) : embed ? (videoAvatar ? 128 : 112) : videoAvatar ? 200 : 168;
  const ringColor =
    phase === "recording" ? "bg-red-500" : phase === "speaking" ? "bg-brand-600" : phase === "thinking" ? "bg-amber-500" : inCall ? "bg-emerald-500" : "bg-emerald-600";

  return (
    <main className={`mx-auto flex h-dvh max-w-xl flex-col ${embed ? "p-3" : "p-4"}`}>
      {!embed && (
        <header className="mb-3 text-center">
          <h1 className="text-xl font-bold">{config?.shopName ?? "…"}</h1>
          <p className="text-sm text-gray-500">گفت‌وگو با دستیار هوشمند فروش</p>
        </header>
      )}

      {config?.demo && !inCall && (
        <div className="mb-3 rounded-xl bg-amber-50 p-3 text-xs leading-6 text-amber-800">
          حالت نمایشی فعال است: پاسخ‌ها از یک الگوی ساده می‌آیند، نه هوش مصنوعی واقعی.{!embed && " برای استفاده‌ی واقعی، سرویس مدل زبانی را در تنظیمات سرور وصل کنید."}
        </div>
      )}
      {inCall && (config?.demo || chat || !config?.stt) && (
        <p className="mb-2 text-center text-[11px] text-gray-400">
          {[config?.demo && "حالت نمایشی", chat ? "گفت‌وگوی متنی" : !config?.stt && "فقط متنی"].filter(Boolean).join(" · ")}
        </p>
      )}

      <div className={`card flex shrink-0 flex-col items-center ${embed ? "gap-2 !py-3" : "gap-3 !py-5"}`}>
        {showAvatar && avatar ? (
          <>
            <Avatar
              view={avatar}
              state={toAvatarState(phase, simTalking)}
              getLevel={mouthLevel}
              userLevel={level}
              size={avatarSize}
              liveStream={liveStream}
            />
            <div className="text-center leading-6">
              <div className="font-bold">{assistantName}</div>
              {embed && <div className="text-xs text-gray-500">{config?.shopName}</div>}
            </div>
          </>
        ) : (
          <div className={`relative flex items-center justify-center ${embed ? "h-20 w-20" : "h-28 w-28"}`}>
            <span
              className={`absolute inset-0 rounded-full opacity-30 transition-transform ${ringColor}`}
              style={{ transform: `scale(${1 + (phase === "recording" || phase === "listening" ? level * 0.35 : phase === "speaking" ? 0.15 : 0)})` }}
            />
            <span className={`relative z-10 flex h-3/4 w-3/4 items-center justify-center rounded-full text-3xl text-white shadow-lg ${ringColor}`} aria-hidden>
              📞
            </span>
          </div>
        )}
        <p className="text-sm text-gray-600" aria-live="polite">{down ? "" : config ? phaseText : "…"}</p>
        {down && !inCall && (
          <div role="alert" data-testid="service-down" className="max-w-xs text-center text-sm leading-7 text-amber-800">
            گفت‌وگو همین الان در دسترس نیست. چند دقیقه‌ی دیگر دوباره امتحان کنید.
            <button type="button" className="btn-ghost mt-2 block w-full" onClick={() => window.location.reload()}>
              دوباره امتحان کنید
            </button>
          </div>
        )}
        {inCall ? (
          <button onClick={finishCall} className="btn rounded-full bg-red-600 px-8 py-2.5 text-white hover:bg-red-700">
            {chat ? "پایان گفت‌وگو" : "پایان تماس"}
          </button>
        ) : (
          <div className={`flex flex-wrap items-center justify-center gap-2 ${chatFirst ? "flex-row-reverse" : ""}`}>
            {voiceAvailable && (
              <button
                onClick={() => void startCall("voice")}
                disabled={!config || down}
                className={`btn rounded-full px-6 py-2.5 text-base shadow ${
                  chatFirst ? "bg-white text-emerald-700 ring-1 ring-emerald-600 hover:bg-emerald-50" : "bg-emerald-600 text-white hover:bg-emerald-700"
                }`}
              >
                📞 {phase === "ended" && mode === "voice" ? "تماس دوباره" : "تماس صوتی"}
              </button>
            )}
            <button
              onClick={() => void startCall("chat")}
              disabled={!config || down}
              className={`btn rounded-full px-6 py-2.5 text-base shadow ${
                chatFirst ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-white text-emerald-700 ring-1 ring-emerald-600 hover:bg-emerald-50"
              }`}
            >
              💬 {phase === "ended" && chat ? "گفت‌وگوی دوباره" : voiceAvailable ? "گفت‌وگوی متنی" : "شروع گفت‌وگو"}
            </button>
          </div>
        )}
        {!inCall && voiceAvailable && socialApp && !micHelp && (
          <p className="max-w-xs text-center text-[11px] leading-5 text-gray-500">
            داخل {env.inApp === "instagram" ? "اینستاگرام" : "این برنامه"} ممکن است میکروفون کار نکند؛ گفت‌وگوی متنی همیشه کار می‌کند.
          </p>
        )}
        {!inCall && micHelp && (
          <div role="alert" data-testid="mic-help" className="w-full max-w-sm rounded-2xl bg-amber-50 p-4 text-sm leading-7 text-amber-900 ring-1 ring-amber-200">
            {micHelp === "inapp" ? (
              <>
                <p className="font-bold">برای مکالمه‌ی صوتی، صفحه را در مرورگر گوشی باز کنید</p>
                <p className="text-xs leading-6">
                  {env.inApp === "instagram" ? "مرورگر داخل اینستاگرام" : "مرورگر داخل این برنامه"} اجازه‌ی میکروفون نمی‌دهد.
                </p>
                <ol className="mt-1 list-inside text-xs leading-6 [list-style-type:persian]">
                  {env.platform === "ios" ? (
                    <>
                      <li>بالای صفحه روی <b>⋯</b> بزنید.</li>
                      <li>«باز کردن در مرورگر خارجی» یا <span className="ltr inline-block">Open in external browser</span> را بزنید.</li>
                    </>
                  ) : (
                    <>
                      <li>بالای صفحه روی <b>⋮</b> بزنید.</li>
                      <li>«باز کردن در <span className="ltr inline-block">Chrome</span>» یا <span className="ltr inline-block">Open in browser</span> را بزنید.</li>
                    </>
                  )}
                </ol>
                <div className="mt-3 flex flex-wrap gap-2">
                  {env.platform === "android" && (
                    <a href={chromeIntent(pageUrl(env.source))} className="btn rounded-full bg-emerald-600 px-4 py-2 text-white">
                      باز کردن در کروم
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn rounded-full bg-white px-4 py-2 text-emerald-700 ring-1 ring-emerald-600"
                    onClick={() =>
                      void copyText(pageUrl(env.source).toString()).then((ok) => {
                        setCopied(ok);
                        if (ok) setTimeout(() => setCopied(false), 2500);
                      })
                    }
                  >
                    {copied ? "لینک کپی شد؛ در مرورگر بچسبانید" : "کپی لینک"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="font-bold">میکروفون در دسترس نیست</p>
                <p className="text-xs leading-6">
                  اگر پیام اجازه‌ی میکروفون را رد کردید، از تنظیمات مرورگر (نماد قفل کنار نشانی) اجازه بدهید و دوباره «تماس صوتی» را بزنید.
                </p>
                <button type="button" className="btn mt-2 rounded-full bg-emerald-600 px-4 py-2 text-white" onClick={() => void startCall("voice")}>
                  تلاش دوباره
                </button>
              </>
            )}
            <button type="button" className="btn mt-2 block w-full rounded-full bg-white px-4 py-2 text-emerald-700 ring-1 ring-emerald-600" onClick={() => void startCall("chat")}>
              💬 همین‌جا گفت‌وگوی متنی
            </button>
          </div>
        )}
        {inCall && !chat && micOk && config?.stt && (
          <label className="flex items-center gap-2 text-xs text-gray-500">
            <input type="checkbox" checked={bargeIn} onChange={(e) => setBargeIn(e.target.checked)} />
            قطع صحبت دستیار با صدای شما (با هدفون بهتر کار می‌کند)
          </label>
        )}
      </div>

      <div ref={listRef} className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
        {messages.map((m, i) =>
          m.role === "note" ? (
            <p key={i} className="text-center text-xs text-gray-500">{m.text}</p>
          ) : (
            <div key={i} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm leading-7 whitespace-pre-line ${m.role === "user" ? "bg-white shadow-sm" : "bg-brand-600 text-white"}`}>
                {m.text}
              </div>
            </div>
          ),
        )}
      </div>

      {inCall && (
        <form onSubmit={sendText} className="mt-3 flex shrink-0 gap-2">
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={chat ? "پیامتان را بنویسید…" : "یا اینجا بنویسید…"}
            enterKeyHint="send"
            aria-label="پیام"
            // ۱۶ پیکسل: آیفون موقع نوشتن صفحه را بزرگ نمی‌کند
            className="input !text-base"
          />
          <button className="btn-primary" disabled={!text.trim() || phase === "thinking"}>ارسال</button>
        </form>
      )}
    </main>
  );
}
