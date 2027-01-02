import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "fun.wudaoyi.blog",
  appName: "DaoYi Blog",
  webDir: "www",
  server: {
    url: "https://wudaoyi.fun",
    cleartext: false,
    androidScheme: "https",
  },
  plugins: {
    SystemBars: {
      // 浅色背景（米白）配深色状态栏图标
      style: "LIGHT",
    },
  },
};

export default config;
