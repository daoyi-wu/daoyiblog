import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "project-cover-verify-"));
const port = 4393;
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
  server.on("exit", (code) => { if (code !== null) console.error("[server] exited", code); });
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
  await page.getByLabel("邮箱", { exact: true }).fill("cover@example.com");
  await page.getByLabel("密码", { exact: true }).fill("cover-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();

  // 造 3 个项目：一个短摘要（复现错位），两个长摘要
  await page.evaluate(async () => {
    const home = await (await fetch("/api/home")).json();
    const projects = [
      { id: "p-short", title: "短摘要项目", summary: "一句话", description: "说明", coverId: null, url: "" },
      { id: "p-long", title: "长摘要项目", summary: "这是一段很长很长的项目摘要，用来把卡片撑高，模拟多个段落换行之后的真实高度，确保与短摘要卡片并排时依然对齐。", description: "说明", coverId: null, url: "" },
      { id: "p-mid", title: "中等摘要项目", summary: "这是一个中等长度的摘要，大概占两行左右，用来测试不同卡片高度下的对齐情况。", description: "说明", coverId: null, url: "" },
    ];
    const put = await fetch("/api/home", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: home.revision, content: { ...home.content, projects } }),
    });
    if (!put.ok) throw new Error(`save failed: ${put.status}`);
  });

  await page.goto(`${base}/projects`);
  await page.locator(".project-list > button").first().waitFor();
  await delay(300);
  const boxes = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".project-list > button")).map((btn) => {
      const idx = btn.querySelector(".project-index").getBoundingClientRect();
      const ph = btn.querySelector(".project-cover-placeholder").getBoundingClientRect();
      return { idxTop: Math.round(idx.y), coverTop: Math.round(ph.y), coverW: Math.round(ph.width), coverH: Math.round(ph.height) };
    }),
  );
  assert.equal(new Set(boxes.map((b) => b.idxTop)).size, 1, `序号顶部应对齐：${JSON.stringify(boxes)}`);
  assert.equal(new Set(boxes.map((b) => b.coverTop)).size, 1, `封面顶部应对齐：${JSON.stringify(boxes)}`);
  assert.equal(new Set(boxes.map((b) => b.coverW)).size, 1, "封面宽度应对齐");
  assert.equal(new Set(boxes.map((b) => b.coverH)).size, 1, "封面高度应对齐");
  pass("不同摘要长度的项目卡片序号与封面顶部齐平 OK");

  // 单项目（:only-child）仍为两列网格
  await page.evaluate(async () => {
    const home = await (await fetch("/api/home")).json();
    const put = await fetch("/api/home", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: home.revision, content: { ...home.content, projects: home.content.projects.slice(0, 1) } }),
    });
    if (!put.ok) throw new Error(`save failed: ${put.status}`);
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".project-list > button").first().waitFor();
  const single = await page.locator(".project-list > button").first().evaluate((el) => getComputedStyle(el).display);
  assert.equal(single, "grid", "单项目详情布局应保持 grid");
  pass("单项目 :only-child 两列布局不受影响 OK");

  for (const theme of ["default", "blush", "midnight"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await delay(80);
    assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${theme} 不应横向溢出`);
  }
  pass("3 套主题无横向溢出 OK");
  assert.deepEqual(errors, [], `页面报错：${errors.join("; ")}`);
  console.log("ALL PASS");
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
