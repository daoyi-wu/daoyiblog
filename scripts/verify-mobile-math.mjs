import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "mobile-math-verify-"));
const port = 4394;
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
  for (let n = 0; n < 80; n++) {
    try { const r = await fetch(`${base}/api/home`); if (r.ok) break; } catch {}
    await delay(150);
  }

  browser = await chromium.launch({ headless: true, executablePath: edge });
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const admin = await adminCtx.newPage();
  const errors = [];
  admin.on("pageerror", (e) => errors.push("admin:" + e.message));

  await admin.goto(`${base}/login`);
  await admin.getByRole("heading", { name: "创建你的管理员账号" }).waitFor();
  const token = (await readFile(join(folder, "setup-token.txt"), "utf8")).trim();
  await admin.getByLabel("初始化令牌", { exact: true }).fill(token);
  await admin.getByLabel("邮箱", { exact: true }).fill("mobile-math@example.com");
  await admin.getByLabel("密码", { exact: true }).fill("mobile-math-password-2026");
  await admin.getByRole("button", { name: "创建并登录", exact: true }).click();
  await admin.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  pass("管理员创建/登录 OK");

  const body = [
    "# 一、移动端与公式验证",
    "",
    "MagPie 是这篇正文的检索关键词，第二段再出现一次 MagPie。",
    "",
    "行内公式 $a+b=c$ 已渲染，独立行公式如下：",
    "",
    "$$",
    "E=mc^2",
    "$$",
  ].join("\n");
  await admin.evaluate(async (contentBody) => {
    const home = await (await fetch("/api/home")).json();
    const article = {
      id: "mobile-math-article",
      title: "移动端与公式验证",
      summary: "验证",
      body: contentBody,
      date: new Date().toISOString(),
      coverId: null, url: "", author: "", category: "", tags: [], attachments: [],
    };
    const put = await fetch("/api/home", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        revision: home.revision,
        content: { ...home.content, articles: [article, ...home.content.articles] },
      }),
    });
    if (!put.ok) throw new Error(`save home failed: ${put.status} ${await put.text()}`);
  }, body);
  pass("测试数据创建 OK");

  // ===== 移动端访客态：重叠与篇内检索 =====
  const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mob = await mobCtx.newPage();
  mob.on("pageerror", (e) => errors.push("mobile:" + e.message));
  await mob.goto(`${base}/articles?item=mobile-math-article`);
  await mob.locator(".article-reading").waitFor();
  await delay(300);

  const boxes = await mob.evaluate(() => {
    const b = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) };
    };
    return {
      header: b(".site-header"),
      brand: b(".brand"),
      nav: b(".site-header nav"),
      frozen: b(".reading-toolbar-frozen"),
      back: b(".reading-toolbar-frozen .back-link"),
      cssHeaderH: getComputedStyle(document.documentElement).getPropertyValue("--header-h").trim(),
    };
  });
  assert.equal(boxes.nav, null, "移动端详情页不应显示全站主导航");
  assert.ok(boxes.frozen.y >= boxes.header.bottom - 1, `冻结行 y=${boxes.frozen.y} 应位于头部 ${boxes.header.bottom} 之下`);
  assert.ok(boxes.back.y >= boxes.header.bottom - 1, `返回按钮 y=${boxes.back.y} 不应压住头部`);
  assert.equal(boxes.cssHeaderH, `${boxes.header.h}px`, "--header-h 应同步真实头部高度");
  pass("移动端详情页无主导航、顶部无重叠、冻结行跟随头部高度 OK");

  // 滚动后仍冻结且不压导航
  await mob.locator("#main").evaluate((el) => { el.scrollTop = 600; });
  await delay(200);
  const afterScroll = await mob.locator(".reading-toolbar-frozen").boundingBox();
  assert.ok(afterScroll && Math.abs(afterScroll.y - boxes.frozen.y) <= 2, "滚动后冻结行位置不变");
  pass("移动端冻结行滚动稳定 OK");

  // 篇内检索
  await mob.locator(".header-search-open").click();
  await delay(200);
  const openBox = await mob.evaluate(() => {
    const el = document.querySelector(".header-search.open");
    const bar = document.querySelector(".reading-toolbar-frozen");
    const r = el.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), right: Math.round(r.right), bottom: Math.round(r.bottom), barY: Math.round(br.y), headerH: Math.round(document.querySelector(".site-header").getBoundingClientRect().height) };
  });
  assert.ok(openBox.bottom <= openBox.barY + 1, "搜索框不应与冻结行重叠");
  assert.ok(openBox.right <= 390, "搜索框不应溢出屏幕");
  await mob.locator(".header-search.open input").fill("MagPie");
  await mob.locator('.header-search.open button[type="submit"]').click({ timeout: 8000 });
  await delay(300);
  const hits = await mob.locator(".article-search-hit").count();
  const label = await mob.locator(".header-search-hits small").textContent();
  assert.ok(hits >= 2, `移动端应高亮命中，实际 ${hits}`);
  assert.match(label || "", /^1\/\d+$/, `命中计数异常：${label}`);
  const countBefore = label;
  await mob.locator('.header-search-hits button[aria-label="下一个命中"]').click();
  await delay(150);
  const countAfter = await mob.locator(".header-search-hits small").textContent();
  assert.notEqual(countAfter, countBefore, "↓ 应切换命中序号");
  await mob.locator('.header-search.open button[type="submit"]').click();
  await delay(150);
  const hitLabel = await mob.locator(".header-search-hits small").textContent();
  assert.match(hitLabel || "", /^1\/\d+$/, `再次提交应重跑检索并回到首条，实际 ${hitLabel}`);
  pass(`移动端篇内检索生效 OK（${hits} 处命中，${countBefore} → ${countAfter}）`);

  // 三套主题无横向溢出
  for (const theme of ["default", "blush", "midnight"]) {
    await mob.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await delay(100);
    const overflow = await mob.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.ok(!overflow, `${theme} 主题移动端不应横向溢出`);
  }
  pass("移动端 3 套主题无横向溢出 OK");

  // ===== 桌面端公式即时渲染 =====
  await admin.goto(`${base}/edit?article=mobile-math-article`);
  await admin.locator(".ttp-prose").waitFor();
  await delay(300);
  const editorBody = admin.locator(".ttp-prose");
  await editorBody.click();
  await admin.keyboard.press("Control+End");
  await admin.keyboard.press("Enter");
  const inlineBefore = await admin.locator('.ttp-prose [data-type="inline-math"]').count();
  await admin.keyboard.type("测试 $x+y=z$ 立即渲染", { delay: 20 });
  await delay(300);
  const inlineAfter = await admin.locator('.ttp-prose [data-type="inline-math"]').count();
  assert.equal(inlineAfter, inlineBefore + 1, `标准行内 $...$ 应即时渲染，实际 ${inlineBefore} → ${inlineAfter}`);
  pass("公式即时渲染：行内 $...$ OK");

  await admin.keyboard.press("Enter");
  const blockBefore = await admin.locator('.ttp-prose [data-type="block-math"]').count();
  await admin.keyboard.type("$$p^2+q^2=r^2$$", { delay: 20 });
  await delay(300);
  const blockAfter = await admin.locator('.ttp-prose [data-type="block-math"]').count();
  assert.equal(blockAfter, blockBefore + 1, `独占一行 $$...$$ 应即时渲染为块公式，实际 ${blockBefore} → ${blockAfter}`);
  pass("公式即时渲染：独立行 $$...$$ 块公式 OK");

  await admin.keyboard.press("Enter");
  const inlineBefore2 = await admin.locator('.ttp-prose [data-type="inline-math"]').count();
  await admin.keyboard.type("行内兼容 $$a+b=c$$ 右", { delay: 20 });
  await delay(300);
  const inlineAfter2 = await admin.locator('.ttp-prose [data-type="inline-math"]').count();
  assert.equal(inlineAfter2, inlineBefore2 + 1, `行内 $$...$$ 应兼容即时渲染为行内公式，实际 ${inlineBefore2} → ${inlineAfter2}`);
  pass("公式即时渲染：行内 $$...$$ 兼容 OK");

  // 保存并检查正文序列化 + 阅读页渲染
  await admin.locator(".aep-publish").click();
  await delay(500);
  const saved = await (await fetch(`${base}/api/home`)).json();
  const art = saved.content.articles.find((a) => a.id === "mobile-math-article");
  assert.ok(art.body.includes("$x+y=z$"), "保存的 Markdown 应含标准行内 $x+y=z$");
  assert.ok(art.body.includes("$$") && art.body.includes("p^2+q^2=r^2"), "保存的 Markdown 应含独立行 $$ 公式");
  pass("公式保存为标准 Markdown OK");

  await admin.goto(`${base}/articles?item=mobile-math-article`);
  await admin.locator(".article-reading").waitFor();
  await delay(200);
  assert.ok(await admin.locator(".prose .math-inline .katex").count(), "阅读页应渲染行内 KaTeX");
  assert.ok(await admin.locator(".prose .math-block .katex").count(), "阅读页应渲染独立行 KaTeX");
  pass("阅读页公式渲染 OK");

  assert.equal(await admin.locator(".site-header nav").count(), 0, "桌面端详情页不应显示主导航");
  assert.ok(await admin.locator(".brand").isVisible(), "品牌应保留");
  assert.ok(await admin.locator(".header-search-open").isVisible(), "搜索入口应保留");
  await admin.locator(".reading-toolbar-frozen .back-link").click();
  await admin.locator(".article-archive").waitFor();
  assert.equal(await admin.locator(".site-header nav").count(), 1, "返回列表后主导航应恢复");
  pass("桌面端详情页无主导航、返回列表后恢复 OK");

  assert.deepEqual(errors, [], `页面报错：${errors.join("; ")}`);
  console.log("ALL PASS");
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
