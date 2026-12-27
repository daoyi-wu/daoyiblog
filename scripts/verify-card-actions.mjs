import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "card-actions-verify-"));
const port = 4395;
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${base}/login`);
  await page.getByRole("heading", { name: "创建你的管理员账号" }).waitFor();
  const token = (await readFile(join(folder, "setup-token.txt"), "utf8")).trim();
  await page.getByLabel("初始化令牌", { exact: true }).fill(token);
  await page.getByLabel("邮箱", { exact: true }).fill("card-actions@example.com");
  await page.getByLabel("密码", { exact: true }).fill("card-actions-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  await page.locator('[data-admin-action="edit"]').click();
  await page.locator('[data-admin-action="save"]').waitFor();
  await page.locator('header nav a[href="/articles"]').click();
  await page.locator(".article-archive-card").first().waitFor();
  await delay(300);
  pass("管理员创建/登录并进入编辑态 OK");

  // 1) 右上「新建文章」按钮
  const newBtn = await page.evaluate(() => {
    const btn = document.querySelector(".section-new-article");
    const count = document.querySelector(".section-heading-meta .section-count");
    if (!btn || !count) return null;
    const b = btn.getBoundingClientRect(), c = count.getBoundingClientRect();
    const s = getComputedStyle(btn);
    return {
      text: btn.textContent.trim(),
      aria: btn.getAttribute("aria-label"),
      top: Math.round(b.y), bottom: Math.round(b.bottom),
      countBottom: Math.round(c.bottom),
      bg: s.backgroundColor, color: s.color, radius: s.borderRadius,
      hasPlus: !!btn.querySelector("svg.lucide-plus"),
    };
  });
  assert.ok(newBtn, "文章栏目应有新建文章按钮");
  assert.equal(newBtn.text, "新建文章");
  assert.equal(newBtn.aria, "新建文章");
  assert.ok(newBtn.hasPlus, "新建文章按钮应有 + 图标");
  assert.ok(newBtn.top >= newBtn.countBottom, `新建文章应在篇数字数下方，实际 ${newBtn.top} < ${newBtn.countBottom}`);
  assert.equal(newBtn.radius, "4px", "新建按钮应沿用圆角矩形样式");
  pass("右上「09 篇文字」下方「新建文章」按钮 OK");

  // 2) 编辑按钮: 标题行右端、封面左侧、外观不变
  const card = await page.locator(".article-archive-card").first().evaluate((el) => {
    const r = (s) => el.querySelector(s)?.getBoundingClientRect();
    const title = r(".article-card-title-row h3");
    const edit = r(".article-card-title-row .edit-trigger");
    const cover = r(".article-card-cover");
    const btn = el.querySelector(".article-card-title-row .edit-trigger");
    const es = btn ? getComputedStyle(btn) : null;
    const row = el.querySelector(".article-card-title-row");
    return {
      inTitleRow: !!btn,
      inStats: !!el.querySelector(".article-card-stats .edit-trigger"),
      titleTop: Math.round(title.y), editTop: Math.round(edit.y),
      editRight: Math.round(edit.right), coverLeft: Math.round(cover.left),
      editText: btn?.textContent.trim(),
      padding: es?.padding, fontSize: es?.fontSize, radius: es?.borderRadius, bg: es?.backgroundColor,
      rowChildren: row ? Array.from(row.children).map((c) => c.className) : [],
    };
  });
  assert.ok(card.inTitleRow && !card.inStats, "编辑按钮应位于标题行、不在统计行");
  assert.equal(card.editText, "编辑");
  assert.ok(Math.abs(card.editTop - card.titleTop) <= 6, `编辑按钮应与标题齐平，实际 ${card.editTop} vs ${card.titleTop}`);
  assert.ok(card.editRight <= card.coverLeft, `编辑按钮应在封面左侧，实际 ${card.editRight} > ${card.coverLeft}`);
  assert.ok(card.coverLeft - card.editRight <= 24, `编辑按钮应贴近封面左上角，实际间距 ${card.coverLeft - card.editRight}`);
  assert.equal(card.padding, "2px 7px", "编辑按钮内边距应不变");
  assert.equal(card.fontSize, "10px", "编辑按钮字号应不变");
  assert.equal(card.radius, "4px", "编辑按钮圆角应不变");
  pass("编辑按钮移至标题行右端、封面左侧且外观不变 OK");

  // 3) 底栏：分享在「约 N 字」后，青柠绿高亮，单行
  const footer = await page.locator(".article-archive-card").first().evaluate((el) => {
    const byline = el.querySelector(".article-byline");
    const parts = Array.from(byline.children).map((c) => ({
      text: c.textContent.trim(),
      tag: c.tagName,
      cls: c.className,
      top: Math.round(c.getBoundingClientRect().y),
      bg: c.tagName === "BUTTON" ? getComputedStyle(c).backgroundColor : null,
      color: getComputedStyle(c).color,
      padding: c.tagName === "BUTTON" ? getComputedStyle(c).padding : null,
    }));
    const stats = Array.from(el.querySelectorAll(".article-card-stats > span")).map((s) => s.textContent.trim());
    const f = el.querySelector(".article-card-footer");
    const fr = f.getBoundingClientRect();
    const sr = el.querySelector(".article-card-stats").getBoundingClientRect();
    const br = byline.getBoundingClientRect();
    return {
      parts, stats,
      footerH: Math.round(fr.height),
      footerScrollW: f.scrollWidth, footerClientW: f.clientWidth,
      statsTop: Math.round(sr.y), bylineTop: Math.round(br.y),
      bylineLines: byline.getClientRects().length,
      lime: getComputedStyle(document.documentElement).getPropertyValue("--lime").trim(),
    };
  });
  assert.deepEqual(footer.stats.map((s) => s.split(" ")[0]), ["阅读", "点赞", "评论"]);
  assert.equal(footer.parts.length, 4, "作者行应为 作者/日期/字数/分享 四项");
  assert.match(footer.parts[2].text, /^约 \d+ 字$/);
  assert.equal(footer.parts[3].text, "分享");
  assert.ok(footer.parts[3].color === "rgb(212, 243, 110)", `分享文字与图标应为青柠绿着色，实际 ${footer.parts[3].color}`);
  assert.equal(footer.parts[3].bg, "rgba(0, 0, 0, 0)", "分享不应有按钮底色");
  assert.equal(footer.parts[3].padding, "0px", "分享不应有按钮内边距");
  assert.ok(new Set(footer.parts.map((p) => p.top)).size === 1, `底栏作者行应单行：${JSON.stringify(footer.parts)}`);
  assert.ok(footer.footerH <= 24, `底栏整行不应换行，实际高 ${footer.footerH}`);
  assert.ok(Math.abs(footer.statsTop - footer.bylineTop) <= 6, "统计与作者行应同一行");
  assert.ok(footer.footerScrollW <= footer.footerClientW + 1, `底栏不应横向截断：${footer.footerScrollW} > ${footer.footerClientW}`);
  if (process.env.SHOT) {
    await page.locator(".section-heading").screenshot({ path: "artifacts/card-actions-heading.png" });
    await page.locator(".article-archive-card").first().screenshot({ path: "artifacts/card-actions-card.png" });
  }
  pass("分享移至「约 N 字」后并青柠绿高亮、底栏单行 OK");

  // 4) 点击编辑按钮进入对应文章编辑页
  const editBtn = page.locator(".article-card-title-row .edit-trigger").first();
  const editLabel = await editBtn.getAttribute("aria-label");
  await editBtn.click();
  await page.locator(".aep-topbar-title strong", { hasText: "编辑文章" }).waitFor();
  assert.match(page.url(), /\/edit\?article=/);
  pass(`点击编辑进入文章编辑页 OK（${editLabel}）`);

  // 5) 右上「新建文章」进入空白新文章编辑页
  await page.locator(".aep-back").click();
  await page.locator(".section-new-article").waitFor();
  await page.locator(".section-new-article").click();
  await page.locator(".aep-topbar-title strong", { hasText: "新文章" }).waitFor();
  assert.match(page.url(), /\/edit\?article=/);
  assert.equal(await page.locator(".aep-doc-title").inputValue(), "", "新建文章应为空白");
  pass("右上「新建文章」直接进入空白编辑器 OK");

  // 6) 分享按钮仍可打开弹窗，不被整卡点击层拦截
  await page.locator(".aep-back").click();
  await page.locator(".article-byline .share-trigger-stat").first().click();
  await page.locator(".share-dialog").waitFor({ state: "visible" });
  await page.locator(".share-dialog .dialog-close, .share-dialog button[aria-label='关闭']").first().click().catch(() => {});
  pass("分享按钮点击仍打开分享弹窗 OK");

  // 7) 访客态：新建与编辑按钮不可见，分享高亮仍在
  const guest = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const gp = await guest.newPage();
  gp.on("pageerror", (e) => errors.push(e.message));
  await gp.goto(`${base}/articles`);
  await gp.locator(".article-archive-card").first().waitFor();
  const guestState = await gp.evaluate(() => ({
    newBtn: document.querySelectorAll(".section-new-article").length,
    editBtn: document.querySelectorAll(".article-card-title-row .edit-trigger").length,
    shareColor: getComputedStyle(document.querySelector(".article-byline .share-trigger-stat")).color,
    shareBg: getComputedStyle(document.querySelector(".article-byline .share-trigger-stat")).backgroundColor,
  }));
  assert.equal(guestState.newBtn, 0, "访客态不应显示新建文章按钮");
  assert.equal(guestState.editBtn, 0, "访客态不应显示编辑按钮");
  assert.equal(guestState.shareColor, "rgb(212, 243, 110)", "访客态分享仍应绿色着色");
  assert.equal(guestState.shareBg, "rgba(0, 0, 0, 0)", "访客态分享不应有底色");
  await guest.close();
  pass("访客态隐藏编辑/新建、保留分享高亮 OK");

  // 8) 3 套主题与移动端无溢出
  for (const theme of ["fresh", "midnight", "retro"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await delay(80);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.ok(!overflow, `${theme} 主题不应横向溢出`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await delay(150);
  const mobile = await page.evaluate(() => {
    const el = document.querySelector(".article-card-footer");
    const byline = el.querySelector(".article-byline");
    return {
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      bylineLines: byline.getClientRects().length,
      bylineScroll: byline.scrollWidth, bylineClient: byline.clientWidth,
      shareColor: getComputedStyle(byline.querySelector(".share-trigger-stat")).color,
    };
  });
  assert.ok(!mobile.docOverflow, "移动端不应横向溢出");
  assert.equal(mobile.bylineLines, 1, "移动端作者/日期/字数/分享应保持一行");
  assert.ok(mobile.bylineScroll <= mobile.bylineClient + 1, `移动端作者行不应截断：${mobile.bylineScroll} > ${mobile.bylineClient}`);
  assert.equal(mobile.shareColor, "rgb(212, 243, 110)", "移动端分享仍应绿色着色");
  pass("3 套主题 + 移动端无溢出 OK");

  assert.deepEqual(errors, [], `页面报错：${errors.join("; ")}`);
  console.log("ALL PASS");
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
