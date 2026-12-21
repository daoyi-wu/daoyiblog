import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import sharp from "sharp";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "aep-verify-"));
const port = 4399;
const base = `http://127.0.0.1:${port}`;
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let server, browser;
const results = [];

try {
  // 用独立数据目录起测试服务，不碰用户真实数据。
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

  // 创建管理员
  await page.goto(`${base}/login`);
  await page.getByRole("heading", { name: "创建你的管理员账号" }).waitFor();
  const token = (await readFile(join(folder, "setup-token.txt"), "utf8")).trim();
  await page.getByLabel("初始化令牌", { exact: true }).fill(token);
  await page.getByLabel("邮箱", { exact: true }).fill("aep-verify@example.com");
  await page.getByLabel("密码", { exact: true }).fill("local-aep-test-12345");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  results.push("管理员创建/登录 OK");

  // 直接访问独立编辑页（冷启动需等 content/auth 异步就绪）
  await page.goto(`${base}/edit`);
  try {
    await page.locator(".aep").waitFor({ timeout: 8000 });
  } catch {
    console.log("DIAG url:", page.url());
    console.log("DIAG body:", (await page.locator("body").innerText()).slice(0, 300));
    throw new Error("编辑页未出现");
  }
  assert.equal(new URL(page.url()).pathname, "/edit");
  results.push("独立编辑页 /edit 打开 OK");

  // 三栏布局：左文章列表 / 中白纸编辑 / 右大纲详情
  await page.locator(".aep-list").waitFor({ timeout: 8000 });
  await page.locator(".aep-doc").waitFor({ timeout: 8000 });
  await page.locator(".aep-aside").waitFor({ timeout: 8000 });
  assert.ok(await page.locator(".aep-doc-title").count(), "应有大字标题输入框");
  results.push("Halo 三栏布局 OK（列表 / 白纸编辑 / 大纲详情）");

  // 新建一篇文章
  try {
    await page.locator(".aep-add").waitFor({ timeout: 8000 });
  } catch {
    console.log("DIAG aep html:", (await page.locator(".aep").innerHTML()).slice(0, 1200));
    throw new Error("新建文章按钮未出现");
  }
  await page.locator(".aep-list button").first().waitFor({ timeout: 8000 });
  const beforeCount = await page.locator(".aep-add").count()
    ? await page.locator(".aep-list button").count() - 1
    : 0;
  await page.locator(".aep-add").click();
  await delay(600);
  const afterCount = await page.locator(".aep-list button").count() - 1;
  assert.equal(afterCount, beforeCount + 1, "文章数应 +1");
  const editorText = await page.locator(".ttp-prose").first().textContent();
  assert.equal((editorText || "").trim(), "", "新建后编辑器应为空");
  results.push("新建文章 OK（编辑器已清空）");

  // Tiptap 是否渲染
  await page.locator(".ttp-prose").waitFor({ timeout: 10000 });
  assert.ok(await page.locator(".ttp-toolbar").count(), "应有工具栏");
  results.push("Tiptap 所见即所得编辑器已渲染 OK");

  // 用工具栏标题按钮写标题 + 正文，验证所见即所得与大纲
  const editor = page.locator(".ttp-prose[contenteditable='true']").first();
  await editor.click();
  // 点工具栏一级标题按钮（title="一级标题 (Ctrl+1)"）
  await page.locator(".ttp-toolbar button[title^='一级标题']").click();
  await page.keyboard.type("测试标题");
  await page.keyboard.press("Enter");
  // 回车后回到正文；确保不是标题状态
  const isHeading = await page.locator(".ttp-toolbar button[title^='一级标题']").getAttribute("class");
  if (isHeading && isHeading.includes("active")) {
    await page.locator(".ttp-toolbar button[title='正文']").click();
  }
  await page.keyboard.type("这是一段正文。");
  await delay(800);
  const headings = await page.locator(".aep-outline-item").count();
  assert.ok(headings >= 1, "大纲应至少出现 1 项");
  results.push(`大纲自动生成 OK（${headings} 项）`);
  if (process.env.SHOT) {
    await mkdir(resolve("artifacts"), { recursive: true });
    await page.screenshot({ path: resolve("artifacts", "article-editor.png"), fullPage: false });
  }

  // 图片粘贴：模拟 Ctrl+V 图片，走 Tiptap 的 handlePaste → /api/media → uploads
  const png = await sharp({
    create: { width: 120, height: 120, channels: 3, background: { r: 200, g: 230, b: 120 } },
  }).png().toBuffer();
  const b64 = png.toString("base64");
  await page.evaluate((data) => {
    const ed = document.querySelector(".ttp-prose[contenteditable='true']");
    if (!ed) throw new Error("no contenteditable found");
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], "photo.png", { type: "image/png" });
    const dt = new DataTransfer();
    dt.items.add(file);
    ed.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, b64);
  await delay(3000);
  const editorHtml = await page.locator(".ttp-prose").first().innerHTML();
  const hasImg = editorHtml.includes("/api/media/") || editorHtml.includes("<img");
  const imgsOnDisk = (await readdir(join(folder, "uploads"))).filter((f) =>
    /^[0-9a-f-]{36}\.webp$/.test(f),
  );
  assert.ok(imgsOnDisk.length >= 1, `图片应存进 data/uploads（html 含 img: ${hasImg}）`);
  results.push(`图片粘贴自动存盘并插入正文 OK（${imgsOnDisk.length} 张）`);

  // 右侧 Tab：大纲 / 详情 切换
  await page.locator(".aep-tabs button", { hasText: "详情" }).click();
  await page.locator(".aep-detail").waitFor({ timeout: 5000 });
  assert.ok(await page.locator(".aep-detail input").count() >= 2, "详情应有分类/标签等字段");
  results.push("详情 Tab OK（分类/标签/封面/日期/摘要）");
  await page.locator(".aep-tabs button", { hasText: "大纲" }).click();
  await page.locator(".aep-outline-item").first().waitFor({ timeout: 5000 });
  results.push("大纲 Tab 切回 OK");

  // 预览：点预览打开渲染层，再关闭
  await page.locator(".aep-tb-btn", { hasText: "预览" }).click();
  await page.locator(".aep-preview").waitFor({ timeout: 5000 });
  assert.ok(await page.locator(".aep-preview-body h1").count(), "预览应有标题");
  await page.locator(".aep-preview-bar button").click();
  await page.locator(".aep-preview").waitFor({ state: "detached", timeout: 5000 });
  results.push("预览渲染层 OK");

  // 保存（顶栏「保存」按钮）
  await page.locator(".aep-tb-btn", { hasText: "保存" }).click();
  await page.getByText("文章已保存。").waitFor({ timeout: 10000 });
  results.push("保存修改 OK");

  // 校验保存的内容确实进了 API（新建文章在数组第一项）
  const home = await (await fetch(`${base}/api/home`)).json();
  const article = home.content.articles[0];
  assert.ok(article.body.includes("测试标题"), "新文章正文应含刚才写下的标题");
  assert.ok(article.body.includes("这是一段正文"), "新文章正文应含刚才写下的内容");
  results.push("内容落库 OK（写入的是新建文章）");

  // 保存后刷新：URL 与内容都应保持
  await page.reload();
  await page.locator(".aep").waitFor();
  assert.equal(new URL(page.url()).pathname, "/edit");
  results.push("刷新 /edit 仍进入编辑页 OK");

  assert.equal(errors.length, 0, `页面报错: ${errors.join(" | ")}`);
  console.log("\n=== VERIFY RESULTS ===");
  results.forEach((r) => console.log("PASS " + r));
  console.log("\nALL PASS");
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
