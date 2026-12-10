import { headers } from "next/headers";
import { PageHeader, Section } from "@/components/ui";
import { SettingsForm } from "@/components/settings-form";
import { requireAdmin } from "@/lib/auth";
import { llmStatus } from "@/lib/providers/llm";
import { getAgentSettings, getAvatar, getShop } from "@/lib/settings";
import { voiceStatus } from "@/lib/voice";

export default async function SettingsPage() {
  await requireAdmin();
  const [shop, agent, avatar, h] = await Promise.all([getShop(), getAgentSettings(), getAvatar(), headers()]);
  // نشانی عمومی برنامه برای کد ابزارک (پشت پراکسی لیارا: x-forwarded-*)
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host") || "localhost:3000";
  const origin = process.env.PUBLIC_APP_URL?.replace(/\/+$/, "") || `${proto}://${host}`;
  const llm = llmStatus();
  const voice = voiceStatus();
  const n8n = Boolean(process.env.N8N_WEBHOOK_BASE_URL);
  return (
    <div className="space-y-6">
      <PageHeader title="تنظیمات" description="اطلاعاتی که دستیار هوشمند به مشتری می‌گوید" />
      <Section title="وضعیت سرویس‌ها">
        <ul className="grid gap-2 text-sm md:grid-cols-2">
          <li>🧠 مدل زبانی: {llm.provider === "mock" ? <b className="text-amber-700">حالت نمایشی (بدون هوش واقعی)</b> : <b>{llm.model || "تنظیم نشده"}</b>} {llm.provider !== "mock" && <span className="text-gray-500">— ابزارها: {llm.toolMode}</span>}</li>
          <li>👂 گفتار به متن: {voice.stt ? <b>{voice.stt}</b> : <b className="text-amber-700">غیرفعال (فقط نوشتاری)</b>}</li>
          <li>🗣️ متن به گفتار: {voice.tts ? <b>{voice.tts}</b> : <b className="text-amber-700">غیرفعال (بدون صدا)</b>}</li>
          <li>⚙️ n8n (پیامک و اعلان‌ها): {n8n ? <b>متصل</b> : <b className="text-amber-700">تنظیم نشده</b>}</li>
        </ul>
        <p className="mt-3 text-xs text-gray-500">این موارد در فایل ‎.env‎ سرور تنظیم می‌شوند (راهنما در docs/providers.md).</p>
      </Section>
      <SettingsForm shop={shop} agent={agent} avatar={avatar} origin={origin} />
    </div>
  );
}
