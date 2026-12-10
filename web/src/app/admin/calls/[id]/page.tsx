import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, PageHeader, Section } from "@/components/ui";
import { SttReview } from "@/components/stt-review";
import type { SttDetail } from "@/lib/stt-hybrid";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import { APPT_KIND, APPT_STATUS, INTEREST, OUTCOME, channelLabel } from "@/lib/labels";
import { formatPhone, formatToman, toFaDigits } from "@/lib/persian";

const TOOL_LABEL: Record<string, string> = {
  search_cars: "جستجوی موجودی",
  suggest_cars: "پیشنهاد خودرو",
  compare_cars: "مقایسه‌ی خودروها",
  get_car_details: "جزئیات خودرو",
  guard: "کنترل دقت پاسخ",
  save_customer_info: "ثبت اطلاعات مشتری",
  book_appointment: "ثبت وقت",
  request_callback: "درخواست تماس فروشنده",
  register_sell_request: "ثبت فروش/معاوضه",
  end_call: "پایان تماس",
};

function toolSummary(name: string | null, result: Record<string, unknown> | null): string {
  const label = TOOL_LABEL[name ?? ""] ?? name ?? "";
  if (result?.status === "needs_confirmation") return `${label} — منتظر تأیید مشتری: «${String(result.ask ?? "")}»`;
  if (result?.confirmed) return `${label} — ${result.ok ? "ثبت شد بعد از تأیید مشتری" : "تأیید شد ولی ثبت نشد"}`;
  if (name === "guard") {
    const issues = (result?.issues as { kind: string; text: string }[] | undefined) ?? [];
    const what = issues.map((i) => (i.kind === "price" ? `قیمت ${i.text}` : `خودروی «${i.text}»`)).join("، ");
    return `⚠️ ${label}: پاسخ اول (${what}) با موجودی نمی‌خواند؛ ${result?.fixed ? "پاسخ اصلاح شد" : "به جایش ارجاع به کارشناس فرستاده شد"}`;
  }
  const res = result as { suggestions?: { title?: string }[]; cars?: { title?: string }[] } | null;
  const titles = (name === "suggest_cars" ? res?.suggestions : name === "compare_cars" ? res?.cars : null)
    ?.map((c) => c.title)
    .filter(Boolean);
  if (titles?.length) return `${label}: ${titles.join("، ")}`;
  return label;
}

export default async function CallDetail({ params }: PageProps<"/admin/calls/[id]">) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const call = await q1<{
    id: string;
    channel: string;
    source: string | null;
    external_user: string | null;
    state: Record<string, unknown> | null;
    caller_number: string | null;
    customer_id: number | null;
    name: string | null;
    phone: string | null;
    status: string;
    started_at: string;
    ended_at: string | null;
    duration_sec: number | null;
    outcome: string | null;
    interest_level: string | null;
    summary: string | null;
  }>(
    `SELECT c.*, cu.name, cu.phone FROM calls c LEFT JOIN customers cu ON cu.id = c.customer_id WHERE c.id = $1`,
    [id],
  );
  if (!call) notFound();

  const [messages, appts, need, sells, callbacks] = await Promise.all([
    q<{
      id: number;
      role: string;
      content: string;
      heard: string | null;
      tool_name: string | null;
      tool_args: Record<string, unknown> | null;
      tool_result: Record<string, unknown> | null;
      stt_ms: number | null;
      llm_ms: number | null;
      tts_ms: number | null;
      stt: SttDetail | null;
      audio_id: number | null;
      corrected_text: string | null;
      corrected_car: string | null;
      reviewed_at: string | null;
      created_at: string;
    }>("SELECT * FROM call_messages WHERE call_id = $1 ORDER BY id", [id]),
    q<{ id: number; kind: string; scheduled_at: string; status: string }>(
      "SELECT id, kind, scheduled_at, status FROM appointments WHERE call_id = $1",
      [id],
    ),
    q1<Record<string, unknown>>("SELECT * FROM car_requests WHERE call_id = $1", [id]),
    q<Record<string, unknown>>("SELECT * FROM sell_requests WHERE call_id = $1", [id]),
    q<{ reason: string; priority: string }>("SELECT reason, priority FROM callback_requests WHERE call_id = $1", [id]),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`تماس ${call.name ?? formatPhone(call.phone ?? call.caller_number)}`}
        description={`${jalaliDateTimeShort(call.started_at)} — ${channelLabel(call.channel, call.source)}`}
        actions={<Link href="/admin/calls" className="btn-ghost">بازگشت</Link>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-1">
          <Section title="اطلاعات تماس">
            <dl className="space-y-2 text-sm">
              <Row k="تماس‌گیرنده">{call.customer_id ? <Link className="text-brand-600" href={`/admin/customers/${call.customer_id}`}>{call.name ?? "بدون نام"}</Link> : "ناشناس"}</Row>
              <Row k="شماره"><span className="ltr">{formatPhone(call.phone ?? call.caller_number)}</span></Row>
              <Row k="کانال">{channelLabel(call.channel, call.source)}</Row>
              {typeof call.state?.profile_name === "string" && <Row k="نام در پروفایل">{call.state.profile_name}</Row>}
              {call.external_user && <Row k="شناسه‌ی کاربر"><span className="ltr break-all">{call.external_user}</span></Row>}
              <Row k="وضعیت">{call.status === "active" ? <Badge value="در حال مکالمه" tone="green" /> : <Badge value={call.outcome} labels={OUTCOME} />}</Row>
              <Row k="سطح علاقه"><Badge value={call.interest_level} labels={INTEREST} /></Row>
              <Row k="مدت">{call.duration_sec != null ? `${toFaDigits(Math.round(call.duration_sec / 6) / 10)} دقیقه` : "—"}</Row>
            </dl>
            {call.summary && <p className="mt-4 rounded-xl bg-gray-50 p-3 text-sm leading-7">{call.summary}</p>}
          </Section>

          {(appts.length > 0 || need || sells.length > 0 || callbacks.length > 0) && (
            <Section title="نتیجه‌ی تماس">
              <ul className="space-y-3 text-sm">
                {appts.map((a) => (
                  <li key={a.id}>📅 {APPT_KIND[a.kind]}: {jalaliDateTimeShort(a.scheduled_at)} <Badge value={a.status} labels={APPT_STATUS} /></li>
                ))}
                {need && (
                  <li>
                    🚗 نیاز: {[need.brand, need.model, need.body_type, need.condition, need.gearbox].filter(Boolean).join("، ") || "—"}
                    {need.budget_max ? ` — بودجه تا ${formatToman(need.budget_max as number)}` : ""}
                    {need.payment_method ? ` — ${need.payment_method}` : ""}
                  </li>
                )}
                {sells.map((s) => (
                  <li key={String(s.id)}>🔁 {s.trade_in ? "معاوضه" : "فروش"}: {String(s.brand ?? "")} {String(s.model ?? "")} {s.year ? toFaDigits(String(s.year)) : ""}</li>
                ))}
                {callbacks.map((c, i) => (
                  <li key={i}>☎️ درخواست تماس: {c.reason} {c.priority === "urgent" && <Badge value="فوری" tone="red" />}</li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <div className="lg:col-span-2">
        <Section title="متن مکالمه">
          <div className="space-y-3">
            {messages.map((m) =>
              m.role === "tool" ? (
                <details key={m.id} className="mx-auto max-w-md rounded-lg bg-gray-50 px-3 py-1 text-xs text-gray-500">
                  <summary className="cursor-pointer">⚙️ {toolSummary(m.tool_name, m.tool_result)}</summary>
                  <pre className="ltr mt-2 overflow-x-auto text-left whitespace-pre-wrap">{JSON.stringify({ args: m.tool_args, result: m.tool_result }, null, 1)}</pre>
                </details>
              ) : (
                <div key={m.id} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm leading-7 ${m.role === "user" ? "bg-gray-100" : "bg-brand-50 text-brand-700"}`}>
                    <div className="mb-1 text-xs opacity-60">{m.role === "user" ? "مشتری" : "دستیار"}</div>
                    {m.content}
                    {m.heard && m.heard !== m.content && (
                      <div className="mt-1 text-xs text-gray-500" title="متنی که سرویس تبدیل گفتار نوشت؛ نام خودرو خودکار اصلاح شد">
                        شنیده‌شده: {m.heard}
                      </div>
                    )}
                    {m.role === "user" && (m.stt || m.audio_id) && <SttReview m={m} />}
                    {(m.stt_ms || m.llm_ms || m.tts_ms) && (
                      <div className="mt-1 text-[10px] opacity-50">
                        {[m.stt_ms && `گفتار ${toFaDigits(m.stt_ms)}ms`, m.llm_ms && `مدل ${toFaDigits(m.llm_ms)}ms`, m.tts_ms && `صدا ${toFaDigits(m.tts_ms)}ms`].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </div>
                </div>
              ),
            )}
          </div>
        </Section>
        </div>
      </div>
    </div>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-gray-500">{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}
