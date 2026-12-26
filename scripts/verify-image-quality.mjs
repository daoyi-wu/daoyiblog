import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import sharp from "sharp";

const root = process.cwd();
const folder = await mkdtemp(join(tmpdir(), "image-quality-verify-"));
const port = 4390;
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
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${base}/login`);
  await page.getByRole("heading", { name: "创建你的管理员账号" }).waitFor();
  const token = (await readFile(join(folder, "setup-token.txt"), "utf8")).trim();
  await page.getByLabel("初始化令牌", { exact: true }).fill(token);
  await page.getByLabel("邮箱", { exact: true }).fill("imgq@example.com");
  await page.getByLabel("密码", { exact: true }).fill("imgq-password-2026");
  await page.getByRole("button", { name: "创建并登录", exact: true }).click();
  await page.getByRole("button", { name: "编辑页面", exact: true }).waitFor();

  // 造一张 3000×2000 的大图上传，验证三档派生尺寸
  const big = await sharp({
    create: { width: 3000, height: 2000, channels: 3, background: { r: 40, g: 60, b: 100 } },
  }).jpeg().toBuffer();
  const uploaded = await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const data = new FormData();
    data.append("file", new File([bytes], "big.jpg", { type: "image/jpeg" }), "big.jpg");
    const r = await fetch("/api/media?kind=image", { method: "POST", body: data });
    if (!r.ok) throw new Error(`upload failed ${r.status}`);
    return r.json();
  }, big.toString("base64"));
  const id = uploaded.id;

  // 先把图片挂进内容（未挂载的草稿素材对未登录请求返回 404）
  await page.evaluate(async ({ mediaId }) => {
    const home = await (await fetch("/api/home")).json();
    const article = {
      id: "imgq-article", title: "清晰度验证文", summary: "验证",
      body: "正文内容。", date: new Date().toISOString(),
      coverId: mediaId, cardCoverId: mediaId, url: "", author: "",
      category: "", tags: [], attachments: [],
    };
    const put = await fetch("/api/home", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: home.revision, content: { ...home.content, articles: [article, ...home.content.articles] } }),
    });
    if (!put.ok) throw new Error(`save failed ${put.status}`);
  }, { mediaId: id });

  const sizes = {};
  for (const [name, url] of [
    ["full", `${base}/api/media/${id}`],
    ["thumb", `${base}/api/media/${id}?size=thumb`],
    ["card", `${base}/api/media/${id}?size=card`],
  ]) {
    const res = await fetch(url);
    const buf = Buffer.from(await res.arrayBuffer());
    let meta;
    try {
      meta = await sharp(buf).metadata();
    } catch {
      throw new Error(`${name} 档返回的不是图片：${buf.slice(0, 80).toString()}`);
    }
    sizes[name] = { w: meta.width, h: meta.height, bytes: buf.length };
  }
  console.log("DIAG sizes", JSON.stringify(sizes));
  assert.equal(sizes.full.w, 2400, `全图应为 2400px，实际 ${sizes.full.w}`);
  assert.equal(sizes.thumb.w, 800, `缩略图应为 800px，实际 ${sizes.thumb.w}`);
  assert.equal(sizes.card.w, 800, `卡片图应为 800px，实际 ${sizes.card.w}`);
  assert.equal(sizes.card.h, Math.round(800 / (190 / 124)), "卡片图高度应按卡片比例");
  pass(`服务端三档派生 OK（全图 ${sizes.full.w} / 缩略 ${sizes.thumb.w} / 卡片 ${sizes.card.w}×${sizes.card.h}）`);

  // 建一篇文章，挂上封面
  // 详情页封面：实际像素 >= 渲染宽 × dpr
  await page.goto(`${base}/articles?item=imgq-article`);
  await page.locator(".reading-cover").waitFor();
  await delay(300);
  const cover = await page.locator(".reading-cover").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { rendered: Math.round(r.width), natural: el.naturalWidth, dpr: window.devicePixelRatio };
  });
  const need = cover.rendered * cover.dpr;
  console.log("DIAG cover", JSON.stringify(cover), "need", need);
  assert.ok(cover.natural >= need, `详情页封面像素不足：自然 ${cover.natural} < 需求 ${need}`);
  pass(`详情页封面不糊（渲染 ${cover.rendered}px × dpr${cover.dpr} = ${need}px ≤ 实际 ${cover.natural}px）`);

  // 列表卡封面像素
  await page.goto(`${base}/articles`);
  await page.locator(".article-archive-card").first().waitFor();
  await delay(300);
  const cardImg = await page.locator(".article-card-cover img").first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { rendered: Math.round(r.width), natural: el.naturalWidth, dpr: window.devicePixelRatio, src: el.currentSrc || el.src };
  });
  const cardNeed = cardImg.rendered * cardImg.dpr;
  console.log("DIAG card", JSON.stringify(cardImg), "need", cardNeed);
  assert.ok(cardImg.natural >= cardNeed, `列表卡封面像素不足：自然 ${cardImg.natural} < 需求 ${cardNeed}`);
  assert.ok(cardImg.src.includes("size=card"), `列表卡应使用卡片档，实际 ${cardImg.src}`);
  pass(`列表卡封面不糊且走卡片档（渲染 ${cardImg.rendered}px × dpr${cardImg.dpr} = ${cardNeed}px ≤ 实际 ${cardImg.natural}px）`);

  // 编辑页封面双框
  await page.goto(`${base}/edit?article=imgq-article`);
  await page.locator(".aep-cover-frames").waitFor();
  await delay(300);
  const frames = await page.evaluate(() => ({
    boxes: document.querySelectorAll(".aep-cover-frame-box").length,
    small: !!document.querySelector(".aep-cover-frame-box.small img"),
    big: !!document.querySelector(".aep-cover-frame-box.big img"),
    buttons: Array.from(document.querySelectorAll(".aep-cover-btn")).map((b) => b.textContent.trim()),
    outsideFrame: !document.querySelector(".aep-cover-frame-box .aep-cover-btn"),
  }));
  console.log("DIAG frames", JSON.stringify(frames));
  assert.equal(frames.boxes, 2, "应有小图与大图两个框");
  assert.ok(frames.small && frames.big, "两个框都应有预览图");
  assert.ok(frames.buttons.includes("更换封面"), "应有更换封面按钮");
  assert.ok(frames.outsideFrame, "按钮应在框外");
  pass("编辑页封面区双框 + 按钮在框外 OK");

  // 裁切框比例与卡片一致：裁切弹窗需选文件才能打开，这里直接核对样式定义
  const cropCss = await readFile(join(root, "client/src/article-editor.css"), "utf8");
  const stageBlock = cropCss.slice(cropCss.indexOf(".cover-crop-stage {"));
  const ratio = /aspect-ratio:\s*([0-9.]+)\s*\/\s*([0-9.]+)/.exec(stageBlock);
  assert.ok(ratio, "未找到裁切框 aspect-ratio");
  const cssRatio = Number(ratio[1]) / Number(ratio[2]);
  assert.ok(Math.abs(cssRatio - 190 / 124) < 0.01, `裁切框比例应与卡片一致，实际 ${cssRatio.toFixed(3)}`);
  pass("裁切框比例与卡片现状一致 OK");

  assert.deepEqual(errors, [], `页面报错：${errors.join("; ")}`);
  console.log("ALL PASS");
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
