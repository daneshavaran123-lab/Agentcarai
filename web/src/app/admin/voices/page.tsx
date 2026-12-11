import { PageHeader } from "@/components/ui";
import { VoiceAudition } from "@/components/voice-audition";
import { lastAiErrors } from "@/lib/ai-errors";
import { getAiSettings } from "@/lib/ai-services";
import { explainVoiceError } from "@/lib/voice-candidates";
import { requireAdmin } from "@/lib/auth";
import { liaraConnection } from "@/lib/providers/http";

export const dynamic = "force-dynamic";

export default async function VoicesPage() {
  await requireAdmin();
  const s = await getAiSettings();
  const chosen = s.tts === "liara" && s.liaraTts ? s.liaraTts : null;
  // خطای صدای تماس‌ها، اگر بعد از آخرین راه‌اندازی سرور پیش آمده باشد
  const last = chosen ? lastAiErrors().tts?.message : undefined;
  const ttsError = last ? explainVoiceError(last) : null;
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="امتحان صدا"
        description="صداهای هوش مصنوعی لیارا را با یک جمله‌ی فارسی بشنوید و صدایی را که بهتر حرف می‌زند برای دستیار انتخاب کنید."
      />
      <VoiceAudition ready={Boolean(liaraConnection())} initial={chosen} lastError={ttsError} />
    </div>
  );
}
