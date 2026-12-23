import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "final4-verify-"));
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
  await page.getByLabel("邮箱", { exact: true }).fill("final4@example.com");
  await page.getByLabel("密码", { exact: true }).fill("final4-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  pass("管理员创建/登录 OK");

  const body = [
    "# 一、公式与链接验证",
    "",
    "## （一）、行内公式",
    "",
    "行内公式 $a+b=c$ 与 $E=mc^2$ 混在正文里。",
    "",
    "## （二）、独立公式",
    "",
    "$$ a+b=c $$",
    "",
    "$$",
    "\\frac{1}{2} + \\sqrt{x} = y",
    "$$",
    "",
    "代码块里的 `$100$` 不该被当成公式。",
    "",
    "\\[MagPie\\]([http://usemagpie.ai)](http://usemagpie.ai)就是负责。",
  ].join("\n");
  await page.evaluate(async (contentBody) => {
    const home = await (await fetch("/api/home")).json();
    const article = {
      id: "final4-article",
      title: "公式与旧链接验证",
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
  pass("测试数据创建 OK");

  // 阅读页
  await page.goto(`${base}/articles?item=final4-article`);
  await page.locator(".article-reading").waitFor({ timeout: 10000 });

  // 1 冻结行透明、功能保留
  const bar = await page.locator(".reading-toolbar-frozen").evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      position: s.position,
      bg: s.backgroundColor,
      backdrop: s.backdropFilter,
      borderBottom: s.borderBottomWidth,
      y: el.getBoundingClientRect().y,
    };
  });
  assert.equal(bar.position, "fixed");
  assert.match(bar.bg, /rgba\(0, 0, 0, 0\)|transparent/);
  assert.equal(bar.backdrop, "none");
  assert.equal(bar.borderBottom, "0px");
  assert.equal(await page.getByRole("button", { name: "导出 .md" }).count(), 1);
  assert.ok(await page.locator(".reading-toolbar-frozen .back-link").count(), "返回按钮应保留");
  await page.locator("#main").evaluate((el) => { el.scrollTop = 500; });
  await delay(200);
  assert.equal(
    Math.round((await page.locator(".reading-toolbar-frozen").boundingBox()).y),
    68,
    "滚动后返回行仍应冻结",
  );
  await page.locator("#main").evaluate((el) => { el.scrollTop = 0; });
  pass("冻结行透明无底色/模糊/底线，冻结与功能保留 OK");

  // 2 目录无「N 节」统计值
  const tocHead = (await page.locator(".article-toc-head").textContent())?.trim();
  assert.equal(tocHead, "目录", `目录头应只有「目录」，实际 ${tocHead}`);
  assert.ok(await page.locator(".article-toc a").count() >= 3, "目录条目应保留");
  pass("目录去统计值、条目保留 OK");

  // 4 阅读页公式
  const inlineCount = await page.locator(".article-reading .prose .math-inline .katex").count();
  const blockCount = await page.locator(".article-reading .prose .math-block .katex-display").count();
  assert.equal(inlineCount, 2, "应有 2 处行内公式");
  assert.equal(blockCount, 2, "应有 2 处独立行公式");
  const blockStyle = await page.locator(".article-reading .math-block").first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, border: s.borderTopWidth, color: s.color };
  });
  assert.equal(blockStyle.border, "0px", "阅读页公式块不应有显眼边框");
  const proseColor = await page.locator(".article-reading .prose").first().evaluate((el) => getComputedStyle(el).color);
  assert.equal(blockStyle.color, proseColor, "公式颜色应延续正文色");
  const codeText = await page.locator(".article-reading .prose :not(pre) > code").first().textContent();
  assert.equal(codeText, "$100$", "代码块/行内代码里的 $ 应保留原文");
  pass(`阅读页公式渲染 OK（行内 ${inlineCount} / 独立 ${blockCount}，延续正文配色）`);

  // 3 阅读页坏格式链接
  const link = page.locator('.article-reading .prose a[href="http://usemagpie.ai"]').first();
  assert.equal((await link.textContent())?.trim(), "MagPie");
  pass("阅读页旧坏格式链接正常 OK");

  // 编辑页
  await page.goto(`${base}/edit?article=final4-article`);
  await page.locator(".ttp-prose").waitFor({ timeout: 10000 });
  const editInline = await page.locator('.ttp-prose .tiptap-mathematics-render[data-type="inline-math"] .katex').count();
  const editBlock = await page.locator('.ttp-prose .tiptap-mathematics-render[data-type="block-math"] .katex').count();
  assert.equal(editInline, 2, "编辑页行内公式应所见即所得渲染");
  assert.equal(editBlock, 2, "编辑页独立公式应所见即所得渲染");
  assert.equal(
    await page.locator('.ttp-prose a[href="http://usemagpie.ai"]').count(),
    1,
    "编辑页旧坏格式链接应显示为可点击链接",
  );
  const editText = await page.locator(".ttp-prose").innerText();
  assert.doesNotMatch(editText, /\[MagPie\]/, "编辑页不应显示 [MagPie] 原文");
  assert.doesNotMatch(editText, /\$a\+b=c\$/, "编辑页不应显示裸 $a+b=c$ 源码");
  pass("编辑页公式所见即所得 + 旧坏链接正常显示 OK");

  // 工具栏公式按钮 + 保存往返
  assert.equal(await page.locator('button[title^="插入行内公式"]').count(), 1);
  assert.equal(await page.locator('button[title^="插入独立行公式"]').count(), 1);
  const editor = page.locator(".ttp-prose[contenteditable='true']").first();
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  page.once("dialog", (dialog) => dialog.accept("x^2 + y^2 = z^2"));
  await page.locator('button[title^="插入独立行公式"]').click();
  await delay(300);
  assert.equal(
    await page.locator('.ttp-prose .tiptap-mathematics-render[data-type="block-math"] .katex').count(),
    3,
    "工具栏插入独立公式应生效",
  );
  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  const saved = await (await fetch(`${base}/api/home`)).json();
  const savedBody = saved.content.articles[0].body;
  assert.match(savedBody, /\$a\+b=c\$/, "行内公式应保存为标准 $...$");
  assert.match(savedBody, /\$\$[\s\S]*?x\^2 \+ y\^2 = z\^2[\s\S]*?\$\$/, "独立公式应保存为标准 $$...$$");
  assert.match(savedBody, /\[MagPie\]\(http:\/\/usemagpie\.ai\)/, "坏链接应写回标准 Markdown");
  assert.doesNotMatch(savedBody, /\\\[MagPie\\\]/, "坏格式不应残留");
  pass("公式/坏链接保存往返与标准 Markdown 写回 OK");

  // 3 套主题
  await page.goto(`${base}/articles?item=final4-article`);
  await page.locator(".article-reading .math-block").first().waitFor({ timeout: 10000 });
  for (const theme of ["fresh", "blush", "midnight"]) {
    await page.evaluate((name) => {
      document.documentElement.dataset.theme = name;
    }, theme);
    await delay(80);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    assert.equal(overflow, false, `${theme} 主题横向溢出`);
  }
  if (process.env.SHOT) {
    await mkdir(resolve("artifacts"), { recursive: true });
    await page.evaluate(() => { document.documentElement.dataset.theme = "fresh"; });
    await page.screenshot({ path: resolve("artifacts/final4-reading.png"), fullPage: false });
  }
  pass("3 套主题无横向溢出 OK");

  assert.equal(errors.length, 0, `页面报错: ${errors.join(" | ")}`);
  console.log("\n=== ALL PASS ===");
} catch (error) {
  console.error("FAIL", error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    await exited;
  }
}
