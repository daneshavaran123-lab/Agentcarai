// Tailwind از راه PostCSS ساخته می‌شود تا اگر سکوی میزبانی (مثل استقرار با Drag & Drop در لیارا)
// next.config را بازنویسی کرد، باز هم ظاهر سایت درست بماند.
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
