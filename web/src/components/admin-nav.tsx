"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "داشبورد" },
  { href: "/admin/calls", label: "تماس‌ها" },
  { href: "/admin/pipeline", label: "پیگیری فروش" },
  { href: "/admin/customers", label: "مشتری‌ها" },
  { href: "/admin/appointments", label: "وقت‌های بازدید" },
  { href: "/admin/leads", label: "درخواست‌های خرید" },
  { href: "/admin/sell", label: "فروش و معاوضه" },
  { href: "/admin/callbacks", label: "درخواست تماس" },
  { href: "/admin/inventory", label: "موجودی خودرو" },
  { href: "/admin/specs", label: "مشخصات و مقایسه" },
  { href: "/admin/vocabulary", label: "نام خودروها" },
  { href: "/admin/review", label: "بازبینی گفتار" },
  { href: "/admin/sales-test", label: "آزمون فروش" },
  { href: "/admin/eval", label: "آزمون گفتار" },
  { href: "/admin/ai", label: "سرویس‌های هوش مصنوعی" },
  { href: "/admin/voices", label: "امتحان صدا" },
  { href: "/admin/channels", label: "کانال‌ها (سایت، اینستا، اپ)" },
  { href: "/admin/sms", label: "پیامک‌ها" },
  { href: "/admin/settings", label: "تنظیمات" },
  { href: "/admin/status", label: "وضعیت سرور" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto lg:flex-col">
      {ITEMS.map((it) => {
        const active = it.href === "/admin" ? path === "/admin" : path.startsWith(it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            className={`rounded-xl px-3 py-2 text-sm whitespace-nowrap transition ${
              active ? "bg-brand-600 text-white" : "text-gray-700 hover:bg-gray-100"
            }`}
          >
            {it.label}
          </Link>
        );
      })}
      <a
        href="/call"
        target="_blank"
        className="rounded-xl px-3 py-2 text-sm whitespace-nowrap text-emerald-700 hover:bg-emerald-50"
      >
        📞 تست تماس
      </a>
    </nav>
  );
}
