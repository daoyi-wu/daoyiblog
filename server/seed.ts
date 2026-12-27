import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { importAudio, importImage } from "./media.js";
import {
  contentSchema,
  deriveTaxonomy,
  DEFAULT_ABOUT_BODY,
  DEFAULT_LOCATION,
  mergeLabels,
  type HomeContent,
} from "../shared/model.js";
export async function seed(
  db: DatabaseSync,
  uploads: string,
  assetDir: string,
) {
  if (db.prepare("SELECT id FROM site_content WHERE id=1").get()) return;
  const sources = JSON.parse(
    readFileSync(join(assetDir, "photos.json"), "utf8"),
  ) as { file: string; url: string }[];
  const photoFiles = ["coffee.jpg", "forest.jpg", "coast.jpg", "sunlight.jpg"];
  const ids: string[] = [];
  for (const name of photoFiles)
    ids.push(await importImage(db, uploads, join(assetDir, name)));
  const hero = existsSync(join(assetDir, "sydney.png"))
    ? await importImage(db, uploads, join(assetDir, "sydney.png"))
    : ids[2];
  const poster = existsSync(join(assetDir, "poster.png"))
    ? await importImage(db, uploads, join(assetDir, "poster.png"))
    : ids[1];
  const architecture = existsSync(join(assetDir, "architecture.png"))
    ? await importImage(db, uploads, join(assetDir, "architecture.png"))
    : ids[3];
  const audio = await importAudio(
    db,
    uploads,
    join(assetDir, "slow-morning.wav"),
  );
  const avatarFile = join(assetDir, "../profile/avatar-demo.webp");
  const avatarId = existsSync(avatarFile)
    ? await importImage(db, uploads, avatarFile)
    : null;
  const c: HomeContent = {
    theme: "fresh",
    location: { ...DEFAULT_LOCATION },
    labels: mergeLabels(undefined),
    profile: {
      name: "DaoYi",
      avatarId,
      headline: "把经验，\n沉淀为产品。",
      role: "",
      city: "",
      introduction: "我是 DaoYi，喜欢设计、代码和日常里的小发现。",
      description: "这里是我的作品、文字与日常收藏。",
      aboutBody: DEFAULT_ABOUT_BODY,
      eyebrow: "DESIGN · CODE · EVERYDAY",
      motto: "Made with curiosity.",
      tags: [],
    },
    social: {
      github: "",
      email: "",
      xiaohongshu: "",
      bilibili: "",
      wechat: "",
      wechatQrId: null,
    },
    projects: [
      {
        id: "sample-project",
        title: "Idea Garden",
        summary: "给每一个想法，一个生长的地方。",
        description:
          "这是一个用于展示的虚构笔记应用：把随手记下的想法、喜欢的图片和生活碎片，整理成自己的数字花园。\n\n登录后可以替换项目名称、封面、介绍和链接。",
        coverId: null,
        url: "",
      },
    ],
    articles: [
      {
        id: "start",
        title: "从一个小想法开始",
        summary: "关于创造，也关于生活。",
        date: "2026-09-12",
        coverId: ids[0],
        url: "",
        author: "",
        attachments: [],
        category: "设计",
        tags: ["设计", "HR", "体系"],
        body: "我喜欢那些还很小的想法。它们可能是散步时冒出来的一句话，也可能是觉得「这里还可以更好一点」的瞬间。\n\n先记录下来，再做一个能用的小版本。把下一步缩小到今天就能开始的程度，想法才会慢慢长成生活的一部分。\n\n这是一段用于展示阅读效果的示例文字，可登录后直接替换。",
      },
      {
        id: "garden",
        title: "我的数字花园，慢慢长大",
        summary: "给想法一个可以停留的地方。",
        date: "2026-09-08",
        coverId: ids[1],
        url: "",
        author: "",
        attachments: [],
        category: "随笔",
        tags: ["数字花园", "创作"],
        body: "把喜欢的图片、读到的句子，以及还没想明白的事放在一起，是整理日常的一种方式。\n\n花园不必每一天都盛开。记下一点，整理一点，留下以后再回来的入口。\n\n此为可替换的示例文字。",
      },
      {
        id: "sydney",
        title: "在悉尼，收集日常的光",
        summary: "生活碎片，慢慢收藏。",
        date: "2026-09-02",
        coverId: ids[2],
        url: "",
        author: "",
        attachments: [],
        category: "生活",
        tags: ["摄影", "日常"],
        body: "有时候，一天最值得记住的部分，只是树叶间的一点光，或走过海边时刚好吹来的风。\n\n想把这些微小又明亮的片刻收藏起来。等忙碌的时候，回来看看。\n\n此为可替换的示例文字。",
      },
      {
        id: "demo-start-2024-03",
        title: "春天开始前的准备",
        summary: "给新一年留一个安静的开头。",
        date: "2024-03-18",
        coverId: ids[3],
        url: "",
        author: "",
        attachments: [],
        category: "随笔",
        tags: ["春天", "计划"],
        body: "春天来了，先把桌面整理干净，把想做的事写下来。\n\n有些计划不必很宏大，只要能让我在普通的日子里，继续保持好奇。",
      },
      {
        id: "demo-start-2024-11",
        title: "十一月的学习笔记",
        summary: "记录一些关于结构和效率的思考。",
        date: "2024-11-07",
        coverId: architecture,
        url: "",
        author: "",
        attachments: [],
        category: "技术向",
        tags: ["学习", "效率"],
        body: "把复杂问题拆开，是每个技术人都要反复练习的能力。\n\n先找到最小的可验证单元，再一步步往外扩展，答案会慢慢清晰。",
      },
      {
        id: "demo-start-2025-06",
        title: "六月的设计散步",
        summary: "从街角招牌到日常排版。",
        date: "2025-06-21",
        coverId: poster,
        url: "",
        author: "",
        attachments: [],
        category: "设计",
        tags: ["设计", "城市"],
        body: "走在路上，会不自觉地留意招牌、海报和橱窗。\n\n好的设计常常不是大声宣告，而是在你需要的时候，刚好把信息递过来。",
      },
      {
        id: "demo-start-2025-12",
        title: "年末的收纳与告别",
        summary: "把不再需要的东西轻轻放下。",
        date: "2025-12-28",
        coverId: ids[1],
        url: "",
        author: "",
        attachments: [],
        category: "生活",
        tags: ["收纳", "年度总结"],
        body: "年末适合做一点整理。抽屉、相册，还有那些一直没来得及面对的情绪。\n\n留下真正重要的，才能给新的日子腾出位置。",
      },
      {
        id: "demo-start-2026-01",
        title: "一月，重新出发",
        summary: "新的一年，从写下第一句话开始。",
        date: "2026-01-05",
        coverId: hero,
        url: "",
        author: "",
        attachments: [],
        category: "创作集",
        tags: ["写作", "新开始"],
        body: "一月总是有一种重新开始的力量。\n\n我把新的想法放进这篇文字里，也把旧的犹豫留在身后。",
      },
      {
        id: "demo-start-2026-09",
        title: "九月的两篇小记",
        summary: "同一月份里，也可以有多个节点。",
        date: "2026-09-25",
        coverId: ids[0],
        url: "",
        author: "",
        attachments: [],
        category: "技术向",
        tags: ["小记", "九月"],
        body: "时间轴分组按年份和月份展示，同一个月份里的内容会排在一起。\n\n这样既能快速定位，也保留了日记式的节奏。",
      },
    ],
    taxonomy: [],
    photos: [
      {
        id: "sydney",
        mediaId: hero,
        title: "走走，停停。",
        caption: "在光影之间，留住片刻。",
        location: "Sydney",
        source:
          hero === ids[2]
            ? "Unsplash 演示照片，详见素材来源"
            : "AI 生成的悉尼示意图，非站主实拍",
        demo: true,
      },
      ...ids.map((mediaId, i) => ({
        id: `photo-${i}`,
        mediaId,
        title: ["午后一杯", "走进绿色里", "海风来信", "日光漫游"][i],
        caption: "喜欢的小片刻。",
        location: "",
        source: `Unsplash · ${sources.find((p) => p.file === photoFiles[i])?.url || "https://unsplash.com/license"}`,
        demo: true,
      })),
    ],
    collections: [
      {
        id: "design",
        title: "让想法长成设计",
        description: "一些值得留下的灵感。",
        kind: "灵感",
        imageId: poster,
        url: "",
        source: "本站原创排版示例",
        demo: true,
      },
      {
        id: "architecture",
        title: "在留白里，发现更多",
        description: "观察空间、比例与留白。",
        kind: "图片",
        imageId: architecture,
        url: "",
        source: "演示素材，非站主作品",
        demo: true,
      },
      {
        id: "mdn",
        title: "MDN Web Docs",
        description: "把好奇心，变成可以实现的东西。",
        kind: "网站",
        imageId: null,
        url: "https://developer.mozilla.org/zh-CN/",
        source: "MDN",
        demo: true,
      },
    ],
    friends: [],
    tracks: [
      {
        id: "slow-morning",
        title: "Slow Morning",
        artist: "本站原创 · 演示旋律",
        audioId: audio,
        coverId: ids[2],
        demo: true,
        source: "assets/demo/generate-audio.py，原创合成器旋律",
      },
    ],
  };
  c.taxonomy = deriveTaxonomy(c.articles);
  contentSchema.parse(c);
  db.prepare("INSERT INTO site_content(id,revision,data) VALUES(1,1,?)").run(
    JSON.stringify(c),
  );
}
