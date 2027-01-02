import assert from "node:assert/strict";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "app-download-verify-"));
const port = 4396;
const base = `http://127.0.0.1:${port}`;
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const shotDir = join(root, "artifacts");
const href = "/download/daoyiblog-android.apk";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let server, browser;
const pass = (t) => console.log("PASS " + t);

try {
  await mkdir(shotDir, { recursive: true });
  server = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: root,
    env: { ...process.env, DATA_DIR: folder, PORT: String(port), APP_URL: base },
    stdio: "pipe",
  });
  server.stderr.on("data", (d) => process.stderr.write("[server] " + d));
  for (let n = 0; n < 80; n++) {
    try { const r = await fetch(`${base}/api/home`); if (r.ok) break; } catch {}
    await delay(150);
  }

  browser = await chromium.launch({ headless: true, executablePath: edge });

  // 桌面：页脚入口
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await desktop.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await page.locator(".site-footer").waitFor();
  const footerLink = page.locator(`.site-footer a[href="${href}"]`);
  assert.equal(await footerLink.count(), 1, "页脚应有安卓 App 下载链接");
  assert.match((await footerLink.innerText()).trim(), /安卓 App/);
  assert.equal(await footerLink.getAttribute("download"), "", "下载链接应带 download 属性");
  assert.ok(await footerLink.locator("svg").count() >= 1, "下载链接应有图标");
  pass("桌面页脚安卓 App 下载链接 OK");
  await page.screenshot({ path: join(shotDir, "app-download-footer-desktop.png") });

  // 桌面：联系弹窗入口
  await page.locator(".header-contact > button.button.dark").click();
  await page.locator(".contact-socials").waitFor();
  const dialogLink = page.locator(`.contact-socials a[href="${href}"]`);
  assert.equal(await dialogLink.count(), 1, "联系弹窗应有安卓 App 下载链接");
  assert.match((await dialogLink.innerText()).trim(), /安卓 App/);
  pass("联系弹窗安卓 App 下载链接 OK");
  await page.screenshot({ path: join(shotDir, "app-download-contact-desktop.png") });
  assert.equal(errors.length, 0, "页面无 JS 错误: " + errors.join("; "));
  await desktop.close();

  // 移动端：页脚与弹窗
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const m = await mobile.newPage();
  await m.goto(base);
  await m.locator(".site-footer").waitFor();
  const mFooter = m.locator(`.site-footer a[href="${href}"]`);
  assert.equal(await mFooter.count(), 1, "移动端页脚应有下载链接");
  const box = await mFooter.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390, "移动端页脚下载链接不应溢出屏幕");
  assert.ok(await mFooter.isVisible(), "移动端页脚下载链接应可见");
  pass("移动端页脚下载链接 OK");
  await m.screenshot({ path: join(shotDir, "app-download-footer-mobile.png"), fullPage: true });

  await m.locator(".header-contact > button.button.dark").click();
  await m.locator(".contact-socials").waitFor();
  const mDialog = m.locator(`.contact-socials a[href="${href}"]`);
  assert.equal(await mDialog.count(), 1, "移动端联系弹窗应有下载链接");
  assert.ok(await mDialog.isVisible(), "移动端联系弹窗下载链接应可见");
  pass("移动端联系弹窗下载链接 OK");
  await m.screenshot({ path: join(shotDir, "app-download-contact-mobile.png") });
  await mobile.close();

  console.log("ALL PASS");
} finally {
  await browser?.close();
  server?.kill();
}
