import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "exceljs", "mpg123-decoder"],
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
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
