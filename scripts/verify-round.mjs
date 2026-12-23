import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import sharp from "sharp";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "round-verify-"));
const port = 4398;
const base = `http://127.0.0.1:${port}`;
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let server, browser;
const results = [];
const pass = (text) => {
  results.push(text);
  console.log("PASS " + text);
};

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
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // 创建管理员
  await page.goto(`${base}/login`);
  await page.getByRole("heading", { name: "创建你的管理员账号" }).waitFor();
  const token = (await readFile(join(folder, "setup-token.txt"), "utf8")).trim();
  await page.getByLabel("初始化令牌", { exact: true }).fill(token);
  await page.getByLabel("邮箱", { exact: true }).fill("round-verify@example.com");
  await page.getByLabel("密码", { exact: true }).fill("round-verify-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  pass("管理员创建/登录 OK");

  // 造测试数据：封面、附件、长目录、代码块、单元格居中、关键词
  const png = await sharp({
    create: { width: 800, height: 300, channels: 3, background: { r: 180, g: 210, b: 120 } },
  }).png().toBuffer();
  const created = await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], "cover.png", { type: "image/png" });
    const upload = async (kind, name) => {
      const data = new FormData();
      data.append("file", new File([bytes], name, { type: "image/png" }), name);
      const r = await fetch(`/api/media?kind=${kind}`, { method: "POST", body: data });
      if (!r.ok) throw new Error(`upload ${kind} failed: ${r.status}`);
      return r.json();
    };
    const cover = await upload("image", "cover.png");
    const attach = await upload("attachment", "sample-notes.txt");
    const home = await (await fetch("/api/home")).json();
    const headings = Array.from({ length: 18 }, (_, i) => `## 测试小节 ${i + 1}\n\n小爪测试关键词出现在第 ${i + 1} 段。`).join("\n\n");
    const body = [
      "# 开篇标题",
      "",
      "小爪测试关键词，用于篇内检索验证。",
      "",
      headings,
      "",
      "```python",
      "def add(a, b):",
      "    # 注释",
      "    return a + b",
      "```",
      "",
      '| <div style="text-align:center">表头居中</div> | 表头普通 |',
      "| --- | --- |",
      '| <div style="text-align:center">内容居中</div> | 内容普通 |',
      "",
      "尾部小爪测试关键词。",
    ].join("\n");
    const article = {
      id: "round-verify-article",
      title: "阅读页综合验证文章",
      summary: "用于验证本轮十项改动的测试文章",
      body,
      date: new Date().toISOString(),
      coverId: cover.id,
      url: "",
      author: "道一",
      category: "技术",
      tags: ["验证"],
      attachments: [{ id: attach.id, name: "sample-notes.txt", size: bytes.length, mime: "text/plain" }],
    };
    const put = await fetch("/api/home", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: home.revision, content: { ...home.content, articles: [article, ...home.content.articles] } }),
    });
    if (!put.ok) throw new Error(`save home failed: ${put.status} ${await put.text()}`);
  }, png.toString("base64"));
  pass("测试数据（封面/附件/长目录/代码/表格）创建 OK");

  // 打开文章阅读页
  await page.goto(`${base}/articles?item=round-verify-article`);
  await page.locator(".article-reading").waitFor({ timeout: 10000 });
  await delay(400);

  // 8：返回行冻结 + 透明无底色（后续迭代去掉磨砂底，保留冻结与功能）
  const toolbarBox = await page.locator(".reading-toolbar-frozen").boundingBox();
  assert.ok(toolbarBox, "冻结返回行应存在");
  assert.ok(Math.abs(toolbarBox.y - 68) <= 2, `冻结行应在 header 下方，实际 y=${toolbarBox.y}`);
  await page.locator("#main").evaluate((el) => { el.scrollTop = 900; });
  await delay(300);
  const toolbarAfter = await page.locator(".reading-toolbar-frozen").boundingBox();
  assert.ok(toolbarAfter && Math.abs(toolbarAfter.y - 68) <= 2, "滚动后返回行仍应冻结");
  const barStyle = await page.locator(".reading-toolbar-frozen").evaluate((el) => {
    const s = getComputedStyle(el);
    return { backdrop: s.backdropFilter, bg: s.backgroundColor, border: s.borderBottomWidth };
  });
  assert.equal(barStyle.backdrop, "none", "冻结行应无模糊");
  assert.match(barStyle.bg, /rgba\(0, 0, 0, 0\)|transparent/);
  assert.equal(barStyle.border, "0px");
  await page.locator("#main").evaluate((el) => { el.scrollTop = 0; });
  await delay(300);
  pass("需求 8 返回行冻结 + 透明无底色 OK");

  // 12：目录顶部、封面顶部、附件顶部齐平
  const tocBox = await page.locator(".article-toc").boundingBox();
  const coverBox = await page.locator(".reading-cover").boundingBox();
  const attachBox = await page.locator(".article-attachments").boundingBox();
  assert.ok(tocBox && coverBox && attachBox, "三处元素都应存在");
  assert.ok(tocBox && coverBox && attachBox, "三处元素都应存在");
  assert.ok(Math.abs(tocBox.y - coverBox.y) <= 3, `目录顶部 ${tocBox.y} 与封面顶部 ${coverBox.y} 不齐平`);
  assert.ok(Math.abs(attachBox.y - coverBox.y) <= 3, `附件顶部 ${attachBox.y} 与封面顶部 ${coverBox.y} 不齐平`);
  pass(`需求 12 三者顶部齐平 OK（y=${coverBox.y.toFixed(1)}）`);

  // 三栏间距：目录/附件与中间正文之间留出呼吸距离
  const leftGap = coverBox.x - (tocBox.x + tocBox.width);
  const rightGap = attachBox.x - (coverBox.x + coverBox.width);
  assert.ok(leftGap >= 36 && rightGap >= 36, `三栏间距应 ≥36px，实际 ${leftGap.toFixed(1)} / ${rightGap.toFixed(1)}`);
  pass(`三栏间距 OK（左 ${leftGap.toFixed(0)}px / 右 ${rightGap.toFixed(0)}px）`);

  // 导出/引流提示词按钮仅管理员登录可见，访客阅读页不显示
  const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guestPage = await guestCtx.newPage();
  await guestPage.goto(`${base}/articles?item=round-verify-article`);
  await guestPage.locator(".article-reading").waitFor({ timeout: 10000 });
  assert.equal(await guestPage.getByRole("button", { name: "导出 .md" }).count(), 0, "访客不应看到导出按钮");
  assert.equal(await guestPage.getByRole("button", { name: "引流提示词" }).count(), 0, "访客不应看到引流提示词按钮");
  assert.ok(await page.getByRole("button", { name: "导出 .md" }).count(), "管理员应看到导出按钮");
  await guestCtx.close();
  pass("导出/提示词按钮仅管理员可见 OK");

  // 6：目录底边不越过页脚分栏线
  const footerBox = await page.locator(".site-footer").boundingBox();
  assert.ok(tocBox.y + tocBox.height <= footerBox.y - 15, `目录底边 ${tocBox.y + tocBox.height} 越过页脚分栏线 ${footerBox.y}`);
  pass(`需求 6 目录底边在页脚分栏线之上 OK（底边 ${(tocBox.y + tocBox.height).toFixed(1)} < ${footerBox.y.toFixed(1)}）`);

  // 7：淡化样式
  const tocStyle = await page.locator(".article-toc").evaluate((el) => {
    const s = getComputedStyle(el);
    return { border: s.borderTopWidth, background: s.backgroundColor };
  });
  assert.equal(tocStyle.border, "0px", "目录不应有边框");
  assert.match(tocStyle.background, /transparent|rgba\(0, 0, 0, 0\)/, "目录不应有底色");
  assert.ok(await page.locator(".article-attachments").isVisible(), "无附件区不能隐藏（本例有附件）");
  pass("需求 7 两侧辅助区淡化 OK");

  // 11：正文加宽
  const docBox = await page.locator(".reading-view").boundingBox();
  assert.ok(docBox.width >= 800, `正文宽度应明显宽于 720px，实际 ${docBox.width}`);
  pass(`需求 11 正文加宽 OK（${docBox.width.toFixed(0)}px）`);

  // 1 阅读页：代码高亮与语言标签
  const codeHtml = await page.locator(".code-block").first().innerHTML();
  assert.match(codeHtml, /class="code-lang">python</);
  assert.match(codeHtml, /hljs-keyword|hljs-comment/);
  pass("需求 1 阅读页代码语言标签 + 语法高亮 OK");

  // 4 阅读页：表头单格居中
  const thAligns = await page.locator(".article-reading thead th").evaluateAll((els) =>
    els.map((el) => el.style.textAlign || ""),
  );
  assert.deepEqual(thAligns, ["center", ""], `表头居中应只影响第一格，实际 ${JSON.stringify(thAligns)}`);
  pass("需求 4 表头单格居中 OK");

  // 5：篇内检索
  await page.locator('button[aria-label="打开搜索"]').click();
  await page.locator('.header-search input').fill("小爪测试关键词");
  await page.locator('.header-search button[type="submit"]').click();
  await delay(300);
  assert.equal(new URL(page.url()).search, "?item=round-verify-article", "篇内检索不应改变路由");
  const hitCount = await page.locator("mark.article-search-hit").count();
  assert.ok(hitCount >= 3, `篇内应高亮多处命中，实际 ${hitCount}`);
  const hitsLabel = await page.locator(".header-search-hits small").textContent();
  assert.ok(hitsLabel && hitsLabel.startsWith("1/"), `应显示命中计数，实际 ${hitsLabel}`);
  pass(`需求 5 篇内检索 OK（${hitCount} 处命中，${hitsLabel}）`);
  await page.keyboard.press("Escape");

  // 9：导出 .md + 引流提示词
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出 .md" }).click(),
  ]);
  const stream = await download.createReadStream();
  let md = "";
  for await (const chunk of stream) md += chunk.toString();
  assert.ok(md.startsWith("# 阅读页综合验证文章"), "导出应以标题开头");
  assert.ok(md.includes("小爪测试关键词"), "导出应含正文");
  assert.ok(md.includes("```python"), "导出应含代码块语言标记");
  pass("需求 9 导出标准 Markdown OK");

  await page.getByRole("button", { name: "引流提示词" }).click();
  await delay(200);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(clip.includes("小红书图文提示词") && clip.includes("公众号提示词"), "提示词应覆盖小红书与公众号");
  assert.ok(clip.includes("小爪测试关键词"), "提示词应附文章正文");
  pass("需求 9 一条引流提示词复制 OK");

  // 宽度与主题矩阵：1280/1920 不重叠、3 套主题可读
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await delay(200);
    const [cBox, aBox] = await Promise.all([
      page.locator(".reading-view").boundingBox(),
      page.locator(".article-attachments").boundingBox(),
    ]);
    assert.ok(cBox && aBox && cBox.x + cBox.width <= aBox.x, `${width}px 下正文与附件区重叠`);
    assert.ok(cBox.width >= 720, `${width}px 下正文宽度 ${cBox.width} 不应低于改版前 720px`);
    pass(`需求 11/12 ${width}px 布局不重叠 OK（正文 ${cBox.width.toFixed(0)}px）`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ["fresh", "blush", "midnight"]) {
    await page.evaluate((name) => {
      document.documentElement.dataset.theme = name;
    }, theme);
    await delay(100);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    assert.equal(overflow, false, `${theme} 主题横向溢出`);
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "fresh";
  });
  pass("3 套主题无横向溢出 OK");

  // 回归：非文章栏目不应串出文章归档列表（移动端相册/项目/收集）
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/photos", "/projects", "/collections"]) {
    await page.goto(`${base}${path}`);
    await page.locator(".section-content").waitFor({ timeout: 10000 });
    assert.equal(
      await page.locator(".article-archive-card").count(),
      0,
      `${path} 不应出现文章卡片`,
    );
    if (path === "/photos") {
      assert.ok(
        (await page.locator(".section-count").textContent())?.includes("张照片"),
        "相册页应显示照片计数",
      );
    }
  }
  pass("非文章栏目不串文章列表（相册/项目/收集）OK");
  await page.setViewportSize({ width: 1440, height: 900 });

  // 截图：桌面阅读页
  await mkdir(resolve("artifacts"), { recursive: true });
  await page.screenshot({ path: resolve("artifacts/round-reading-desktop.png"), fullPage: false });

  // 编辑页：1 代码块右上角语言入口 + 4 单元格居中
  await page.goto(`${base}/edit?article=round-verify-article`);
  await page.locator(".aep").waitFor({ timeout: 10000 });
  await page.locator(".ttp-code-lang-btn").first().waitFor({ timeout: 10000 });
  assert.equal((await page.locator(".ttp-code-lang-btn").first().textContent())?.trim(), "python");
  assert.ok(await page.locator(".ttp-code-block .hljs-keyword").count(), "编辑器内应有语法高亮");
  await page.locator(".ttp-code-lang-btn").first().click();
  await page.locator(".ttp-code-lang-pop").first().waitFor({ state: "visible", timeout: 8000 });
  assert.ok(await page.locator(".ttp-code-lang-options button").count() >= 20, "应有多种语言下拉");
  await page.locator(".ttp-code-lang-pop input").first().fill("javascript");
  await page.locator(".ttp-code-lang-pop input").first().press("Enter");
  await delay(300);
  assert.equal((await page.locator(".ttp-code-lang-btn").first().textContent())?.trim(), "javascript");
  await page.screenshot({ path: resolve("artifacts/round-editor-code.png"), fullPage: false });
  pass("需求 1 编辑页代码块右上角语言（下拉 + 直接输入）+ 高亮 OK");
  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  await page.goto(`${base}/articles?item=round-verify-article`);
  await page.locator(".code-lang").first().waitFor({ timeout: 8000 });
  assert.equal((await page.locator(".code-lang").first().textContent())?.trim(), "javascript");
  pass("需求 1 语言修改贯通到阅读页 OK");

  // 编辑器表格单元格居中往返
  await page.goto(`${base}/edit?article=round-verify-article`);
  await page.locator(".aep").waitFor({ timeout: 10000 });
  const headerCell = page.locator(".ttp-prose table th").first();
  await headerCell.click();
  await page.locator('.ttp-toolbar button[title="居中"]').click();
  await delay(300);
  const cellStyle = await headerCell.getAttribute("style");
  assert.match(cellStyle || "", /text-align:\s*center/);
  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  await page.goto(`${base}/articles?item=round-verify-article`);
  await page.locator(".article-reading thead th").first().waitFor({ timeout: 8000 });
  const thAfterSave = await page.locator(".article-reading thead th").evaluateAll((els) =>
    els.map((el) => el.style.textAlign || ""),
  );
  assert.deepEqual(thAfterSave, ["center", ""], `保存后表头居中应保持单格，实际 ${JSON.stringify(thAfterSave)}`);
  pass("需求 4 编辑器单元格居中往返保存 OK");

  // 10：移动端单按钮下载
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator(".article-reading").waitFor({ timeout: 10000 });
  const inlineBtn = page.locator(".article-inline-download-btn");
  await inlineBtn.waitFor({ state: "visible", timeout: 8000 });
  const extrasBox = await page.locator(".article-comments").boundingBox();
  const inlineBox = await inlineBtn.boundingBox();
  assert.ok(inlineBox && extrasBox && inlineBox.y < extrasBox.y, "移动端下载按钮应在评论上方");
  await inlineBtn.click();
  await page.locator(".article-inline-download-list a").first().waitFor({ state: "visible" });
  await page.screenshot({ path: resolve("artifacts/round-reading-mobile.png"), fullPage: false });
  pass("需求 10 移动端单个下载按钮展开 OK");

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
