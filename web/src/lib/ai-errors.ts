// آخرین خطای هر سرویس هوش مصنوعی در همین سرور، برای صفحه‌ی «وضعیت سرور» (بعد از راه‌اندازی دوباره پاک می‌شود)

export type AiErrorKind = "llm" | "stt" | "tts";
type Entry = { at: number; message: string };

const g = globalThis as unknown as { __aiErrors?: Partial<Record<AiErrorKind, Entry>> };

export function noteAiError(kind: AiErrorKind, e: unknown) {
  const message = (e instanceof Error ? e.message : String(e)).slice(0, 400);
  g.__aiErrors = { ...(g.__aiErrors ?? {}), [kind]: { at: Date.now(), message } };
}

/** آخرین خطاها، با چند دقیقه پیش بودنشان */
export function lastAiErrors(): Partial<Record<AiErrorKind, Entry & { minutesAgo: number }>> {
  const now = Date.now();
  return Object.fromEntries(
    Object.entries(g.__aiErrors ?? {}).map(([k, v]) => [k, { ...v, minutesAgo: Math.floor((now - v.at) / 60000) }]),
  );
}
