"use client";

import { useCallback, useRef, useState } from "react";
import { encodeWav16k } from "@/lib/wav";

/** ضبط از میکروفون و تحویل فایل WAV مونو ۱۶ کیلوهرتز (برای آزمون سرویس‌ها و جمع‌آوری نمونه) */
export function useWavRecorder() {
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");
  const st = useRef<{ ctx: AudioContext; stream: MediaStream; node: AudioWorkletNode; chunks: Float32Array[]; t0: number } | null>(null);

  const start = useCallback(async () => {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
      });
      const ctx = new AudioContext();
      await ctx.resume();
      await ctx.audioWorklet.addModule("/audio/recorder-worklet.js");
      const node = new AudioWorkletNode(ctx, "recorder-processor");
      const chunks: Float32Array[] = [];
      let n = 0;
      node.port.onmessage = (e) => {
        const f = e.data as Float32Array;
        chunks.push(f);
        if (++n % 3 === 0) {
          let sum = 0;
          for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
          setLevel(Math.min(1, Math.sqrt(sum / f.length) * 12));
        }
      };
      ctx.createMediaStreamSource(stream).connect(node);
      st.current = { ctx, stream, node, chunks, t0: Date.now() };
      setRecording(true);
    } catch (e) {
      setError(e instanceof Error ? `میکروفون در دسترس نیست: ${e.message}` : "میکروفون در دسترس نیست");
    }
  }, []);

  /** پایان ضبط؛ فایل WAV و مدت به میلی‌ثانیه */
  const stop = useCallback(async (): Promise<{ blob: Blob; ms: number } | null> => {
    const s = st.current;
    st.current = null;
    setRecording(false);
    setLevel(0);
    if (!s) return null;
    s.node.disconnect();
    s.stream.getTracks().forEach((t) => t.stop());
    const rate = s.ctx.sampleRate;
    await s.ctx.close().catch(() => {});
    if (!s.chunks.length) return null;
    return { blob: encodeWav16k(s.chunks, rate), ms: Date.now() - s.t0 };
  }, []);

  return { recording, level, error, start, stop };
}
