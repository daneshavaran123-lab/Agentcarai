/*
 * ابزارک دستیار هوشمند برای سایت نمایشگاه
 *
 *   <script src="https://<دامنه‌ی برنامه>/widget.js" defer></script>
 *
 * تنظیمات اختیاری روی همین تگ:
 *   data-position="left|right"   محل دکمه (پیش‌فرض: left)
 *   data-label="..."             متن دکمه (پیش‌فرض: «گفت‌وگو با مشاور»)
 *   data-color="#1d4ed8"         رنگ دکمه
 *   data-source="website"        نام این محل در گزارش پنل (مثلاً website یا blog؛ پیش‌فرض: website)
 *   data-mode="chat"             گفت‌وگوی متنی گزینه‌ی اصلی باشد
 * برای دسترسی به میکروفون، سایت شما و برنامه هر دو باید روی HTTPS باشند.
 */
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script || window.__carshopWidget) return;
  window.__carshopWidget = true;

  var base = new URL(script.src, location.href).origin;
  var side = script.getAttribute("data-position") === "right" ? "right" : "left";
  var label = script.getAttribute("data-label") || "گفت‌وگو با مشاور";
  var color = /^#[0-9a-f]{3,8}$/i.test(script.getAttribute("data-color") || "") ? script.getAttribute("data-color") : "#1d4ed8";
  var source = /^[a-z0-9_-]{1,24}$/.test(script.getAttribute("data-source") || "") ? script.getAttribute("data-source") : "website";
  var mode = script.getAttribute("data-mode") === "chat" ? "chat" : "";
  var Z = 2147483000;

  function css(el, styles) {
    for (var k in styles) el.style.setProperty(k, styles[k]);
  }

  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-expanded", "false");
  css(button, {
    position: "fixed", bottom: "20px", "z-index": String(Z), display: "flex", "align-items": "center", gap: "8px",
    padding: "12px 18px", border: "0", "border-radius": "999px", background: color, color: "#fff",
    "font-family": "Vazirmatn, Tahoma, sans-serif", "font-size": "15px", cursor: "pointer", direction: "rtl",
    "box-shadow": "0 8px 24px rgba(0,0,0,.2)",
  });
  button.style.setProperty(side, "20px");
  var icon = document.createElement("span");
  icon.textContent = "🎧";
  icon.setAttribute("aria-hidden", "true");
  var text = document.createElement("span");
  text.textContent = label;
  button.appendChild(icon);
  button.appendChild(text);

  var panel = null;
  var frame = null;

  function isSmall() {
    // screen.width هم بررسی می‌شود چون بعضی سایت‌ها تگ viewport ندارند
    return Math.min(window.innerWidth, (window.screen && window.screen.width) || 9999) <= 480;
  }

  function layout() {
    if (!panel) return;
    if (isSmall()) {
      css(panel, { inset: "0", width: "100vw", height: "100dvh", "border-radius": "0" });
    } else {
      css(panel, { inset: "auto", bottom: "84px", width: "380px", height: "min(620px, calc(100vh - 110px))", "border-radius": "18px" });
      panel.style.setProperty(side, "20px");
    }
  }

  function open() {
    panel = document.createElement("div");
    css(panel, { position: "fixed", "z-index": String(Z), overflow: "hidden", background: "#f6f7fb", "box-shadow": "0 12px 40px rgba(0,0,0,.25)" });
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "بستن");
    css(close, {
      position: "absolute", top: "6px", left: "8px", "z-index": "1", width: "32px", height: "32px", border: "0",
      "border-radius": "999px", background: "rgba(255,255,255,.9)", "font-size": "22px", "line-height": "30px", cursor: "pointer",
    });
    close.addEventListener("click", toggle);
    frame = document.createElement("iframe");
    frame.src = base + "/embed?source=" + encodeURIComponent(source) + (mode ? "&mode=chat" : "");
    frame.title = label;
    frame.allow = "microphone; autoplay";
    css(frame, { width: "100%", height: "100%", border: "0", display: "block" });
    panel.appendChild(close);
    panel.appendChild(frame);
    document.body.appendChild(panel);
    layout();
    button.style.display = isSmall() ? "none" : "flex";
    button.setAttribute("aria-expanded", "true");
  }

  function shut() {
    var p = panel;
    var f = frame;
    panel = null;
    frame = null;
    // اول به صفحه‌ی داخل ابزارک خبر بده تا تماس را ببندد
    try {
      f.contentWindow.postMessage({ type: "carshop:end" }, base);
    } catch {
      // پنجره قبلاً بسته شده
    }
    setTimeout(function () {
      if (p && p.parentNode) p.parentNode.removeChild(p);
    }, 250);
    button.style.display = "flex";
    button.setAttribute("aria-expanded", "false");
  }

  function toggle() {
    if (panel) shut();
    else open();
  }

  button.addEventListener("click", toggle);
  window.addEventListener("resize", layout);
  function mount() {
    document.body.appendChild(button);
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
