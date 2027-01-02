// Android 壳在 WebView UA 里追加 "DaoYiApp/<版本>"，网页据此区分「App 内」与浏览器。
// App 专属布局（底部 Tab、无 logo 顶栏、层级页面）只在这里命中时生效，网页版不受影响。
const APP_UA_TOKEN = "DaoYiApp";

export function isAppMode() {
  return (
    typeof navigator !== "undefined" && navigator.userAgent.includes(APP_UA_TOKEN)
  );
}

export function appVersion() {
  if (typeof navigator === "undefined") return "";
  const match = navigator.userAgent.match(/DaoYiApp\/([\d.]+)/);
  return match ? match[1] : "";
}

export function initAppMode() {
  if (!isAppMode()) return;
  document.documentElement.classList.add("is-app");
}
