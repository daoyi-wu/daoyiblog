import katex from "katex";

/** 把 LaTeX 渲染成 KaTeX HTML；语法错误时回退为转义后的原文，不让编辑器崩 */
export function renderMathHtml(latex: string, displayMode: boolean) {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    const escaped = latex
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
    return `<code>${escaped}</code>`;
  }
}
