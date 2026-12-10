import Link from "next/link";
import { Avatar } from "@/components/avatar/avatar";
import { toAvatarView } from "@/lib/avatar";
import { getAvatar, getShop } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function Home() {
  const shop = await getShop().catch(() => null);
  const avatar = await getAvatar()
    .then(toAvatarView)
    .catch(() => null);
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-6 p-6 text-center">
      {avatar?.enabled && <Avatar view={avatar} state="idle" size={150} />}
      <h1 className="text-2xl font-bold">{shop?.name ?? "نمایشگاه خودرو"}</h1>
      <p className="leading-8 text-gray-600">
        دستیار هوشمند ما شبانه‌روز جواب می‌دهد: موجودی و قیمت خودروها، پیشنهاد متناسب با بودجه، رزرو وقت بازدید و تست‌درایو، و ثبت درخواست فروش یا معاوضه.
      </p>
      <Link href="/call" className="btn-primary px-8 py-3 text-base">
        📞 تماس با دستیار
      </Link>
      {shop?.phone && (
        <p className="text-sm text-gray-500">
          تلفن نمایشگاه: <span className="ltr">{shop.phone}</span>
        </p>
      )}
      <Link href="/admin" className="text-xs text-gray-400 hover:text-gray-600">
        ورود مدیر
      </Link>
    </main>
  );
}
