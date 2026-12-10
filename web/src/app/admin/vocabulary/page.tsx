import { CarNameTester, CarVocabForm } from "@/components/car-vocab";
import { PageHeader, Section, StatCard } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { getCarVocab, getCarVocabSetting, sttVocabulary } from "@/lib/cars/names";
import { vocabStats } from "@/lib/cars/vocab";
import { toFaDigits } from "@/lib/persian";

export const dynamic = "force-dynamic";

export default async function VocabularyPage() {
  await requireAdmin();
  const [setting, vocab, stt] = await Promise.all([getCarVocabSetting(), getCarVocab(), sttVocabulary()]);
  const stats = vocabStats(vocab);
  const promptMode = process.env.STT_PROMPT || "auto";

  return (
    <div className="space-y-6">
      <PageHeader
        title="نام خودروها"
        description="دستیار نام خودروها را از حرف مشتری می‌فهمد، حتی اگر سرویس تبدیل گفتار به متن آن را به شکل دیگری نوشته باشد («دویست و شیش» = پژو ۲۰۶، «اس فایو» = S5، «طیبا» = تیبا)."
      />

      <Section title="آزمایش">
        <p className="mb-3 text-sm text-gray-600">
          جمله‌ای بنویسید، همان‌طور که سرویس تبدیل گفتار ممکن است بنویسد، و ببینید دستیار چه می‌فهمد.
        </p>
        <CarNameTester />
      </Section>

      <Section title="نام‌ها و تلفظ‌های نمایشگاه">
        <div className="mb-3 space-y-1 text-sm text-gray-600">
          <p>
            اگر دستیار نامی را درست نمی‌فهمد، اینجا بنویسید. هر خط: <b>نام درست = تلفظ یا نوشتار دیگر</b>، جدا با
            ویرگول. این نام‌ها از همه مهم‌ترند و به سرویس تبدیل گفتار هم داده می‌شوند.
          </p>
          <p>
            شکل گفتاری عدد و حرف و نام‌های رایج بازار را لازم نیست بنویسید. برای یک خودروی خاص می‌توانید در اکسل
            موجودی هم ستون «نام‌های دیگر» را پر کنید.
          </p>
        </div>
        <CarVocabForm text={setting.text ?? ""} />
      </Section>

      <Section title="منبع نام‌ها">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="نام‌های نمایشگاه" value={toFaDigits(stats.custom)} />
          <StatCard label="مدل در موجودی" value={toFaDigits(stats.inventory)} href="/admin/inventory" />
          <StatCard label="مدل در فهرست آماده‌ی بازار ایران" value={toFaDigits(stats.catalog)} />
        </div>
        <p className="mt-3 text-xs text-gray-500">
          اولویت با نام‌های نمایشگاه است، بعد موجودی، بعد فهرست آماده. اگر نامی در موجودی و فهرست مشترک باشد (مثل «S5»
          که هم جک دارد هم هایما)، خودروی موجود انتخاب می‌شود و احتمال دیگر به دستیار گفته می‌شود.
        </p>
      </Section>

      <Section title="متن راهنمای سرویس تبدیل گفتار">
        <p className="mb-2 text-sm text-gray-600">
          {promptMode === "off"
            ? "خاموش است (STT_PROMPT=off)."
            : promptMode === "auto"
              ? "این متن همراه هر صدا به سرویس تبدیل گفتار فرستاده می‌شود تا نام‌ها را درست بنویسد (STT_PROMPT=auto). مهم‌ترین نام‌ها آخر می‌آیند."
              : "متن دلخواه از STT_PROMPT استفاده می‌شود؛ متن خودکار زیر فرستاده نمی‌شود."}
        </p>
        <p className="rounded-xl bg-gray-50 p-3 text-sm leading-7" data-testid="stt-prompt">
          {stt.prompt || "—"}
        </p>
        <p className="mt-2 text-xs text-gray-500">
          برای سرویس‌های http که فهرست کلمه‌ی کلیدی می‌گیرند، در STT_EXTRA_FIELDS از {"{{vocab}}"} (جدا با ویرگول)،{" "}
          {"{{vocab_lines}}"} (هر نام یک خط) یا {"{{vocab_json}}"} استفاده کنید. تعداد نام‌ها:{" "}
          {toFaDigits(stt.names.length)}.
        </p>
      </Section>
    </div>
  );
}
