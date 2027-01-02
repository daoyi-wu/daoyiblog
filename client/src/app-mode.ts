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

// App 内打开外部链接：优先调安卓原生 Intent，交给用户手机默认浏览器；
// 没有原生桥（例如在桌面浏览器里模拟 App UA）时退回新窗口打开。
export function openInDefaultBrowser(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  const native = (
    window as unknown as {
      DaoYiNative?: { openInBrowser?: (target: string) => void };
    }
  ).DaoYiNative;
  if (typeof native?.openInBrowser === "function") {
    native.openInBrowser(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
