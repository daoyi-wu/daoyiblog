import type { Article } from "../../shared/model";

export function articleToMarkdown(article: Article) {
  const title = (article.title || "").trim();
  const body = (article.body || "").trim();
  return title ? `# ${title}\n\n${body}\n` : `${body}\n`;
}

function safeFileName(title: string) {
  const cleaned = (title || "未命名文章")
    .replace(/[\\/:*?"<>|\r\n\t]/g, "")
    .trim()
    .slice(0, 60);
  return cleaned || "未命名文章";
}

export function downloadArticleMarkdown(article: Article) {
  const blob = new Blob([articleToMarkdown(article)], {
    type: "text/markdown;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeFileName(article.title)}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 一条提示词：让其他 AI 先产出「小红书图文提示词」与「公众号提示词」，供人工确认后再出成稿 */
export function buildPromoPrompt(article: Article) {
  const title = (article.title || "").trim() || "未命名文章";
  const source = (article.url || "").trim();
  const body = (article.body || "").trim();
  return [
    "你是一位内容运营策划。请阅读下面的文章，为我产出两份「给 AI 用的提示词」，不要直接写成稿：",
    "1. 小红书图文提示词：用于让其他 AI 生成可直接复制发布的小红书图文（含标题备选、正文分点、话题标签、配图与封面建议、引导关注话术）。",
    "2. 公众号提示词：用于让其他 AI 生成可直接复制发布的公众号原文（含标题、摘要、排版分段、文末引导关注与原文链接处理）。",
    "",
    "要求：严格基于文章事实，不虚构数据、不编造引用；我会先修改确认这两份提示词，再分别交给其他 AI 输出可直接复制发布的成稿。",
    source ? `请保留原文链接：${source}` : "",
    "",
    "---",
    `文章标题：${title}`,
    source ? `原文链接：${source}` : "",
    "---",
    body,
  ]
    .filter((line, index, list) => line !== "" || (index > 0 && list[index - 1] !== ""))
    .join("\n")
    .trim();
}
