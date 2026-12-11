import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "exceljs", "mpg123-decoder"],
  // رمزگشای MP3 آواتار زنده بیرون از باندل بارگذاری می‌شود؛ فایل‌هایش باید در خروجی standalone باشند
  outputFileTracingIncludes: {
    // Piper و صدای فارسی (scripts/fetch-piper.sh) کنار server.js کپی می‌شوند؛ اگر پوشه نباشد چیزی کپی نمی‌شود
    "/**": ["./piper/**/*"],
    "/api/avatar-engine/**": [
      "./node_modules/mpg123-decoder/**/*",
      "./node_modules/@wasm-audio-decoders/common/**/*",
      "./node_modules/@eshaz/web-worker/**/*",
      "./node_modules/simple-yenc/**/*",
    ],
  },
  poweredByHeader: false,
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ];
    return [
      // همه‌ی صفحه‌ها جز /embed فقط داخل همین دامنه قاب‌پذیرند (جلوگیری از clickjacking پنل مدیریت)
      {
        source: "/:path((?!embed$).*)",
        headers: [...common, { key: "Content-Security-Policy", value: "frame-ancestors 'self'" }],
      },
      { source: "/embed", headers: common },
      // اسکریپت ابزارک را سایت‌های دیگر بارگذاری می‌کنند
      { source: "/widget.js", headers: [{ key: "Cache-Control", value: "public, max-age=3600" }] },
    ];
  },
};

export default nextConfig;
