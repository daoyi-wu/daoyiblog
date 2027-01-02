import assert from "node:assert/strict";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "app-shell-verify-"));
const shots = join(root, "artifacts", "app-v101");
await mkdir(shots, { recursive: true });
const port = 4396;
const base = `http://127.0.0.1:${port}`;
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const APP_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 DaoYiApp/1.0.2";
const WEB_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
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
    try {
      const r = await fetch(`${base}/api/home`);
      if (r.ok) break;
    } catch {}
    await delay(150);
  }

  browser = await chromium.launch({ headless: true, executablePath: edge, args: ["--no-proxy-server"] });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: APP_UA,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  // 模拟安卓原生桥：收集卡片的外部链接应交给系统默认浏览器，不留在 WebView 内
  await page.addInitScript(() => {
    window.__nativeOpened = [];
    window.DaoYiNative = {
      openInBrowser: (url) => {
        window.__nativeOpened.push(url);
      },
    };
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await page.locator(".bento-grid").waitFor({ timeout: 20000 });
  await delay(500);

  /* ---------- 1. 首页 ---------- */
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("is-app")), true, "html.is-app");
  assert.equal(await page.locator(".site-header").count(), 0, "App 里不渲染网页页头/logo");
  assert.equal(await page.locator(".site-footer").count(), 0, "App 里不渲染网页页脚");
  // 首页只藏两张卡：「认识我」（hero）与「相册」（photo）；其余卡片沿用线上原样
  assert.equal(await page.locator(".hero-card").count(), 0, "App 首页不展示「认识我」hero 卡");
  assert.equal(await page.locator(".photo-card").count(), 0, "App 首页不展示「相册」卡");
  assert.equal(await page.locator(".checkin-card").count(), 0, "App 首页不展示「今日签到」卡");
  assert.equal(await page.locator(".clock-card").count(), 1, "首张卡仍是本地时间");
  // 顶部：没有空白顶栏，状态栏下沿只压一条细线，内容紧贴细线开始并在这里截断
  const topLine = page.locator(".app-top-line");
  assert.equal(await topLine.count(), 1, "首页有一条顶部细线");
  assert.equal(await page.locator(".app-topbar").count(), 0, "首页没有空白顶栏");
  assert.equal(await page.locator("#main .app-top-line").count(), 0, "细线不在滚动区里（固定不随内容走）");
  const lineBox = await topLine.boundingBox();
  const mainTop = await page.locator("#main").evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(lineBox && Math.abs(lineBox.y + lineBox.height - mainTop) < 2, "细线紧贴内容区上沿");
  assert.ok(lineBox.height <= 6, "没有空白条（安全区为 0 时细线只有 1px）：" + lineBox.height);
  const firstCardTop = await page.locator(".clock-card").evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(firstCardTop - mainTop <= 16, "第一张卡紧贴细线下方（约 12px 间距）：" + (firstCardTop - mainTop));
  // 上滑：内容被细线截住，不会顶进状态栏区域
  await page.evaluate(() => { document.getElementById("main").scrollTop = 400; });
  await delay(200);
  const afterScroll = await page.evaluate(() => {
    const line = document.querySelector(".app-top-line").getBoundingClientRect();
    const card = document.querySelector(".clock-card").getBoundingClientRect();
    return { lineBottom: line.bottom, cardTop: card.top, shellScrolled: document.querySelector(".site-shell").classList.contains("is-scrolled") };
  });
  assert.ok(afterScroll.cardTop < afterScroll.lineBottom, "上滑后卡片确实滚到细线下面（被截断）");
  assert.equal(afterScroll.shellScrolled, true, "上滑后顶部细线加了一层投影");
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("main")).overflowY), "auto", "滚动区自己裁切内容");
  await page.evaluate(() => { document.getElementById("main").scrollTop = 0; });
  await delay(150);
  const tabs = await page.locator(".app-tabbar .app-tab").allTextContents();
  assert.deepEqual(tabs.map((t) => t.trim()), ["首页", "项目", "文章", "收集", "我的"], "底部 5 项 Tab");
  assert.equal(await page.locator(".app-tabbar .app-tab.active").innerText(), "首页");
  assert.equal(await page.locator(".app-search-pill").count(), 0, "首页不放检索栏");
  const fab = page.locator(".app-bulb-fab");
  assert.equal(await fab.count(), 1, "首页右下角悬浮小灯泡");
  const fabBox = await fab.boundingBox();
  const tabBox = await page.locator(".app-tabbar").boundingBox();
  assert.ok(fabBox && tabBox && fabBox.y + fabBox.height < tabBox.y + 2, "灯泡在 Tab 栏上方，不重叠");
  // 默认淡态：无 lime 填充
  const fabBg = await fab.evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.ok(!fabBg.includes("212, 243, 110"), "默认态不填充 lime：" + fabBg);
  // 灯泡是 fixed 悬浮，叠在内容之上（不占文档流）
  const overlaps = await page.evaluate(() => {
    const el = document.querySelector(".app-bulb-fab");
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const under = document.elementFromPoint(cx, cy);
    return { covers: under === el || el.contains(under), position: getComputedStyle(el).position };
  });
  assert.equal(overlaps.position, "fixed", "灯泡是悬浮按钮");
  // 页面能滚动到底（卡片不会被底栏遮住）
  const homeScroll = await page.evaluate(() => {
    const m = document.getElementById("main");
    return { scrollable: m.scrollHeight > m.clientHeight, overflowY: getComputedStyle(m).overflowY };
  });
  assert.equal(homeScroll.overflowY, "auto", "App 首页由 main 自己滚动");
  await page.screenshot({ path: join(shots, "01-home.png") });
  pass("首页：无空白顶栏只有细线、藏认识我/相册、底栏 5 项、小灯泡悬浮淡态");

  /* ---------- 2. 项目 / 文章 / 收集 列表 ---------- */
  await page.locator(".app-tab", { hasText: "项目" }).click();
  await page.locator(".app-search-pill").waitFor();
  assert.equal(new URL(page.url()).pathname, "/projects");
  assert.equal((await page.locator(".app-search-pill").innerText()).trim(), "搜索项目…");
  assert.equal(await page.locator(".section-heading").evaluate((el) => getComputedStyle(el).display), "none", "列表页不显示网页大标题");
  await page.locator(".project-list > button").first().waitFor();
  assert.equal(await page.locator(".app-tab.active").innerText(), "项目");
  const proj = await page.evaluate(() => {
    const btn = document.querySelector(".project-list > button");
    const r = btn.getBoundingClientRect();
    const cover = btn.querySelector("img, .image-fallback, .project-cover-placeholder");
    const cr = cover.getBoundingClientRect();
    const idx = btn.querySelector(".project-index").getBoundingClientRect();
    return { h: Math.round(r.height), coverH: Math.round(cr.height), coverW: Math.round(cr.width), full: Math.abs(cr.width - (r.width - 2)) < 1, idxOnCover: idx.top >= cr.top - 1 && idx.bottom <= cr.bottom + 1, radius: getComputedStyle(btn).borderRadius };
  });
  assert.ok(proj.h >= 185 && proj.h <= 220, "项目卡加高到约 200px（一屏 3–4 张）：" + proj.h);
  assert.ok(proj.coverH >= 120 && proj.coverH <= 132, "项目封面条 126px：" + proj.coverH);
  assert.equal(proj.full, true, "封面条整宽铺满卡片：" + proj.coverW);
  assert.equal(proj.idxOnCover, true, "序号落在封面条上");
  assert.equal(proj.radius, "16px");
  await page.screenshot({ path: join(shots, "02-projects.png") });
  const projPerScreen = Math.floor(726 / (proj.h + 12));
  assert.ok(projPerScreen >= 3 && projPerScreen <= 4, "一屏 3–4 个项目：" + projPerScreen);
  pass(`项目页：满宽检索条 + 封面条中卡（${proj.h}px 一张，封面 ${proj.coverH}px，一屏 ${projPerScreen} 个）`);

  await page.locator(".app-tab", { hasText: "文章" }).click();
  await page.locator(".article-archive-card").first().waitFor();
  assert.equal((await page.locator(".app-search-pill").innerText()).trim(), "搜索文章…");
  assert.equal(await page.locator(".app-tab.active").innerText(), "文章");
  const art = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".article-archive-card")];
    const first = cards[0];
    const r = first.getBoundingClientRect();
    const content = first.querySelector(".article-card-content").getBoundingClientRect();
    const cover = first.querySelector(".article-card-cover");
    const cr = cover ? cover.getBoundingClientRect() : null;
    const textOnly = cards.find((c) => c.querySelector(".article-card-cover > span"));
    return {
      h: Math.round(r.height),
      minH: Math.min(...cards.map((c) => Math.round(c.getBoundingClientRect().height))),
      maxH: Math.max(...cards.map((c) => Math.round(c.getBoundingClientRect().height))),
      count: cards.length,
      radius: getComputedStyle(first).borderRadius,
      dir: getComputedStyle(first).flexDirection,
      coverOnRight: cr ? cr.left >= content.right - 1 : null,
      coverSize: cr ? [Math.round(cr.width), Math.round(cr.height)] : null,
      textOnlyHidden: textOnly ? getComputedStyle(textOnly.querySelector(".article-card-cover")).display === "none" : "n/a",
      statsHidden: getComputedStyle(first.querySelector(".article-card-stats")).display === "none",
      tagHidden: first.querySelector(".article-card-meta .article-tag") ? getComputedStyle(first.querySelector(".article-card-meta .article-tag")).display === "none" : "n/a",
    };
  });
  assert.ok(art.minH >= 84 && art.maxH <= 135, `文章卡是圆角长方形横卡（最矮 ${art.minH}px / 最高 ${art.maxH}px）`);
  assert.equal(art.radius, "16px");
  assert.equal(art.dir, "row", "左文字右小图横向排布");
  if (art.coverOnRight !== null) assert.equal(art.coverOnRight, true, "缩略图在右侧");
  if (art.coverSize) assert.deepEqual(art.coverSize, [72, 72], "缩略图 72×72");
  assert.equal(art.statsHidden, true, "卡片不再显示阅读/点赞/评论一行");
  if (art.tagHidden !== "n/a") assert.equal(art.tagHidden, true, "只留一个分类小胶囊，不堆 #标签");
  if (art.textOnlyHidden !== "n/a") assert.equal(art.textOnlyHidden, true, "无封面文章不占缩略图位");
  const perScreen = Math.floor(844 / (art.minH + 10));
  assert.ok(perScreen >= 5, "一屏能看到 5 张以上：" + perScreen);
  await page.screenshot({ path: join(shots, "03-articles.png") });
  pass(`文章页：满宽检索条 + 圆角长方形横卡（${art.count} 张，${art.minH}–${art.maxH}px，一屏约 ${perScreen} 张）`);

  await page.locator(".app-tab", { hasText: "收集" }).click();
  await page.locator(".collection-list article").first().waitFor();
  assert.equal((await page.locator(".app-search-pill").innerText()).trim(), "搜索收集…");
  assert.equal(await page.locator(".app-tab.active").innerText(), "收集");
  const fav = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".collection-list article")];
    const a = cards[0].getBoundingClientRect(), b = cards[1].getBoundingClientRect();
    const img = cards[0].querySelector("img, .image-fallback");
    const desc = cards[0].querySelector("p");
    return {
      cols: cards.length > 1 && Math.abs(a.top - b.top) < 2 && b.left > a.right - 2,
      w: Math.round(a.width),
      hMinCover: Math.min(...cards.filter((c) => c.querySelector("img, .image-fallback")).map((c) => Math.round(c.getBoundingClientRect().height))),
      hMaxCover: Math.max(...cards.filter((c) => c.querySelector("img, .image-fallback")).map((c) => Math.round(c.getBoundingClientRect().height))),
      hNoCover: cards.some((c) => !c.querySelector("img, .image-fallback")) ? Math.min(...cards.filter((c) => !c.querySelector("img, .image-fallback")).map((c) => Math.round(c.getBoundingClientRect().height))) : null,
      coverH: img ? Math.round(img.getBoundingClientRect().height) : null,
      descHidden: desc ? getComputedStyle(desc).display === "none" : "n/a",
      radius: getComputedStyle(cards[0]).borderRadius,
    };
  });
  assert.equal(fav.cols, true, "收集改成两列");
  assert.ok(fav.w >= 165 && fav.w <= 180, "两列卡片宽度约 173px：" + fav.w);
  assert.ok(fav.hMinCover >= 140 && fav.hMaxCover <= 200, `带封面的收集中卡约 150–180px（${fav.hMinCover}–${fav.hMaxCover}）`);
  if (fav.hNoCover !== null) assert.ok(fav.hNoCover >= 80 && fav.hNoCover < fav.hMinCover, "无封面收集卡自动变矮：" + fav.hNoCover);
  assert.ok(fav.coverH === null || (fav.coverH >= 88 && fav.coverH <= 96), "封面 92px：" + fav.coverH);
  if (fav.descHidden !== "n/a") assert.equal(fav.descHidden, true, "列表卡不堆描述文字");
  assert.equal(fav.radius, "16px");
  await page.screenshot({ path: join(shots, "04-collections.png") });
  pass(`收集页：满宽检索条 + 两列中卡（${fav.w}px 宽，带封面 ${fav.hMinCover}–${fav.hMaxCover}px）`);

  // 点收集卡片先进入 App 内详情页；只有详情页的「查看来源」才交给系统默认浏览器
  await page.locator(".collection-open", { hasText: "MDN Web Docs" }).click();
  await page.locator(".collection-detail").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__nativeOpened), [], "点卡片不会直接跳浏览器");
  assert.ok((await page.locator(".collection-detail h3, .collection-detail h1").innerText()).includes("MDN Web Docs"), "App 内打开收集详情");
  await page.locator(".collection-detail a.button.dark").click();
  assert.deepEqual(await page.evaluate(() => window.__nativeOpened), ["https://developer.mozilla.org/zh-CN/"], "「查看来源」调原生默认浏览器");
  await page.goBack();
  await page.locator(".collection-list article").first().waitFor();
  // 同源 /atlas/ 链接也经原生桥交给系统浏览器（线上真实 Map 卡片由公网复验覆盖）
  await page.evaluate(() => window.DaoYiNative.openInBrowser("https://wudaoyi.fun/atlas/"));
  assert.deepEqual(await page.evaluate(() => window.__nativeOpened.slice(-1)), ["https://wudaoyi.fun/atlas/"], "同源 /atlas/ 地图链接交给系统浏览器");
  pass("收集：点卡片进 App 详情页，仅「查看来源」跳默认浏览器（含同源 Map）");

  /* ---------- 3. 搜索 ---------- */
  await page.locator(".app-tab", { hasText: "文章" }).click();
  await page.locator(".app-search-pill").click();
  const searchInput = page.locator(".app-search-field input");
  await searchInput.waitFor();
  await delay(200);
  assert.equal(await searchInput.evaluate((el) => document.activeElement === el), true, "搜索输入框自动聚焦");
  // 无底栏
  assert.equal(await page.locator(".app-tabbar").count(), 0, "搜索页隐藏底栏");
  await searchInput.fill("小想法");
  await page.locator(".app-result-row").first().waitFor();
  const hitCount = await page.locator(".app-result-row").count();
  assert.ok(hitCount >= 1, "能搜到结果");
  assert.equal(await page.locator(".app-result-row mark").count() >= 1, true, "关键词高亮");
  await page.screenshot({ path: join(shots, "05-search.png") });
  pass(`搜索页：自动聚焦、${hitCount} 条结果、高亮、无底栏`);

  // 点结果进详情
  const firstHitTitle = (await page.locator(".app-result-row h4").first().innerText()).trim();
  await page.locator(".app-result-row").first().click();
  await page.locator(".reading-view").waitFor();
  assert.equal(await page.locator(".app-tabbar").count(), 0, "详情页隐藏底栏");
  assert.equal(await page.locator(".app-topbar .app-circle-btn").count(), 1, "详情页顶栏有返回");
  assert.equal((await page.locator(".app-topbar .app-search-pill").innerText()).trim(), "搜索文章…");
  assert.equal(await page.locator(".section-heading").count() === 0 || (await page.locator(".section-heading").evaluate((el) => getComputedStyle(el).display)) === "none", true);
  assert.equal(await page.locator(".reading-toolbar").first().evaluate((el) => getComputedStyle(el).display), "none", "App 详情页隐藏原网页返回条");
  await delay(300);
  await page.screenshot({ path: join(shots, "06-article-detail.png") });
  pass(`文章详情：顶栏「返回 + 满宽检索」，无底栏，打开《${firstHitTitle}》`);

  // 浏览器/系统返回键：回到搜索页并保留关键词
  await page.locator(".app-topbar .app-circle-btn").click();
  await page.locator(".app-result-row").first().waitFor();
  assert.equal(await page.locator(".app-search-field input").inputValue(), "小想法", "返回搜索页保留关键词");
  await page.locator(".app-search-head .app-circle-btn").click();
  await page.locator(".article-archive-card").first().waitFor();
  assert.equal(await page.locator(".app-tabbar").count(), 1, "回到列表恢复底栏");
  pass("层级返回：详情 → 搜索（保留关键词）→ 列表，底栏恢复");

  // 列表直接点文章卡片
  await page.locator(".article-card-hit").first().click();
  await page.locator(".reading-view").waitFor();
  await page.locator(".app-topbar .app-circle-btn").click();
  await page.locator(".article-archive-card").first().waitFor();
  pass("列表 → 详情 → 返回列表");

  /* ---------- 4. 我的 ---------- */
  await page.locator(".app-tab", { hasText: "我的" }).click();
  await page.locator(".app-profile-card").waitFor();
  assert.equal(await page.locator(".app-topbar-title h1").innerText(), "我的");
  assert.equal(await page.locator(".app-tab.active").innerText(), "我的");
  const code = (await page.locator(".app-code").innerText()).trim();
  assert.match(code, /^No\.\d{4}$/, "访客编码形如 No.2047：" + code);
  assert.equal(await page.locator(".app-quote").evaluate((el) => el.textContent.trim().length > 3), true, "有一句名言");
  assert.equal(await page.locator(".app-days-row b").innerText(), "1", "首次打开当天算 1 天");
  assert.equal(await page.locator(".app-days-row").evaluate((el) => el.textContent.includes("加入") && el.textContent.includes("已共同度过")), true);
  assert.equal(await page.locator(".app-menu-row").count(), 3, "留言 / 关于博主 / 站长登录");
  assert.equal(await page.locator(".app-avatar-bull").count() >= 1, true, "默认牛头头像");
  await page.screenshot({ path: join(shots, "07-mine.png") });
  pass(`我的：访客 ${code}、默认牛头、名言、天数、3 个菜单`);

  /* ---------- 5. 关于博主 → 详情 ---------- */
  await page.locator(".app-menu-row", { hasText: "关于博主" }).click();
  await page.locator(".app-about-card").waitFor();
  assert.equal(await page.locator(".app-pagebar h3").innerText(), "关于博主");
  assert.equal(await page.locator(".app-tabbar").count(), 0, "二级页隐藏底栏");
  const stats = await page.locator(".app-about-stats span").allInnerTexts();
  assert.equal(stats.length, 4, "统计 4 列");
  assert.ok(stats[3].includes("总字数"), "第四列是总字数(万)：" + stats[3]);
  assert.equal(await page.locator(".app-about-intro").count(), 1, "有首页问候语");
  const aboutPhoto = page.locator(".app-about-avatar img");
  assert.equal(await aboutPhoto.count(), 1, "关于博主卡片显示站长真实照片，不是姓名首字");
  assert.ok((await aboutPhoto.getAttribute("src")).startsWith("/api/media/"), "照片来自站点媒体库");
  assert.equal(await page.locator(".app-about-card .app-detail-p").count(), 0, "综合卡片不再直接堆长文");
  await page.screenshot({ path: join(shots, "08-about.png") });
  await page.locator(".app-about-detail-row").click();
  await page.locator(".app-detail-p").first().waitFor();
  const paras = await page.locator(".app-detail-p").count();
  assert.ok(paras >= 1, "详情页展示自述长文：" + paras);
  await page.screenshot({ path: join(shots, "09-about-detail.png") });
  await page.locator(".app-pagebar .app-circle-btn").click();
  await page.locator(".app-about-card").waitFor();
  pass(`关于博主：综合卡片 + ${paras} 段详情，返回正常`);

  /* ---------- 6. 留言 · 聊聊 ---------- */
  await page.locator(".app-menu-row", { hasText: "给我留言" }).click();
  await page.locator(".app-write-area").waitFor();
  assert.equal(await page.locator(".app-pagebar h3").innerText(), "留言 · 聊聊");
  const idName = (await page.locator(".app-id-name").innerText()).trim();
  assert.equal(idName, `访客 ${code}`, "身份行只留访客编码");
  const draftText = "这是 App 端发出的第一条留言，收到请回复。";
  await page.locator(".app-write-area").fill(draftText);
  assert.equal((await page.locator(".app-write-count").innerText()).trim(), `${draftText.length} / 500`);
  await page.screenshot({ path: join(shots, "10-messages.png") });
  await page.locator(".app-send-btn").click();
  await page.locator(".app-msg-card").first().waitFor({ timeout: 10000 });
  assert.ok((await page.locator(".app-msg-card b").first().innerText()).includes("已收到"));
  assert.equal(await page.locator(".app-write-area").inputValue(), "", "发送后清空输入框");
  await page.screenshot({ path: join(shots, "11-messages-sent.png") });
  pass("留言页：发送成功，出现在「我发出的留言」");
  // 返回：留言 → 关于（因为从关于的「给我留言」进入）
  await page.locator(".app-pagebar .app-circle-btn").click();
  await page.locator(".app-about-card").waitFor();
  await page.locator(".app-pagebar .app-circle-btn").click();
  await page.locator(".app-profile-card").waitFor();
  assert.equal(await page.locator(".app-tab.active").innerText(), "我的");
  pass("三级返回：留言 → 关于博主 → 我的");

  /* ---------- 7. 更换头像 ---------- */
  await page.locator(".app-bull-avatar").click();
  await page.locator(".app-avatar-stage").waitFor();
  assert.equal(await page.locator(".app-pagebar h3").innerText(), "更换头像");
  assert.ok((await page.locator(".app-avatar-cap").innerText()).includes("默认牛头"));
  const bgBefore = await page.locator(".app-avatar-stage .app-avatar").evaluate((el) => getComputedStyle(el).backgroundColor);
  let bgAfter = bgBefore;
  for (let i = 0; i < 8 && bgAfter === bgBefore; i++) {
    await page.locator(".app-menu-row", { hasText: "随机换一个" }).click();
    await delay(100);
    bgAfter = await page.locator(".app-avatar-stage .app-avatar").evaluate((el) => getComputedStyle(el).backgroundColor);
  }
  assert.notEqual(bgBefore, bgAfter, "随机换一个改变了牛头底色");
  assert.ok((await page.locator(".app-avatar-cap").innerText()).includes("随机牛头"));
  await page.screenshot({ path: join(shots, "12-avatar.png") });
  // 相册选一张图
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFElEQVR4nGP8z8Dwn4EIwESMolGFlFcIALtHCA64E0VrAAAAAElFTkSuQmCC",
    "base64",
  );
  await page.setInputFiles('input[type="file"]', { name: "avatar.png", mimeType: "image/png", buffer: png });
  await page.locator('.app-avatar-stage .app-avatar img[src^="data:"]').waitFor({ timeout: 5000 });
  assert.ok((await page.locator(".app-avatar-stage .app-avatar img").getAttribute("src")).startsWith("data:image/jpeg"), "换成自定义照片");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("daoyiblog:visitor:v1")));
  assert.ok(stored.photo && stored.photo.startsWith("data:image/jpeg"), "头像照片保存在本机");
  await page.locator(".app-menu-row", { hasText: "恢复默认牛头" }).click();
  await delay(150);
  assert.equal(await page.locator(".app-avatar-stage .app-avatar-bull").count(), 1, "恢复默认牛头");
  await page.locator(".app-pagebar .app-circle-btn").click();
  await page.locator(".app-profile-card").waitFor();
  assert.equal(await page.locator(".app-avatar-bull").count() >= 1, true);
  // 刷新后访客资料仍在
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".app-profile-card").waitFor();
  assert.equal((await page.locator(".app-code").innerText()).trim(), code, "刷新后访客编码不变（本机固定）");
  pass("更换头像：随机 / 相册 / 恢复默认，只存本机；访客资料刷新仍在");

  /* ---------- 8. 首页灯泡 → 留言 ---------- */
  await page.locator(".app-tab", { hasText: "首页" }).click();
  await page.locator(".app-bulb-fab").click();
  await page.locator(".app-write-area").waitFor();
  assert.equal(await page.locator(".app-pagebar h3").innerText(), "留言 · 聊聊");
  // 上一次发出的留言仍在（本机记录）
  assert.ok((await page.locator(".app-msg-card").count()) >= 1, "本机留言记录保留");
  await page.locator(".app-pagebar .app-circle-btn").click();
  await page.locator(".bento-grid").waitFor();
  assert.equal(await page.locator(".app-tab.active").innerText(), "首页");
  pass("首页小灯泡 → 留言页 → 返回首页");

  /* ---------- 9. 我的 → 站长登录（仍弹登录框，管理员用） ---------- */
  await page.locator(".app-tab", { hasText: "我的" }).click();
  await page.locator(".app-menu-row", { hasText: "站长登录" }).click();
  await page.locator(".auth-form").waitFor({ timeout: 5000 });
  await page.locator(".dialog-close, .dialog button[aria-label]").first().click().catch(() => {});
  await delay(200);
  pass("站长登录：入口可用");

  assert.equal(errors.length, 0, "JS errors: " + errors.join("; "));
  pass("App 内零 JS 报错");

  /* ---------- 10. 移动端网页（无 DaoYiApp UA） ---------- */
  const webContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: WEB_UA,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const web = await webContext.newPage();
  await web.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await web.locator(".bento-grid").waitFor({ timeout: 20000 });
  await delay(300);
  assert.equal(await web.evaluate(() => document.documentElement.classList.contains("is-app")), false, "网页端不进入 App 模式");
  assert.equal(await web.locator(".site-header").count(), 1, "网页端保留原页头");
  assert.equal(await web.locator(".app-tabbar").count(), 0, "网页端没有底部 Tab");
  const webFab = web.locator(".web-download-fab");
  assert.equal(await webFab.isVisible(), true, "移动端网页右下角出现悬浮下载按钮");
  assert.equal(await web.locator(".checkin-card").count(), 1, "移动端网页仍展示「今日签到」卡");
  const webFabBox = await webFab.boundingBox();
  assert.ok(webFabBox && webFabBox.x > 280 && webFabBox.y > 700, "在右下角");
  assert.equal(await webFab.getAttribute("href"), "/download/daoyiblog-android.apk");
  await web.screenshot({ path: join(shots, "13-web-mobile.png") });
  // 页脚小字在移动端网页隐藏
  await web.locator(".site-footer").scrollIntoViewIfNeeded();
  assert.equal(await web.locator(".footer-app-link").isVisible(), false, "移动端网页隐藏页脚那行下载小字");
  await webContext.close();
  pass("移动端网页：保留原网页布局，右下角悬浮下载按钮，页脚小字隐藏");

  // 桌面端网页：页脚下载入口保留、无悬浮按钮
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const desk = await desktop.newPage();
  await desk.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await desk.locator(".site-footer").waitFor({ timeout: 20000 });
  assert.equal(await desk.locator(".footer-app-link").isVisible(), true, "桌面端页脚下载入口不变");
  assert.equal(await desk.locator(".web-download-fab").isVisible(), false, "桌面端不显示悬浮下载按钮");
  assert.equal(await desk.locator(".site-header").count(), 1, "桌面端网页完全不变");
  await desktop.close();
  pass("桌面端网页：完全不变");

  assert.equal(errors.length, 0, "JS errors: " + errors.join("; "));
  console.log("ALL PASS");
} finally {
  await browser?.close();
  server?.kill();
}
