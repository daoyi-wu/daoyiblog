import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "table-title-verify-"));
const port = 4397;
const base = `http://127.0.0.1:${port}`;
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let server, browser;
const results = [];
const pass = (text) => {
  results.push(text);
  console.log("PASS " + text);
};

const smallTable =
  '| 短列 | 中间列 | 长内容列 |\n| --- | --- | --- |\n| A | B | 这是一段比较长的内容用于验证换行 |\n| C | D | 第二行内容 |';
const wideHeader = Array.from({ length: 12 }, (_, i) => `列${i + 1}`).join(" | ");
const wideSep = Array.from({ length: 12 }, () => "---").join(" | ");
const wideRow = Array.from({ length: 12 }, (_, i) => `值${i + 1}`).join(" | ");
const wideTable = `| ${wideHeader} |\n| ${wideSep} |\n| ${wideRow} |`;

try {
  server = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: root,
    env: { ...process.env, DATA_DIR: folder, PORT: String(port), APP_URL: base },
    stdio: "pipe",
  });
  for (let n = 0; n < 80; n++) {
    try {
      const r = await fetch(`${base}/api/home`);
      if (r.ok) break;
    } catch {}
    await delay(150);
  }

  browser = await chromium.launch({ headless: true, executablePath: edge });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${base}/login`);
  await page.getByRole("heading", { name: "创建你的管理员账号" }).waitFor();
  const token = (await readFile(join(folder, "setup-token.txt"), "utf8")).trim();
  await page.getByLabel("初始化令牌", { exact: true }).fill(token);
  await page.getByLabel("邮箱", { exact: true }).fill("table-title@example.com");
  await page.getByLabel("密码", { exact: true }).fill("table-title-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  pass("管理员创建/登录 OK");

  const body = ["# 开篇", "", smallTable, "", wideTable, "", "结尾正文"].join("\n");
  await page.evaluate(async (contentBody) => {
    const home = await (await fetch("/api/home")).json();
    const article = {
      id: "table-title-article",
      title: "表格列宽与六层标题验证",
      summary: "验证",
      body: contentBody,
      date: new Date().toISOString(),
      coverId: null,
      url: "",
      author: "",
      category: "",
      tags: [],
      attachments: [],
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
  pass("测试数据（小表格 + 12 列表格）创建 OK");

  // ===== 表格列宽 =====
  await page.goto(`${base}/edit?article=table-title-article`);
  await page.locator(".ttp-prose table").first().waitFor({ timeout: 10000 });
  // 悬停列边界时手柄出现（prosemirror-tables 按 activeHandle 动态渲染）
  const firstTable = page.locator(".ttp-prose table").first();
  const firstHeader = firstTable.locator("th").first();
  const beforeBox = await firstHeader.boundingBox();
  const startX = beforeBox.x + beforeBox.width - 2;
  const startY = beforeBox.y + beforeBox.height / 2;
  await page.mouse.move(startX, startY);
  await delay(200);
  const handles = await page.locator(".ttp-prose .column-resize-handle").count();
  assert.ok(handles >= 1, `悬停列边界应出现拖拽手柄，实际 ${handles}`);
  pass(`编辑页列宽拖拽手柄已渲染 OK（${handles} 个）`);

  // 12 列表格在编辑页应可横向滚动
  const wideWrapper = page.locator(".ttp-prose .tableWrapper").nth(1);
  const wideScroll = await wideWrapper.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    overflowX: getComputedStyle(el).overflowX,
  }));
  assert.equal(wideScroll.overflowX, "auto", "编辑页表格容器应 overflow-x:auto");
  assert.ok(wideScroll.scrollWidth > wideScroll.clientWidth, "12 列表格在编辑页应可横向滚动");
  pass(`编辑页 12 列表格可横向滚动 OK（${wideScroll.clientWidth} < ${wideScroll.scrollWidth}）`);

  // 鼠标拖拽第一列边界
  await page.mouse.down();
  await page.mouse.move(startX + 90, startY, { steps: 12 });
  await page.mouse.up();
  await delay(400);
  const afterBox = await firstHeader.boundingBox();
  assert.ok(
    afterBox.width > beforeBox.width + 40,
    `拖拽后第一列应变宽：${beforeBox.width} -> ${afterBox.width}`,
  );
  pass(`编辑页鼠标拖拽列宽 OK（${beforeBox.width.toFixed(0)}px -> ${afterBox.width.toFixed(0)}px）`);

  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  const savedHome = await (await fetch(`${base}/api/home`)).json();
  const savedBody = savedHome.content.articles[0].body;
  assert.match(savedBody, /width:\d+px/, "拖拽后的列宽应写进 Markdown 表头");
  pass("拖拽列宽已写入 Markdown OK");

  // 编辑页刷新后列宽仍保持，重置列宽可恢复自动布局
  await page.reload();
  await page.locator(".ttp-prose table").first().waitFor({ timeout: 10000 });
  const afterReloadBox = await page.locator(".ttp-prose table").first().locator("th").first().boundingBox();
  assert.ok(Math.abs(afterReloadBox.width - afterBox.width) <= 4, "刷新后列宽应保持");
  pass("编辑页刷新后列宽保持 OK");

  await page.locator(".ttp-prose table").first().locator("th").first().click();
  await page.locator('button[title^="重置列宽"]').click();
  await delay(300);
  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  const resetHome = await (await fetch(`${base}/api/home`)).json();
  assert.doesNotMatch(resetHome.content.articles[0].body.split(wideTable)[0], /width:\d+px/, "重置后小表格列宽应清掉");
  pass("重置列宽恢复自动布局 OK");

  // 阅读页：把列宽写回正文后验证等比铺满与最小宽兜底
  await page.evaluate(async () => {
    const home = await (await fetch("/api/home")).json();
    const article = home.content.articles[0];
    const withWidth = article.body.replace(
      /^\|.*短列.*中间列.*长内容列.*\|$/m,
      '| <div style="width:100px">短列</div> | <div style="width:220px">中间列</div> | <div style="width:420px">长内容列</div> |',
    );
    if (withWidth === article.body) throw new Error("表头替换失败: " + article.body.slice(0, 300));
    const put = await fetch("/api/home", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        revision: home.revision,
        content: {
          ...home.content,
          articles: [{ ...article, body: withWidth }, ...home.content.articles.slice(1)],
        },
      }),
    });
    if (!put.ok) throw new Error(`save home failed: ${put.status}`);
  });
  await page.goto(`${base}/articles?item=table-title-article`);
  await page.locator(".article-reading table").first().waitFor({ timeout: 10000 });
  const readTable = await page.locator(".article-reading table").first().evaluate((el) => {
    const cols = Array.from(el.querySelectorAll("colgroup col")).map((c) => c.style.width);
    return { style: el.getAttribute("style"), cols, width: el.getBoundingClientRect().width };
  });
  assert.equal(readTable.cols.length, 3);
  assert.match(readTable.style || "", /min-width:740px/); // 100+220+420
  assert.equal(readTable.cols[0], "13.51%"); // 100/740
  assert.equal(readTable.cols[1], "29.73%");
  assert.equal(readTable.cols[2], "56.76%");
  const proseWidth = await page.locator(".article-reading .prose").first().evaluate((el) => el.clientWidth);
  assert.ok(Math.abs(readTable.width - proseWidth) <= 2, `阅读页小表格应铺满正文（${readTable.width} vs ${proseWidth}）`);
  pass(`阅读页小表格等比铺满 OK（min-width:740px，列宽 ${readTable.cols.join(" / ")}）`);

  const readWide = await page.locator(".article-reading .table-wrap").nth(1).evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    tableStyle: el.querySelector("table")?.getAttribute("style"),
  }));
  assert.match(readWide.tableStyle || "", /min-width:960px/); // 12 × 80
  assert.ok(readWide.scrollWidth > readWide.clientWidth, "阅读页 12 列表格应可横向滚动");
  pass(`阅读页 12 列表格最小列宽兜底 + 横向滚动 OK（min-width:960px）`);

  // ===== 标题 1-6 级 =====
  await page.goto(`${base}/edit?article=table-title-article`);
  await page.locator(".ttp-prose").waitFor({ timeout: 10000 });
  for (const level of [1, 2, 3, 4, 5, 6]) {
    const names = ["一", "二", "三", "四", "五", "六"];
    assert.ok(
      await page.locator(`.ttp-toolbar button[title^="${names[level - 1]}级标题"]`).count(),
      `工具栏应有 ${level} 级标题按钮`,
    );
  }
  pass("编辑器工具栏 H1–H6 六个按钮齐全 OK");

  const editor = page.locator(".ttp-prose[contenteditable='true']").first();
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.locator('.ttp-toolbar button[title^="六级标题"]').click();
  await page.keyboard.type("六级标题测试");
  await delay(300);
  assert.ok(await page.locator(".ttp-prose h6").count(), "正文应出现 h6");
  assert.ok(await page.locator(".aep-outline-item.level-6").count(), "大纲应出现 level-6 项");
  pass("六级标题按钮 + 大纲 level-6 OK");

  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+Alt+4");
  await page.keyboard.type("四级快捷键测试");
  await delay(300);
  assert.ok(await page.locator(".ttp-prose h4").count(), "Ctrl+Alt+4 应切换为 h4");
  pass("Ctrl+Alt+4 快捷键切换四级标题 OK");

  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  await page.goto(`${base}/articles?item=table-title-article`);
  await page.locator(".article-reading h6").waitFor({ timeout: 10000 });
  assert.ok(await page.locator(".article-toc a.level-6").count(), "阅读页目录应出现 level-6 项");
  assert.ok(await page.locator(".article-reading h4").count(), "阅读页正文应出现 h4");
  pass("阅读页 h4/h6 正文与目录同步 OK");

  await mkdir(resolve("artifacts"), { recursive: true });
  if (process.env.SHOT) {
    await page.screenshot({ path: resolve("artifacts/table-title-reading.png"), fullPage: false });
  }

  assert.equal(errors.length, 0, `页面报错: ${errors.join(" | ")}`);
  console.log("\n=== ALL PASS ===");
} catch (error) {
  console.error("FAIL", error);
  console.log("partial results:", results);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    await exited;
  }
}
