import hljs from "highlight.js/lib/common";

/** 代码块右上角下拉里的常用语言；仍允许直接输入任意语言名 */
export const CODE_LANGUAGES = [
  "bash",
  "c",
  "cpp",
  "csharp",
  "css",
  "diff",
  "go",
  "graphql",
  "html",
  "java",
  "javascript",
  "json",
  "kotlin",
  "markdown",
  "php",
  "python",
  "ruby",
  "rust",
  "scss",
  "sql",
  "swift",
  "typescript",
  "xml",
  "yaml",
] as const;

export function escapeHighlightHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function normalizeCodeLang(language?: string | null) {
  return String(language ?? "")
    .trim()
    .toLowerCase()
    .replace(/^language-/, "");
}

/** 返回带 hljs-* token class 的 HTML；未指定或未知语言时自动检测 */
export function highlightCodeHtml(
  code: string,
  language?: string | null,
): string {
  const lang = normalizeCodeLang(language);
  if (lang && hljs.getLanguage(lang)) {
    try {
      return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } catch {
      // 回退到自动检测
    }
  }
  try {
    const auto = hljs.highlightAuto(code, [...CODE_LANGUAGES]);
    if (auto.relevance >= 3) return auto.value;
  } catch {
    // 回退到纯转义
  }
  return escapeHighlightHtml(code);
}

/** 供编辑器 ProseMirror  decorations 使用：把高亮 token 转成字符区间 */
export function codeHighlightRanges(
  code: string,
  language?: string | null,
): { from: number; to: number; className: string }[] {
  const html = highlightCodeHtml(code, language);
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const ranges: { from: number; to: number; className: string }[] = [];
  let offset = 0;
  const walk = (element: HTMLElement) => {
    const classes = Array.from(element.classList).filter((name) =>
      name.startsWith("hljs-"),
    );
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const len = (child.textContent || "").length;
        if (classes.length && len) {
          ranges.push({
            from: offset,
            to: offset + len,
            className: classes.join(" "),
          });
        }
        offset += len;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child as HTMLElement);
      }
    }
  };
  walk(holder);
  return ranges;
}
