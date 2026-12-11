import { AiServicesForm } from "@/components/ai-services-form";
import { PageHeader } from "@/components/ui";
import { canStoreKeys, getAiSettings, toPublic } from "@/lib/ai-services";
import { requireAdmin } from "@/lib/auth";
import { env } from "@/lib/providers/http";
import { piperInstall } from "@/lib/providers/piper";

export default async function AiServicesPage() {
  await requireAdmin();
  const settings = toPublic(await getAiSettings());
  const sttP = env("STT_PROVIDER", "none");
  const ttsP = env("TTS_PROVIDER", "none");
  const llmP = env("LLM_PROVIDER", env("LLM_BASE_URL") ? "openai" : "mock");
  const envInfo = {
    stt: sttP === "none" ? null : `${sttP}${env("STT_MODEL") ? ` · ${env("STT_MODEL")}` : ""}`,
    llm: llmP === "mock" ? "حالت نمایشی" : `${env("LLM_MODEL") || llmP}`,
    tts: ttsP === "none" ? null : ttsP,
    piper: Boolean(piperInstall()),
  };
  return (
    <div className="space-y-6">
      <PageHeader
        title="سرویس‌های هوش مصنوعی"
        description="موتورهای گفتار به متن، مدل زبانی و صدا را بدون تغییر کد تعریف، آزمایش و عوض کنید. برای مقایسه‌ی دقیق موتورها با نمونه‌های واقعی: «آزمون گفتار»"
      />
      <AiServicesForm initial={settings} canStoreKeys={canStoreKeys()} envInfo={envInfo} />
    </div>
  );
}
