import Link from "next/link";
import { CopyBox, LinkBuilder } from "@/components/copy-box";
import { Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { channelApiEnabled } from "@/lib/channels";
import { q } from "@/lib/db";
import { CHANNEL, sourceLabel } from "@/lib/labels";
import { publicOrigin } from "@/lib/origin";
import { toFaDigits } from "@/lib/persian";
import { getShop } from "@/lib/settings";

export default async function ChannelsPage() {
  await requireAdmin();
  const origin = await publicOrigin();
  const apiOn = channelApiEnabled();
  const shop = await getShop();
  const dmLink = `${origin}/call?source=ig_dm`;
  const dmText = `سلام، وقتتون بخیر 🌹\nبرای دیدن موجودی و قیمت‌ها، رزرو بازدید یا مشاوره، همین الان با دستیار ${shop.name} گفت‌وگو کنید (متنی یا صوتی، بدون ثبت‌نام):\n${dmLink}`;
  const stats = await q<{ source: string | null; channel: string; n: number; useful: number }>(
    `SELECT source, channel, count(*)::int AS n,
            count(*) FILTER (WHERE outcome IN ('appointment', 'lead', 'sell_request', 'callback'))::int AS useful
       FROM calls WHERE started_at > now() - interval '30 days'
      GROUP BY source, channel ORDER BY n DESC`,
  );

  const widget = `<script src="${origin}/widget.js" defer></script>`;
  const widgetChat = `<script src="${origin}/widget.js" data-mode="chat" data-label="چت با مشاور" defer></script>`;
  const curl = `curl -X POST ${origin}/api/channels/message \\
  -H "Authorization: Bearer $CHANNEL_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"source":"instagram","user":"<شناسه‌ی کاربر>","name":"<نام پروفایل>","text":"سلام، ۲۰۶ دارید؟"}'`;

  return (
    <div className="space-y-6">
      <PageHeader title="کانال‌ها" description="دستیار را روی سایت، اینستاگرام، اپلیکیشن و پیام‌رسان‌ها بگذارید؛ همه‌ی گفت‌وگوها در «تماس‌ها» با نام مبدأ ثبت می‌شوند" />

      <Section title="مشتری‌ها از کجا آمده‌اند (۳۰ روز اخیر)">
        {stats.length === 0 ? (
          <Empty>هنوز گفت‌وگویی ثبت نشده است.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>مبدأ</th>
                  <th>نوع</th>
                  <th>تعداد</th>
                  <th>به وقت یا درخواست رسید</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={`${s.source}-${s.channel}`}>
                    <td>
                      <Link className="text-brand-600" href={`/admin/calls?${new URLSearchParams({ source: s.source ?? "", channel: s.channel })}`}>
                        {sourceLabel(s.source) ?? (s.channel === "phone" ? "خط تلفن" : "لینک مستقیم")}
                      </Link>
                    </td>
                    <td>{CHANNEL[s.channel] ?? s.channel}</td>
                    <td>{toFaDigits(s.n)}</td>
                    <td>{toFaDigits(s.useful)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <Section title="۱. سایت نمایشگاه">
        <p className="mb-3 text-sm leading-7 text-gray-600">
          این خط را پیش از <code className="ltr">&lt;/body&gt;</code> سایت بگذارید؛ دکمه‌ی «گفت‌وگو با مشاور» پایین صفحه ظاهر می‌شود و مشتری می‌تواند تماس صوتی بگیرد یا پیام بنویسد. سایت باید HTTPS باشد.
        </p>
        <CopyBox value={widget} />
        <p className="mt-3 mb-2 text-xs text-gray-500">اگر می‌خواهید گفت‌وگوی متنی گزینه‌ی اول باشد:</p>
        <CopyBox value={widgetChat} />
        <p className="mt-2 text-xs text-gray-500">
          تنظیمات دیگر: <code className="ltr">data-source</code> (نام این سایت در گزارش، پیش‌فرض website)، <code className="ltr">data-position</code>، <code className="ltr">data-color</code> ·
          برای محدود کردن سایت‌های مجاز: متغیر <code className="ltr">EMBED_ALLOWED_ORIGINS</code>
        </p>
      </Section>

      <Section title="۲. اینستاگرام و واتس‌اپ (لینک دستیار)">
        <div className="space-y-3 text-sm leading-7 text-gray-600">
          <p>
            مشتری پیام می‌دهد ← لینک دستیار را برایش می‌فرستید ← بدون ثبت‌نام، متنی یا صوتی با دستیار صحبت می‌کند ← گفت‌وگو و اطلاعاتش در «تماس‌ها» و «مشتری‌ها» با نام مبدأ ثبت می‌شود.
          </p>
          <div>
            <div className="mb-1 text-xs font-medium text-gray-700">پیام آماده برای جواب دایرکت (کپی کنید و بفرستید)</div>
            <CopyBox value={dmText} multiline rtl />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1 text-xs font-medium text-gray-700">دایرکت اینستاگرام</div>
              <CopyBox value={dmLink} />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-gray-700">بیو اینستاگرام</div>
              <CopyBox value={`${origin}/call?source=instagram`} />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-gray-700">استیکر لینک استوری و هایلایت</div>
              <CopyBox value={`${origin}/call?source=ig_story`} />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-gray-700">واتس‌اپ</div>
              <CopyBox value={`${origin}/call?source=whatsapp`} />
            </div>
          </div>
          <p className="text-xs text-gray-500">
            اگر لینکی بدون <code className="ltr">source</code> داخل اینستاگرام باز شود، باز هم «اینستاگرام» ثبت می‌شود. داخل مرورگر اینستاگرام گفت‌وگوی متنی گزینه‌ی اول است؛ اگر میکروفون آنجا کار نکند، برای تماس صوتی راهنمای «باز کردن در مرورگر گوشی» (و در اندروید دکمه‌ی «باز کردن در کروم») نشان داده می‌شود.
          </p>
          <p className="rounded-xl bg-gray-50 p-3 text-xs leading-6 text-gray-600">
            پاسخ خودکار داخل خود دایرکت فعلاً متوقف است؛ لینک بالا را در جواب دایرکت بفرستید.
          </p>
        </div>
      </Section>

      <Section title="۳. اپلیکیشن (اندروید و iOS)">
        <div className="space-y-3 text-sm leading-7 text-gray-600">
          <p>ساده‌ترین راه: این نشانی را در یک صفحه‌ی WebView اپلیکیشن باز کنید (نسخه‌ی جمع‌وجور، بدون سربرگ):</p>
          <CopyBox value={`${origin}/embed?source=app`} />
          <p className="text-xs text-gray-500">
            برای تماس صوتی، اپلیکیشن باید اجازه‌ی میکروفون را به WebView بدهد؛ کد نمونه‌ی اندروید، iOS، فلاتر و React Native در <code className="ltr">docs/channels.md</code> است. بدون آن هم گفت‌وگوی متنی کار می‌کند.
          </p>
          <p className="text-xs text-gray-500">
            اگر صفحه‌ی گفت‌وگوی اختصاصی خودتان را در اپلیکیشن می‌سازید، از <code className="ltr">POST /api/call/start</code> با <code className="ltr">{`{"mode":"chat","source":"app"}`}</code> و سپس <code className="ltr">POST /api/call/turn</code> استفاده کنید (همان APIهای صفحه‌ی تماس، بدون کلید).
          </p>
        </div>
      </Section>

      <Section title="۴. پیام‌رسان‌ها و سرویس‌های دایرکت (API پیام)">
        <div className="space-y-3 text-sm leading-7 text-gray-600">
          <p>
            برای وصل کردن ربات بله یا تلگرام، سرویس پاسخ‌گویی دایرکت، یا n8n: هر پیام مشتری را به این نشانی بفرستید و متن <code className="ltr">reply</code> را برای او پس بفرستید. گفت‌وگوی هر کاربر تا {toFaDigits(30)} دقیقه بی‌پیامی ادامه دارد (CHAT_IDLE_MINUTES). پیام صوتی هم با فیلد <code className="ltr">audio</code> پذیرفته می‌شود.
          </p>
          <p>
            وضعیت:{" "}
            {apiOn ? (
              <b className="text-emerald-700">فعال</b>
            ) : (
              <b className="text-amber-700">غیرفعال؛ متغیر CHANNEL_API_KEY (یک رشته‌ی تصادفی حداقل ۲۰ حرفی) را روی سرور تنظیم کنید</b>
            )}
          </p>
          <CopyBox value={curl} multiline />
          <p className="text-xs text-gray-500">
            کلید را فقط در سرور یا n8n نگه دارید، نه داخل کد اپلیکیشن یا سایت. پاسخ: <code className="ltr">{`{ conversationId, reply, ended, ... }`}</code> — راهنمای کامل در <code className="ltr">docs/channels.md</code>
          </p>
        </div>
      </Section>

      <Section title="لینک‌ساز">
        <p className="mb-3 text-sm text-gray-600">برای هر جا (کد QR روی شیشه‌ی خودرو، پیامک تبلیغاتی، بنر و ...) لینک جدا بسازید تا در گزارش بالا ببینید هر کدام چند مشتری آورده است.</p>
        <LinkBuilder origin={origin} />
      </Section>
    </div>
  );
}
