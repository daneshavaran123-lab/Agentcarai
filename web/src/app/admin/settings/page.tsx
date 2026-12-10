import { PageHeader, Section } from "@/components/ui";
import { SettingsForm } from "@/components/settings-form";
import { requireAdmin } from "@/lib/auth";
import { publicOrigin } from "@/lib/origin";
import { aiStatus } from "@/lib/ai-services";
import { engineConfigured, engineTtsKey } from "@/lib/live-avatar/engine";
import { getAgentSettings, getAvatar, getShop } from "@/lib/settings";

export default async function SettingsPage() {
  await requireAdmin();
  const [shop, agent, avatar, origin, ai] = await Promise.all([getShop(), getAgentSettings(), getAvatar(), publicOrigin(), aiStatus()]);
  const n8n = Boolean(process.env.N8N_WEBHOOK_BASE_URL);
  const ttsKey = engineTtsKey();
  // نشانی صدای فارسی برای تنظیم موتور آواتار زنده (فقط مدیر می‌بیند)
  const liveEngine = { configured: engineConfigured(), ttsUrl: ttsKey ? `${origin}/api/avatar-engine/${ttsKey}` : null };
  return (
    <div className="space-y-6">
      <PageHeader title="تنظیمات" description="اطلاعاتی که دستیار هوشمند به مشتری می‌گوید" />
      <Section title="وضعیت سرویس‌ها">
        <ul className="grid gap-2 text-sm md:grid-cols-2">
          <li>🧠 مدل زبانی: {ai.llm.mock ? <b className="text-amber-700">حالت نمایشی (بدون هوش واقعی)</b> : <b>{ai.llm.model || ai.llm.name}</b>} {!ai.llm.mock && <span className="text-gray-500">— ابزارها: {ai.llm.toolMode}</span>}</li>
          <li>👂 گفتار به متن: {ai.stt ? <b>{ai.stt}</b> : <b className="text-amber-700">غیرفعال (فقط نوشتاری)</b>}{ai.sttSecondary && <span className="text-gray-500"> — بررسی دوباره: {ai.sttSecondary}</span>}</li>
          <li>🗣️ متن به گفتار: {ai.tts ? <b>{ai.tts}</b> : <b className="text-amber-700">غیرفعال (بدون صدا)</b>}</li>
          <li>⚙️ n8n (پیامک و اعلان‌ها): {n8n ? <b>متصل</b> : <b className="text-amber-700">تنظیم نشده</b>}</li>
        </ul>
        <p className="mt-3 text-xs text-gray-500">
          برای تعریف، آزمایش و عوض کردن سرویس‌ها: <a className="text-brand-600" href="/admin/ai">سرویس‌های هوش مصنوعی</a> (یا متغیرهای سرور؛ راهنما در docs/providers.md)
        </p>
      </Section>
      <SettingsForm shop={shop} agent={agent} avatar={avatar} origin={origin} liveEngine={liveEngine} />
    </div>
  );
}
