# DaoYi Blog · Android 壳（Capacitor 9）

把博客移动端封装为可下载安装的 Android APK。壳不打包博客页面，启动后由 WebView 直接打开
`https://wudaoyi.fun`——**以后改博客、发文章、上线新版本都不需要重新打 APK**，只有改 App 名称/图标/签名或 Capacitor 配置时才需要重打。

- 包名：`fun.wudaoyi.blog`
- 当前版本：`1.0.0`（versionCode 1），minSdk 26（Android 8.0+），targetSdk 37
- 应用名：`DaoYi Blog`（显示名在 `android/app/src/main/res/values/strings.xml`）
- 图标/启动图：站点坐着的像素牛头（米白底 `#f5f4ef`）+ 深色启动图

## 目录

```
mobile/
├─ capacitor.config.ts       壳配置：appId / appName / server.url / SystemBars
├─ www/                      占位页（server.url 模式下不展示）
├─ assets/                   图标与启动图源文件（由 scripts/make-assets.mjs 生成）
├─ scripts/
│  ├─ make-assets.mjs        牛头 SVG → 图标/启动图
│  └─ build-release.sh       一键构建发布包
├─ keystore/                 ★ 签名密钥（已 gitignore，勿删、勿外传、务必备份）
├─ release/                  构建产物 DaoYiBlog-<version>.apk（已 gitignore）
└─ android/                  Capacitor 生成的原生工程（Gradle）
```

## 构建环境（本机已装在 D 盘）

| 组件 | 路径 | 说明 |
|---|---|---|
| JDK 21 | `D:\software-data\jdk21\jdk-21` | Gradle 9 / AGP 9 要求 JDK 17+ |
| Android SDK | `D:\softwares\android-sdk` | `platforms;android-37.0`、`build-tools;37.0.0`、`platform-tools` |
| Gradle 9.8.2 | `D:\softwares\gradle\gradle-9.8.2` | 依赖缓存 `GRADLE_USER_HOME=D:\software-data\gradle` |
| Node 24 | `D:\softwares\node24\node-v24.22.3-win-x64` | Capacitor CLI 要求 Node ≥ 24 |

> `android/local.properties` 指向 SDK 路径，已被 gitignore，换机器需重写。

## 构建发布包

```bash
cd E:/CodexProjectData/daoyiblog/mobile
bash scripts/build-release.sh
# 产物：release/DaoYiBlog-1.0.0.apk
```

发新版本时改 `android/app/build.gradle`：`versionCode` 每次 +1，`versionName` 改成新版本号（覆盖升级要求 versionCode 递增）。

## 签名（重要）

- `keystore/daoyiblog-release.jks`，别名 `daoyiblog`，密码在 `android/keystore.properties`（两者都已 gitignore）。
- **这两个文件丢了，已安装的用户就无法覆盖升级**（只能卸载重装）；泄露则别人可冒名发升级包。
- 请把 `keystore/` 与 `android/keystore.properties` 另备一份到安全位置（不要提交 Git、不要放公开网盘）。
- `android/app/build.gradle` 会读取 `android/keystore.properties` 自动签名；文件缺失时出的是未签名包，不能安装。

## 壳的行为

- **站内**（`wudaoyi.fun`）链接留在 App 内；**站外** http(s) 链接自动跳系统浏览器（Capacitor 9 默认，`Bridge.launchIntent`）。
- 返回键：网页可回退时回退，否则退出。
- 状态栏/刘海：`MainActivity` 把状态栏高度作为 WebView 顶部 padding，避免页头被系统栏遮挡；底部安全区沿用页面里的 `env(safe-area-inset-bottom)`。状态栏图标为深色（`SystemBars.style = LIGHT`），状态栏底色 `#F5F4EF`。
- 打开时 WebView 会加载线上页面，需要联网；网页更新后重开 App 即可生效（WebView 自带缓存）。

## 常见改动

- **改应用名**：`android/app/src/main/res/values/strings.xml` 的 `app_name` → 重新构建。
- **改图标/启动图**：替换 `assets/` 下的图片（或改 `scripts/make-assets.mjs` 里的颜色/尺寸）→
  `npx capacitor-assets generate --android` → 重新构建。
- **改加载地址**：`capacitor.config.ts` 的 `server.url` → `npx cap sync android` → 重新构建。
- **加 Capacitor 插件**（如分享、外部链接、状态栏增强）：`npm i @capacitor/xxx` 后 `npx cap sync android`。

## 分发与备案

- 当前定位：**只做官网/私下分发的 APK，不上架应用商店**。用户手机需允许“安装未知来源应用”。
- 应用商店（华为/小米/应用宝等）上架需办理 APP 备案（工信部要求应用商店核验），通常还需软著；不上架则不需要。
- 服务器在中国香港，网站域名不需要 ICP 备案。
