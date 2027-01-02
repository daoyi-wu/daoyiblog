import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "fun.wudaoyi.blog",
  appName: "DaoYi Blog",
  webDir: "www",
  // 让网页认出「在 App 里」：UA 追加 DaoYiApp/<版本>，网页据此启用底部 Tab 等 App 专属布局。
  appendUserAgent: "DaoYiApp/1.0.1",
  server: {
    url: "https://wudaoyi.fun",
    cleartext: false,
    androidScheme: "https",
  },
  plugins: {
    SystemBars: {
      // 浅色背景（米白）配深色状态栏图标
      style: "LIGHT",
      // 页面 viewport 已声明 viewport-fit=cover：安全区交给 CSS env(safe-area-inset-*) 处理
      initialViewportFitValueHint: "cover",
    },
  },
};

export default config;
