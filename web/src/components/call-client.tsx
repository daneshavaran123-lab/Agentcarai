"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { encodeWav16k } from "@/lib/wav";

type Msg = { role: "user" | "assistant" | "note"; text: string };
type Phase = "idle" | "connecting" | "listening" | "recording" | "thinking" | "speaking" | "ended";
type Config = { shopName: string; stt: boolean; tts: boolean; demo: boolean };
type AudioPayload = { mime: string; base64: string } | null;

// تنظیمات تشخیص صدا (VAD)
const MIN_THRESHOLD = 0.012; // حداقل بلندی برای «حرف زدن»
const START_FRAMES = 3; // چند بسته‌ی پشت سر هم تا شروع ضبط
const END_SILENCE_MS = 850; // سکوت لازم برای پایان جمله
const MIN_SPEECH_MS = 350;
const MAX_UTTERANCE_MS = 15000;
const PREROLL_FRAMES = 15;

const PHASE_TEXT: Record<Phase, string> = {
  idle: "برای شروع تماس دکمه را بزنید",
  connecting: "در حال اتصال…",
  listening: "بفرمایید، گوش می‌دهم…",
  recording: "در حال شنیدن…",
  thinking: "یک لحظه…",
  speaking: "دستیار در حال صحبت است",
  ended: "تماس تمام شد",
};

export function CallClient() {
  const [config, setConfig] = useState<Config | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [level, setLevel] = useState(0);
  const [text, setText] = useState("");
  const [micOk, setMicOk] = useState(true);
  const [bargeIn, setBargeIn] = useState(false);

  const phaseRef = useRef<Phase>("idle");
  const callIdRef = useRef<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bargeRef = useRef(false);
  const vad = useRef({ noise: 0.005, voiced: 0, silenceMs: 0, speechMs: 0, totalMs: 0, chunks: [] as Float32Array[], preroll: [] as Float32Array[], frame: 0 });
  const listRef = useRef<HTMLDivElement>(null);

  const go = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  useEffect(() => {
    fetch("/api/call/config")
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => setConfig({ shopName: "نمایشگاه", stt: false, tts: false, demo: false }));
  }, []);

  useEffect(() => {
    bargeRef.current = bargeIn;
  }, [bargeIn]);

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

  const resetVad = () => {
    vad.current = { ...vad.current, voiced: 0, silenceMs: 0, speechMs: 0, totalMs: 0, chunks: [], preroll: [] };
  };

  const stopPlayback = () => {
    try {
      sourceRef.current?.stop();
    } catch {
      /* قبلاً متوقف شده */
    }
    sourceRef.current = null;
  };

  const releaseAudio = () => {
    stopPlayback();
    nodeRef.current?.disconnect();
    nodeRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
  };

  const finishCall = useCallback(async () => {
    if (phaseRef.current === "ended") return;
    go("ended");
    releaseAudio();
    const id = callIdRef.current;
    if (id) await fetch("/api/call/end", { method: "POST", body: JSON.stringify({ callId: id }) }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go]);

  /** پخش پاسخ صوتی؛ بعد از پایان به حالت گوش دادن برمی‌گردد */
  const play = useCallback(
    async (audio: AudioPayload, endAfter: boolean) => {
      const ctx = ctxRef.current;
      if (audio && ctx) {
        try {
          const bytes = Uint8Array.from(atob(audio.base64), (c) => c.charCodeAt(0));
          const buf = await ctx.decodeAudioData(bytes.buffer);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          sourceRef.current = src;
          go("speaking");
          await new Promise<void>((resolve) => {
            src.onended = () => resolve();
            src.start();
          });
          sourceRef.current = null;
        } catch (e) {
          console.error("playback failed", e);
        }
      }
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
    [finishCall, go],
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
          body.set("withAudio", String(Boolean(config?.tts)));
          res = await fetch("/api/call/turn", { method: "POST", body });
        } else {
          res = await fetch("/api/call/turn", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ callId, text: body.text, withAudio: Boolean(config?.tts) }),
          });
        }
        const data = (await res.json()) as { userText?: string; reply?: string; endCall?: boolean; audio?: AudioPayload; error?: string };
        if (!res.ok) {
          add({ role: "note", text: data.error ?? "خطا در ارتباط" });
          go("listening");
          return;
        }
        if (body instanceof FormData && data.userText) add({ role: "user", text: data.userText });
        if (data.reply) add({ role: "assistant", text: data.reply });
        await play(data.audio ?? null, Boolean(data.endCall));
      } catch {
        add({ role: "note", text: "ارتباط با سرور قطع شد." });
        go("listening");
      }
    },
    [config?.tts, go, play],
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
    [go, sendTurn],
  );

  async function startCall() {
    if (!config) return;
    setMessages([]);
    go("connecting");
    const ctx = new AudioContext();
    ctxRef.current = ctx;
    await ctx.resume();

    if (config.stt) {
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
        add({ role: "note", text: "دسترسی به میکروفون ممکن نشد؛ می‌توانید پیام را تایپ کنید." });
      }
    }

    try {
      const res = await fetch("/api/call/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ withAudio: config.tts }),
      });
      const data = (await res.json()) as { callId?: string; greeting?: string; audio?: AudioPayload; error?: string };
      if (!res.ok || !data.callId) throw new Error(data.error ?? "خطا");
      callIdRef.current = data.callId;
      add({ role: "assistant", text: data.greeting ?? "" });
      resetVad();
      go("thinking");
      await play(data.audio ?? null, false);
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
  const ringColor =
    phase === "recording" ? "bg-red-500" : phase === "speaking" ? "bg-brand-600" : phase === "thinking" ? "bg-amber-500" : inCall ? "bg-emerald-500" : "bg-emerald-600";

  return (
    <main className="mx-auto flex h-dvh max-w-xl flex-col p-4">
      <header className="mb-3 text-center">
        <h1 className="text-xl font-bold">{config?.shopName ?? "…"}</h1>
        <p className="text-sm text-gray-500">تماس با دستیار هوشمند فروش</p>
      </header>

      {config?.demo && !inCall && (
        <div className="mb-3 rounded-xl bg-amber-50 p-3 text-xs leading-6 text-amber-800">
          حالت نمایشی فعال است: پاسخ‌ها از یک الگوی ساده می‌آیند، نه هوش مصنوعی واقعی. برای استفاده‌ی واقعی، سرویس مدل زبانی را در تنظیمات سرور وصل کنید.
        </div>
      )}
      {config && !config.stt && !inCall && (
        <div className="mb-3 rounded-xl bg-gray-100 p-3 text-xs text-gray-600">سرویس گفتار به متن وصل نیست؛ فعلاً فقط با تایپ می‌توانید صحبت کنید.</div>
      )}
      {inCall && (config?.demo || !config?.stt) && (
        <p className="mb-2 text-center text-[11px] text-gray-400">
          {[config?.demo && "حالت نمایشی", !config?.stt && "فقط متنی"].filter(Boolean).join(" · ")}
        </p>
      )}

      <div className="card flex shrink-0 flex-col items-center gap-3 !py-4">
        <div className="relative flex h-28 w-28 items-center justify-center">
          <span
            className={`absolute inset-0 rounded-full opacity-30 transition-transform ${ringColor}`}
            style={{ transform: `scale(${1 + (phase === "recording" || phase === "listening" ? level * 0.35 : phase === "speaking" ? 0.15 : 0)})` }}
          />
          {inCall ? (
            <button onClick={finishCall} className="relative z-10 h-20 w-20 rounded-full bg-red-600 text-white shadow-lg hover:bg-red-700" aria-label="پایان تماس">
              پایان
            </button>
          ) : (
            <button
              onClick={startCall}
              disabled={!config}
              className="relative z-10 h-20 w-20 rounded-full bg-emerald-600 text-white shadow-lg hover:bg-emerald-700 disabled:opacity-50"
              aria-label="شروع تماس"
            >
              {phase === "ended" ? "تماس دوباره" : "تماس"}
            </button>
          )}
        </div>
        <p className="text-sm text-gray-600" aria-live="polite">{PHASE_TEXT[phase]}</p>
        {inCall && micOk && config?.stt && (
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
              <div className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm leading-7 ${m.role === "user" ? "bg-white shadow-sm" : "bg-brand-600 text-white"}`}>
                {m.text}
              </div>
            </div>
          ),
        )}
      </div>

      {inCall && (
        <form onSubmit={sendText} className="mt-3 flex shrink-0 gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="یا اینجا بنویسید…" className="input" />
          <button className="btn-primary" disabled={!text.trim() || phase === "thinking"}>ارسال</button>
        </form>
      )}
    </main>
  );
}
