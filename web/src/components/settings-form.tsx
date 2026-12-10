"use client";

import { useActionState } from "react";
import { saveSettings } from "@/app/admin/actions";
import type { AgentSettings, ShopSettings } from "@/lib/settings";

const DAYS: [keyof ShopSettings["hours"], string][] = [
  ["sat", "شنبه"],
  ["sun", "یکشنبه"],
  ["mon", "دوشنبه"],
  ["tue", "سه‌شنبه"],
  ["wed", "چهارشنبه"],
  ["thu", "پنجشنبه"],
  ["fri", "جمعه"],
];

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

export function SettingsForm({ shop, agent }: { shop: ShopSettings; agent: AgentSettings }) {
  const [state, action, pending] = useActionState(saveSettings, { message: "" });
  return (
    <form action={action} className="space-y-6">
      <section className="card space-y-4">
        <h2 className="text-lg font-bold">اطلاعات نمایشگاه</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="نام نمایشگاه"><input name="name" defaultValue={shop.name} className="input" /></Field>
          <Field label="تلفن نمایشگاه"><input name="phone" defaultValue={shop.phone} className="input" /></Field>
          <Field label="آدرس"><input name="address" defaultValue={shop.address} className="input" /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="موبایل فروشنده" hint="برای پیامک مشتری داغ و درخواست تماس">
              <input name="salesPhone" defaultValue={shop.salesPhone} className="input ltr" placeholder="09xxxxxxxxx" />
            </Field>
            <Field label="موبایل مدیر" hint="برای گزارش روزانه">
              <input name="managerPhone" defaultValue={shop.managerPhone} className="input ltr" placeholder="09xxxxxxxxx" />
            </Field>
          </div>
        </div>
        <Field label="شرایط فروش اقساطی" hint="دستیار همین متن را برای مشتری توضیح می‌دهد">
          <textarea name="installmentTerms" defaultValue={shop.installmentTerms} rows={2} className="input" />
        </Field>
        <Field label="شرایط معاوضه">
          <textarea name="tradeIn" defaultValue={shop.tradeIn} rows={2} className="input" />
        </Field>
        <Field label="توضیحات دیگر" hint="مثلاً مدارک لازم برای بازدید، پارکینگ، ضمانت و ...">
          <textarea name="extraInfo" defaultValue={shop.extraInfo} rows={2} className="input" />
        </Field>
      </section>

      <section className="card space-y-4">
        <h2 className="text-lg font-bold">ساعت کاری و وقت بازدید</h2>
        <div className="grid gap-2">
          {DAYS.map(([key, label]) => {
            const [open, close] = (shop.hours[key] || "").split("-");
            return (
              <div key={key} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="w-20">{label}</span>
                <input name={`open_${key}`} defaultValue={open ?? ""} placeholder="09:00" className="input ltr w-24" />
                <span>تا</span>
                <input name={`close_${key}`} defaultValue={close ?? ""} placeholder="20:00" className="input ltr w-24" />
                <label className="flex items-center gap-1 text-gray-600">
                  <input type="checkbox" name={`closed_${key}`} defaultChecked={!shop.hours[key]} /> تعطیل
                </label>
              </div>
            );
          })}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="طول هر نوبت بازدید (دقیقه)">
            <input name="appointmentSlotMinutes" defaultValue={shop.appointmentSlotMinutes} className="input ltr" />
          </Field>
          <Field label="حداکثر بازدید هم‌زمان در هر نوبت">
            <input name="appointmentsPerSlot" defaultValue={shop.appointmentsPerSlot} className="input ltr" />
          </Field>
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="text-lg font-bold">دستیار هوشمند</h2>
        <Field label="جمله‌ی خوش‌آمد" hint="{shop} با نام نمایشگاه جایگزین می‌شود">
          <textarea name="greeting" defaultValue={agent.greeting} rows={2} className="input" />
        </Field>
        <Field label="دستورالعمل‌های اضافه" hint="مثلاً: «اگر مشتری دنبال خودروی خارجی بود، بگو هفته‌ی بعد محموله‌ی جدید می‌رسد.»">
          <textarea name="extraInstructions" defaultValue={agent.extraInstructions} rows={4} className="input" />
        </Field>
      </section>

      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "در حال ذخیره…" : "ذخیره‌ی تنظیمات"}</button>
        {state.message && <span className="text-sm text-emerald-700">{state.message}</span>}
      </div>
    </form>
  );
}
