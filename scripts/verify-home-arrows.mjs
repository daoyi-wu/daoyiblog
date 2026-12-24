import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "home-arrows-verify-"));
const port = 4391;
const base = `http://127.0.0.1:${port}`;
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let server, browser;
const pass = (t) => console.log("PASS " + t);

try {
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/login`);
  await page.getByRole("heading", { name: "创建你的管理员账号" }).waitFor();
  const token = (await readFile(join(folder, "setup-token.txt"), "utf8")).trim();
  await page.getByLabel("初始化令牌", { exact: true }).fill(token);
  await page.getByLabel("邮箱", { exact: true }).fill("arrows@example.com");
  await page.getByLabel("密码", { exact: true }).fill("arrows-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  await page.goto(base);
  await page.locator(".hero-button").waitFor();
  await delay(250);

  const home = await page.evaluate(() => ({
    arrows: document.querySelectorAll("svg.lucide-arrow-up-right").length,
    greenDot: document.querySelectorAll(".header-contact i").length,
    location: document.querySelector(".header-location-name")?.textContent?.trim(),
    textButtons: Array.from(document.querySelectorAll(".text-button")).map((b) => b.textContent.trim()),
    checkinText: document.querySelector(".checkin-main .button")?.textContent?.trim(),
  }));
  assert.equal(home.arrows, 0, "首页不应再出现 ↗ 箭头图标");
  assert.equal(home.greenDot, 0, "地址图标不应再有绿点");
  assert.ok(home.location, "地点文字应保留");
  assert.ok(home.textButtons.some((t) => t.includes("全部")), "收集卡应补「全部」文字保持可识别");
  pass("首页 ↗ 全去掉（含认识我/照片/项目/文章/收集/签到/留言）+ 地址绿点去掉 OK");

  // 功能保留核对
  await page.locator(".hero-button").click();
  await page.locator(".dialog").first().waitFor();
  await page.keyboard.press("Escape");
  await delay(150);
  pass("「认识我」入口仍可打开 OK");

  await page.locator(".photo-open").click();
  await delay(250);
  assert.ok(page.url().includes("/photos") || (await page.locator(".dialog").count()) > 0, "照片入口仍可打开");
  await page.goto(base);
  await page.locator(".hero-button").waitFor();
  pass("照片入口仍可打开 OK");

  await page.getByRole("button", { name: /查看项目|查看全部项目/ }).first().click();
  await page.locator(".project-list").waitFor();
  await page.goto(base);
  await page.locator(".hero-button").waitFor();
  pass("项目入口仍可打开 OK");

  await page.locator(".article-card .text-button").click();
  await page.locator(".article-archive").waitFor();
  await page.goto(base);
  await page.locator(".hero-button").waitFor();
  pass("文章「全部」入口仍可打开 OK");

  await page.locator(".collection-card .text-button").click();
  await page.locator(".collection-list").waitFor();
  await page.goto(base);
  await page.locator(".hero-button").waitFor();
  pass("收集「全部」入口仍可打开 OK");

  await page.getByRole("button", { name: /留言/ }).first().click();
  await page.locator(".dialog").first().waitFor();
  await page.keyboard.press("Escape");
  await delay(150);
  pass("顶部「留言」入口仍可打开 OK");

  await page.locator(".checkin-main .button").click();
  await delay(350);
  const afterCheckin = await page.locator(".checkin-main .button").textContent();
  assert.ok(afterCheckin?.includes("已签到"), `签到功能应保留，实际 ${afterCheckin}`);
  pass("「今日签到」功能仍可用 OK");

  // 3 主题 + 移动端无横向溢出
  for (const theme of ["default", "blush", "midnight"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await delay(80);
    assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${theme} 不应横向溢出`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await delay(150);
  assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), "移动端不应横向溢出");
  pass("3 套主题与移动端无横向溢出 OK");

  assert.deepEqual(errors, [], `页面报错：${errors.join("; ")}`);
  console.log("ALL PASS");
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
