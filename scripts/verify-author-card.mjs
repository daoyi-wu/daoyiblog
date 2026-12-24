import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "author-card-verify-"));
const port = 4392;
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
  await page.getByLabel("邮箱", { exact: true }).fill("author-card@example.com");
  await page.getByLabel("密码", { exact: true }).fill("author-card-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  pass("管理员创建/登录 OK");

  // 在「个人资料与联系」编辑器配置职位、城市、4 个 tag
  await page.getByRole("button", { name: "编辑页面", exact: true }).click();
  await page.getByRole("button", { name: "编辑个人资料" }).click();
  await page.getByLabel("职位（文章页个人卡片）").fill("HRIS / 项目经理");
  await page.getByLabel(/城市（文章页个人卡片/).fill("上海");
  const tagInput = page.locator(".editor-tags-field input");
  for (const tag of ["FDE", "算法", "HR", "AI"]) {
    await tagInput.fill(tag);
    await tagInput.press("Enter");
  }
  await page.locator('[data-admin-action="save"]').click();
  await delay(600);
  const savedHome = await (await fetch(`${base}/api/home`)).json();
  assert.equal(savedHome.content.profile.role, "HRIS / 项目经理");
  assert.equal(savedHome.content.profile.city, "上海");
  assert.equal(savedHome.content.profile.tags.length, 4);
  pass("全文修改（个人资料与联系）可配置职位/城市/tag 并落库 OK");

  await page.goto(`${base}/articles`);
  await page.locator(".article-author-card").waitFor();
  await delay(300);

  const card = await page.locator(".article-author-card").evaluate((el) => {
    const tags = Array.from(el.querySelectorAll(".author-tag-row .author-tag")).map((t) => ({
      text: t.textContent.trim(),
      bg: getComputedStyle(t).backgroundColor,
    }));
    const stats = Array.from(el.querySelectorAll(".article-nav-stats > span")).map((s) => ({
      b: s.querySelector("b")?.textContent?.trim(),
      small: s.querySelector("small")?.textContent?.trim(),
      smallLines: s.querySelector("small")?.getClientRects().length,
    }));
    const statsStyle = getComputedStyle(el.querySelector(".article-nav-stats"));
    const roleEl = el.querySelector(".article-author-role");
    const roleStrong = roleEl?.querySelector("strong");
    const roleSpan = roleEl?.querySelector("span");
    const roleStyle = roleEl ? getComputedStyle(roleEl) : null;
    const rect = (s) => { const n = el.querySelector(s); if (!n) return null; const b = n.getBoundingClientRect(); return { y: Math.round(b.y), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
    return {
      height: Math.round(el.getBoundingClientRect().height),
      profileText: el.querySelector(".article-author-profile")?.textContent?.trim(),
      role: roleEl?.textContent?.trim() || "",
      roleName: roleStrong?.textContent?.trim() || "",
      roleCity: roleSpan?.textContent?.trim() || "",
      roleWeight: roleStrong ? getComputedStyle(roleStrong).fontWeight : null,
      roleColor: roleStrong ? getComputedStyle(roleStrong).color : null,
      rolePlainColor: roleSpan ? getComputedStyle(roleSpan).color : null,
      roleGap: roleStyle?.gap,
      gaps: {
        profileToRole: rect(".article-author-role").y - rect(".article-author-profile").bottom,
        roleToTags: rect(".article-author-tags").y - rect(".article-author-role").bottom,
        tagsToStats: rect(".article-nav-stats").y - rect(".article-author-tags").bottom,
      },
      tags, stats,
      statsBorderTop: statsStyle.borderTopWidth,
      statsBorderBottom: statsStyle.borderBottomWidth,
    };
  });
  assert.equal(card.roleName, "HRIS / 项目经理", "职位应单独显示");
  assert.equal(card.roleCity, "上海", "城市应单独显示");
  assert.ok(!card.role.includes("·"), "职位与城市之间不应有圆点");
  assert.equal(card.roleWeight, "600", "职位应加粗");
  assert.equal(card.roleColor, card.rolePlainColor, "职位颜色应与城市一致，不变色");
  assert.ok(parseFloat(card.roleGap) >= 12, `职位与城市之间应有约 3 字符空格，实际 ${card.roleGap}`);
  const gapVals = Object.values(card.gaps);
  assert.ok(Math.max(...gapVals) - Math.min(...gapVals) <= 3, `三行间距应基本均匀：${JSON.stringify(card.gaps)}`);
  assert.equal(card.tags.length, 4, "应展示 4 个 tag");
  assert.deepEqual(card.tags.map((t) => t.text), ["FDE", "算法", "HR", "AI"]);
  assert.equal(new Set(card.tags.map((t) => t.bg)).size, 4, "4 个 tag 底色应各不相同");
  assert.match(card.stats[3].b || "", /^\d+\.\d{2}$/, "第 4 项应为两位小数");
  assert.equal(card.stats[3].small, "总字数(万)");
  assert.equal(card.stats[3].smallLines, 1, "总字数(万) 应单行不换行");
  const expected = (
    savedHome.content.articles.reduce(
      (sum, a) => sum + `${a.title} ${a.summary} ${a.body}`.replace(/\s/g, "").length,
      0,
    ) / 10000
  ).toFixed(2);
  assert.equal(card.stats[3].b, expected, `总字数（万）应为 ${expected}`);
  assert.equal(card.statsBorderTop, "0px", "统计行上边框应取消");
  assert.equal(card.statsBorderBottom, "0px", "统计行下边框应取消");
  if (process.env.SHOT) {
    console.log("DIAG layout", JSON.stringify(await page.locator(".article-author-card").evaluate((el) => {
      const r = (s) => { const n = el.querySelector(s); if (!n) return null; const b = n.getBoundingClientRect(); return { y: Math.round(b.y), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
      return { card: r(".article-author-card"), profile: r(".article-author-profile"), role: r(".article-author-role"), tags: r(".article-author-tags"), stats: r(".article-nav-stats") };
    })));
    await page.locator(".article-author-card").screenshot({ path: "artifacts/author-card-tune.png" });
  }
  assert.ok(card.height <= 220, `卡片高度不应明显变大，实际 ${card.height}`);
  pass("个人卡片方案 A：职位·城市 / 4 色 tag / 总字数(万)单行 / 去灰线 / 尺寸不变 OK");

  // 侧栏条目去上边框 + 右侧数据卡片移除
  const side = await page.evaluate(() => {
    const recent = document.querySelector(".article-recent-item");
    const cat = document.querySelector(".article-category-item");
    return {
      recentBorder: recent ? getComputedStyle(recent).borderTopWidth : null,
      catBorder: cat ? getComputedStyle(cat).borderTopWidth : null,
      dataCard: document.querySelectorAll(".article-insight-stats").length,
      recentCount: document.querySelectorAll(".article-recent-item").length,
      catCount: document.querySelectorAll(".article-category-item").length,
    };
  });
  assert.equal(side.recentBorder, "0px", "最近文章条目上边框应取消");
  assert.equal(side.catBorder, "0px", "分类条目上边框应取消");
  assert.equal(side.dataCard, 0, "右侧数据卡片应移除");
  assert.ok(side.recentCount > 0 && side.catCount > 0, "侧栏条目仍保留");
  pass("侧栏两组条目去上边框 + 右侧数据卡片移除 OK");

  // 分类筛选与最近文章跳转仍可用
  const catBtn = page.locator(".article-category-item").nth(1);
  const catName = (await catBtn.locator("span, div, small").first().textContent())?.trim();
  await catBtn.click();
  await delay(150);
  assert.ok(await page.locator(".article-category-item.active").count(), "分类筛选应可用");
  await page.locator(".article-category-item").first().click();
  await delay(100);
  await page.locator(".article-recent-item").first().click();
  await page.locator(".article-reading").waitFor();
  pass("分类筛选与最近文章跳转仍可用 OK");

  // 3 套主题无横向溢出
  await page.goto(`${base}/articles`);
  await page.locator(".article-author-card").waitFor();
  for (const theme of ["default", "blush", "midnight"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await delay(80);
    assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${theme} 不应横向溢出`);
  }
  pass("3 套主题无横向溢出 OK");

  // 移动端无横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await delay(150);
  assert.ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), "移动端不应横向溢出");
  pass("移动端无横向溢出 OK");

  assert.deepEqual(errors, [], `页面报错：${errors.join("; ")}`);
  console.log("ALL PASS");
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
