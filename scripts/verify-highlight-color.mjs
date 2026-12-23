import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "hl-color-verify-"));
const port = 4396;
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
  await page.getByLabel("邮箱", { exact: true }).fill("hl-color@example.com");
  await page.getByLabel("密码", { exact: true }).fill("hl-color-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();
  pass("管理员创建/登录 OK");

  const body = [
    "# 样式验证",
    "",
    "这是普通高亮 ==黄底黑字== 和加粗高亮 ==**同时加粗**== 的正文。",
    "",
    "行内代码 `npm run build` 也要与阅读页一致。",
    "",
    "这一段文字用来测试字体颜色。",
  ].join("\n");
  await page.evaluate(async (contentBody) => {
    const home = await (await fetch("/api/home")).json();
    const article = {
      id: "hl-color-article",
      title: "高亮色板与拼写检查验证",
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

  // 阅读页高亮样式
  await page.goto(`${base}/articles?item=hl-color-article`);
  await page.locator(".article-reading .prose mark").first().waitFor({ timeout: 10000 });
  const readMarks = await page.locator(".article-reading .prose mark").evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return {
        text: el.textContent,
        bg: s.backgroundColor,
        color: s.color,
        radius: s.borderRadius,
        size: s.fontSize,
        weight: s.fontWeight,
        strong: Boolean(el.querySelector("strong")),
      };
    }),
  );
  assert.equal(readMarks.length, 2);
  for (const mark of readMarks) {
    assert.equal(mark.bg, "rgb(255, 224, 102)", `高亮底色应为黄色，实际 ${mark.bg}`);
    assert.equal(mark.color, "rgb(26, 26, 26)", `高亮字色应为黑，实际 ${mark.color}`);
    assert.equal(mark.radius, "0px", "高亮应为直角");
    assert.equal(mark.weight, "400", "高亮自身不应强制加粗");
  }
  const plainSize = parseFloat(
    await page.locator(".article-reading .prose p").first().evaluate((el) => getComputedStyle(el).fontSize),
  );
  assert.ok(parseFloat(readMarks[0].size) > plainSize, "高亮字号应略大");
  assert.equal(readMarks[1].strong, true, "加粗高亮应含 strong");
  pass(`阅读页高亮：黄底黑字直角略大、粗体随编辑器 OK（font-size ${readMarks[0].size}）`);

  const readCode = await page.locator(".article-reading .prose :not(pre) > code").first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color, border: s.borderTopColor, radius: s.borderRadius, weight: s.fontWeight };
  });
  assert.equal(readCode.bg, "rgb(242, 248, 220)");
  assert.equal(readCode.color, "rgb(74, 107, 18)");
  pass("阅读页行内代码样式基准 OK");

  // 编辑页：样式对照 + 拼写检查 + 颜色
  await page.goto(`${base}/edit?article=hl-color-article`);
  await page.locator(".ttp-prose").waitFor({ timeout: 10000 });
  const editCode = await page.locator(".ttp-prose :not(pre) > code").first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color, border: s.borderTopColor, radius: s.borderRadius, weight: s.fontWeight };
  });
  assert.deepEqual(editCode, readCode, "编辑页行内代码应与阅读页一致");
  const editMark = await page.locator(".ttp-prose mark").first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color, radius: s.borderRadius, size: s.fontSize };
  });
  assert.equal(editMark.bg, "rgb(255, 224, 102)");
  assert.equal(editMark.radius, "0px");
  assert.equal(editMark.color, "rgb(26, 26, 26)");
  pass("编辑页行内代码 + 高亮样式与阅读页一致 OK");

  // 拼写检查默认关闭，可开关并可记忆
  const spellBtn = page.locator(".ttp-spell-toggle");
  assert.equal(await page.locator(".ttp-prose").getAttribute("spellcheck"), "false", "首次应默认关闭");
  await spellBtn.click();
  assert.equal(await page.locator(".ttp-prose").getAttribute("spellcheck"), "true");
  await page.reload();
  await page.locator(".ttp-prose").waitFor({ timeout: 10000 });
  assert.equal(await page.locator(".ttp-prose").getAttribute("spellcheck"), "true", "刷新后保持开启");
  await page.locator(".ttp-spell-toggle").click();
  assert.equal(await page.locator(".ttp-prose").getAttribute("spellcheck"), "false");
  pass("拼写检查默认关 + 自由开关 + 记忆 OK");

  // 颜色：选中段落 → 色板 → 深绿
  const target = page.locator(".ttp-prose p", { hasText: "这一段文字用来测试字体颜色。" }).first();
  await target.click();
  await page.keyboard.press("Home");
  await page.keyboard.down("Shift");
  await page.keyboard.press("End");
  await page.keyboard.up("Shift");
  await page.locator(".ttp-color-btn").click();
  await page.locator(".ttp-color-pop").waitFor({ state: "visible", timeout: 5000 });
  assert.equal(await page.locator(".ttp-color-swatch").count(), 12, "色板应有 12 格");
  await page.locator('.ttp-color-swatch[title="深绿"]').click();
  await delay(300);
  const editColored = page.locator('.ttp-prose span[style*="color"]').first();
  await editColored.waitFor({ timeout: 5000 });
  assert.equal(
    await editColored.evaluate((el) => getComputedStyle(el).color),
    "rgb(74, 107, 18)",
  );
  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  const saved = await (await fetch(`${base}/api/home`)).json();
  assert.match(saved.content.articles[0].body, /<span style="color:#4a6b12">/, "Markdown 应保存颜色 span");
  pass("编辑器选色 → Markdown 保存 OK");

  await page.goto(`${base}/articles?item=hl-color-article`);
  const colored = page.locator('.article-reading .prose span[style*="color:#4a6b12"]').first();
  await colored.waitFor({ timeout: 8000 });
  assert.equal(await colored.evaluate((el) => getComputedStyle(el).color), "rgb(74, 107, 18)");
  pass("阅读页字体颜色映射 OK");

  // 刷新编辑页颜色还原 + 默认清除
  await page.goto(`${base}/edit?article=hl-color-article`);
  await page.locator(".ttp-prose").waitFor({ timeout: 10000 });
  const restoredColor = page.locator('.ttp-prose span[style*="color"]').first();
  await restoredColor.waitFor({ timeout: 5000 });
  assert.equal(
    await restoredColor.evaluate((el) => getComputedStyle(el).color),
    "rgb(74, 107, 18)",
    "刷新编辑页应还原颜色",
  );
  const coloredPara = page.locator(".ttp-prose p", { hasText: "这一段文字用来测试字体颜色。" }).first();
  await coloredPara.click();
  await page.keyboard.press("Home");
  await page.keyboard.down("Shift");
  await page.keyboard.press("End");
  await page.keyboard.up("Shift");
  await page.locator(".ttp-color-btn").click();
  await page.locator('.ttp-color-swatch[title="默认"]').click();
  await delay(300);
  await page.locator(".aep-publish").click();
  await page.getByText("文章已保存并发布。").waitFor({ timeout: 10000 });
  const cleared = await (await fetch(`${base}/api/home`)).json();
  assert.doesNotMatch(cleared.content.articles[0].body, /color:#4a6b12/);
  pass("编辑页往返还原 + 「默认」清除颜色 OK");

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
    await page.screenshot({ path: resolve("artifacts/hl-color-editor.png"), fullPage: false });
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
