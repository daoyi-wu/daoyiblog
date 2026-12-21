import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

const databasePath = resolve(process.cwd(), "data/site.db");
const db = new DatabaseSync(databasePath, { timeout: 5000 });

try {
  const row = db
    .prepare("SELECT revision,data FROM site_content WHERE id=1")
    .get();
  if (!row) throw new Error("首页尚未初始化");

  const content = JSON.parse(String(row.data));
  const existing = new Set(content.articles.map((article) => article.id));
  const demoArticles = [
    {
      id: "demo-start-2024-03",
      title: "春天开始前的准备",
      summary: "给新一年留一个安静的开头。",
      date: "2024-03-18",
      coverId: null,
      url: "",
      category: "随笔",
      tags: ["春天", "计划"],
      body: "春天来了，先把桌面整理干净，把想做的事写下来。\n\n有些计划不必很宏大，只要能让我在普通的日子里，继续保持好奇。",
    },
    {
      id: "demo-start-2024-11",
      title: "十一月的学习笔记",
      summary: "记录一些关于结构和效率的思考。",
      date: "2024-11-07",
      coverId: null,
      url: "",
      category: "技术向",
      tags: ["学习", "效率"],
      body: "把复杂问题拆开，是每个技术人都要反复练习的能力。\n\n先找到最小的可验证单元，再一步步往外扩展，答案会慢慢清晰。",
    },
    {
      id: "demo-start-2025-06",
      title: "六月的设计散步",
      summary: "从街角招牌到日常排版。",
      date: "2025-06-21",
      coverId: null,
      url: "",
      category: "设计",
      tags: ["设计", "城市"],
      body: "走在路上，会不自觉地留意招牌、海报和橱窗。\n\n好的设计常常不是大声宣告，而是在你需要的时候，刚好把信息递过来。",
    },
    {
      id: "demo-start-2025-12",
      title: "年末的收纳与告别",
      summary: "把不再需要的东西轻轻放下。",
      date: "2025-12-28",
      coverId: null,
      url: "",
      category: "生活",
      tags: ["收纳", "年度总结"],
      body: "年末适合做一点整理。抽屉、相册，还有那些一直没来得及面对的情绪。\n\n留下真正重要的，才能给新的日子腾出位置。",
    },
    {
      id: "demo-start-2026-01",
      title: "一月，重新出发",
      summary: "新的一年，从写下第一句话开始。",
      date: "2026-01-05",
      coverId: null,
      url: "",
      category: "创作集",
      tags: ["写作", "新开始"],
      body: "一月总是有一种重新开始的力量。\n\n我把新的想法放进这篇文字里，也把旧的犹豫留在身后。",
    },
    {
      id: "demo-start-2026-09",
      title: "九月的两篇小记",
      summary: "同一月份里，也可以有多个节点。",
      date: "2026-09-25",
      coverId: null,
      url: "",
      category: "技术向",
      tags: ["小记", "九月"],
      body: "时间轴分组按年份和月份展示，同一个月份里的内容会排在一起。\n\n这样既能快速定位，也保留了日记式的节奏。",
    },
  ];

  const added = demoArticles.filter((article) => !existing.has(article.id));
  if (added.length) {
    content.articles.push(...added);
    db.prepare("UPDATE site_content SET revision=?,data=? WHERE id=1").run(
      Number(row.revision) + 1,
      JSON.stringify(content),
    );
  }

  console.log(JSON.stringify({ added: added.map((article) => article.id) }));
} finally {
  db.close();
}
