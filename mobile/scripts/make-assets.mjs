// 由博客的像素牛头（client/public/assets/bull.svg）生成 Capacitor Assets 所需的图标/启动图源文件。
// 用法：node scripts/make-assets.mjs && npx capacitor-assets generate --android
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const root = "E:/CodexProjectData/daoyiblog";
const outDir = path.join(root, "mobile/assets");
const require = createRequire(path.join(root, "package.json"));
const sharp = require("sharp");

const bullSvg = fs.readFileSync(path.join(root, "client/public/assets/bull.svg"), "utf8");
const LIGHT = "#f5f4ef";
const DARK = "#12151f";

fs.mkdirSync(outDir, { recursive: true });

const bullPng = (size) =>
  sharp(Buffer.from(bullSvg), { density: 384 })
    .resize(size, size, { kernel: "nearest" })
    .png()
    .toBuffer();

async function compose(file, canvas, bg, bullSize) {
  const offset = Math.round((canvas - bullSize) / 2);
  await sharp({
    create: { width: canvas, height: canvas, channels: 4, background: bg },
  })
    .composite([{ input: await bullPng(bullSize), left: offset, top: offset }])
    .png()
    .toFile(path.join(outDir, file));
  console.log(file, canvas, bullSize);
}

// 传统图标与启动图：米白底 + 居中牛头（尺寸取 32 的整数倍，保持像素边缘清晰）
await compose("icon-only.png", 1024, LIGHT, 704);
await compose("splash.png", 2732, LIGHT, 1024);
await compose("splash-dark.png", 2732, DARK, 1024);

// 自适应图标背景：纯米白
await sharp({
  create: { width: 1024, height: 1024, channels: 4, background: LIGHT },
})
  .png()
  .toFile(path.join(outDir, "icon-background.png"));

// 自适应图标前景：透明底 + 牛头（留在 66/108 安全区内）
await sharp({
  create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
})
  .composite([{ input: await bullPng(576), left: 224, top: 224 }])
  .png()
  .toFile(path.join(outDir, "icon-foreground.png"));
console.log("icon-background.png / icon-foreground.png");
