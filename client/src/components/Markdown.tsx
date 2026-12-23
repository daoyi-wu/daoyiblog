import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type TextareaHTMLAttributes,
} from "react";
import {
  Bold,
  Code2,
  Heading2,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  Quote,
} from "lucide-react";
import { request } from "../api";
import { useSite } from "../store";
import { mediaUrl } from "../../../shared/model";
import { highlightCodeHtml } from "../codeHighlight";
import { fixLegacyLinks } from "../markdownFix";
import { normalizeTextColor } from "../textColors";
import { renderMathHtml } from "../mathRender";
interface ArticleMetrics {
  likes: Record<string, number>;
  comments: Record<string, number>;
  views: Record<string, number>;
  visitor: string;
}

export function useArticleMetrics() {
  const [metrics, setMetrics] = useState<ArticleMetrics | null>(null);
  const load = () =>
    request<ArticleMetrics>("/api/articles/metrics")
      .then(setMetrics)
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  return { metrics, refresh: load };
}

export function recordArticleView(articleId: string) {
  void request(`/api/articles/${articleId}/views`, { method: "POST" })
    .then(() => {})
    .catch(() => {});
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function imageMeta(title: string | undefined) {
  const meta: Record<string, string> = {};
  for (const part of String(title ?? "").split(/\s+/)) {
    const [key, value] = part.split("=");
    if (key && value) meta[key] = value;
  }
  return meta;
}

function inlineMarkdown(value: string) {
  const normalized = fixLegacyLinks(value);
  // 编辑器文字颜色导出为 <span style="color:#hex">…</span>；先占位保护再统一转义，白名单外的颜色当普通文本
  const colorSpans: string[] = [];
  const protectedText = normalized.replace(
    /<span\s+style\s*=\s*"color\s*:\s*(#[0-9a-fA-F]{6}|rgb\([^)]*\))"\s*>([\s\S]*?)<\/span>/g,
    (whole, rawColor: string, inner: string) => {
      const color = normalizeTextColor(rawColor);
      if (!color) return whole;
      colorSpans.push(color);
      const index = colorSpans.length - 1;
      return `\uE100${index}\uE101${inner}\uE102${index}\uE103`;
    },
  );
  const codeSpans: string[] = [];
  const mathSpans: string[] = [];
  return escapeHtml(protectedText)
    .replace(
      /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
      (_match, alt: string, src: string, title?: string) => {
        const meta = imageMeta(title);
        const attrs = [
          `src="${src}"`,
          `alt="${alt}"`,
          meta.w ? `width="${meta.w}"` : "",
          meta.h ? `height="${meta.h}"` : "",
          meta.align ? `data-align="${meta.align}"` : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `<img ${attrs} />`;
      },
    )
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    // 行内代码先换成占位符，避免代码里的 == / * 被后面的行内格式误伤
    .replace(/`([^`]+)`/g, (_match, code: string) => {
      codeSpans.push(`<code>${code}</code>`);
      return `\uE000${codeSpans.length - 1}\uE001`;
    })
    // 行内公式 $...$：在加粗/斜体/高亮之前换成占位符，避免 LaTeX 里的 * _ 被误解析
    .replace(/(?<!\$)\$([^$\n]+)\$(?!\$)/g, (_match, tex: string) => {
      mathSpans.push(
        `<span class="math-inline">${renderMathHtml(tex.trim(), false)}</span>`,
      );
      return `\uE200${mathSpans.length - 1}\uE201`;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
    // 编辑器的高亮（Tiptap Highlight）导出为 ==文字==，阅读页对应 <mark>
    .replace(/==(.+?)==/g, "<mark>$1</mark>")
    .replace(
      /\uE100(\d+)\uE101/g,
      (_match, index: string) =>
        `<span style="color:${colorSpans[Number(index)] ?? ""}">`,
    )
    .replace(/\uE102\d+\uE103/g, "</span>")
    .replace(
      /\uE000(\d+)\uE001/g,
      (_match, index: string) => codeSpans[Number(index)] ?? "",
    )
    .replace(
      /\uE200(\d+)\uE201/g,
      (_match, index: string) => mathSpans[Number(index)] ?? "",
    );
}

function decodeEntities(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

// 表格单元格：支持用 <div style="width:55px; text-align:center">…</div> 指定列宽和单元格对齐
const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/;

/** 一行是否单独是一张图片（不含其它文字） */
function isImageLine(line: string) {
  return IMAGE_LINE.test(line);
}

/** 把连续图片行渲染成等宽分栏：按实际张数分 2–4 栏（每张按栏平均分宽）；超过 4 张自动折到下一行 */
function renderImageGrid(imageLines: string[]) {
  const rows: string[][] = [];
  for (let i = 0; i < imageLines.length; i += 4) {
    rows.push(imageLines.slice(i, i + 4));
  }
  return rows
    .map((row) => {
      if (row.length === 1) return `<p>${inlineMarkdown(row[0])}</p>`;
      const cells = row.map((line) => {
        const match = IMAGE_LINE.exec(line)!;
        const alt = escapeHtml(match[1]);
        const src = match[2];
        return `<img src="${escapeHtml(src)}" alt="${alt}" loading="lazy" />`;
      });
      return `<div class="img-grid" style="--cols:${row.length}">${cells.join("")}</div>`;
    })
    .join("");
}

// 与编辑器列宽拖拽同一口径：任一列按比例分到的宽度小于它时，表格改为实际宽度渲染并横向滚动
const TABLE_MIN_COL_WIDTH = 80;
function parseTableCell(
  raw: string,
): { html: string; width?: string; align?: string } {
  let text = raw.trim();
  let width: string | undefined;
  let align: string | undefined;
  const decoded = decodeEntities(text).trim();
  const wrapped =
    /^<div\b[^>]*\bstyle\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/div>$/i.exec(
      decoded,
    );
  if (wrapped) {
    const style = wrapped[1];
    const widthMatch = /\bwidth\s*:\s*(\d+)\s*(?:px)?/i.exec(style);
    const alignMatch = /\btext-align\s*:\s*(left|center|right)\b/i.exec(style);
    if (widthMatch) width = `${widthMatch[1]}px`;
    if (alignMatch) align = alignMatch[1].toLowerCase();
    text = wrapped[2].trim();
  } else {
    // 先还原 &lt;/&amp; 等实体，再交给 inlineMarkdown 统一转义，避免双重转义
    text = decoded;
  }
  return { html: inlineMarkdown(text), width, align };
}

function splitTableRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|")) text = text.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "\\" && text[i + 1] === "|") {
      current += "|";
      i++;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line: string) {
  return /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/.test(line);
}

/** 目录里的标题去掉行内 Markdown 标记（**加粗**、`代码` 等），只留纯文字 */
function plainHeadingText(value: string) {
  return value
    .replace(/\*\*/g, "")
    .replace(/\*/g, "")
    .replace(/`/g, "")
    .trim();
}

/** 极简语法高亮：先按 token 切分，再逐段转义，避免 XSS 与 span 嵌套 */
/** 把高亮后的 HTML 按行切开，跨行 token 在每行的首尾正确闭合/重开 */
function wrapHighlightedLines(html: string) {
  const tagRe = /<span\b[^>]*>|<\/span>/g;
  const lines: string[] = [];
  const stack: string[] = [];
  let current = "";
  let last = 0;
  const append = (text: string) => {
    const pieces = text.split("\n");
    for (let i = 0; i < pieces.length; i++) {
      if (i > 0) {
        current += stack
          .map(() => "</span>")
          .reverse()
          .join("");
        lines.push(`<span class="code-line">${current}</span>`);
        current = stack.join("");
      }
      current += pieces[i];
    }
  };
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html))) {
    append(html.slice(last, match.index));
    if (match[0] === "</span>") stack.pop();
    else stack.push(match[0]);
    current += match[0];
    last = tagRe.lastIndex;
  }
  append(html.slice(last));
  current += stack
    .map(() => "</span>")
    .reverse()
    .join("");
  lines.push(`<span class="code-line">${current}</span>`);
  return lines.join("");
}

/** 渲染成带语言标签、语法高亮、复制按钮和行号的代码卡片 */
function renderCodeBlock(lang: string, lines: string[]) {
  const label = lang || "code";
  const highlighted = highlightCodeHtml(lines.join("\n"), lang);
  const body = wrapHighlightedLines(highlighted);
  return `<div class="code-block"><div class="code-head"><span class="code-lang">${escapeHtml(label)}</span><button type="button" class="code-copy" title="复制代码">复制</button></div><pre><code>${body}</code></pre></div>`;
}

export interface MarkdownHeading {
  id: string;
  level: number;
  text: string;
}

export function parseMarkdown(source: string): { html: string; headings: MarkdownHeading[] } {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const headings: MarkdownHeading[] = [];
  const usage = new Map<string, number>();
  const output: string[] = [];
  let paragraph: string[] = [];
  let list: "ul" | "ol" | null = null;
  let code = false;
  let codeLang = "";
  let codeLines: string[] = [];
  let quote = false;
  const flushParagraph = () => {
    if (paragraph.length) {
      output.push(`<p>${inlineMarkdown(paragraph.join(" "))}</p>`);
      paragraph = [];
    }
  };
  const closeList = () => {
    if (list) {
      output.push(`</${list}>`);
      list = null;
    }
  };
  const closeQuote = () => {
    if (quote) {
      output.push("</blockquote>");
      quote = false;
    }
  };
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    if (/^```/.test(line.trim())) {
      flushParagraph();
      closeList();
      closeQuote();
      if (code) {
        output.push(renderCodeBlock(codeLang, codeLines));
        code = false;
        codeLines = [];
        codeLang = "";
      } else {
        code = true;
        codeLang = line.trim().replace(/^```/, "").trim();
        codeLines = [];
      }
      continue;
    }
    if (code) {
      codeLines.push(line);
      continue;
    }
    // 独立行公式：$$ a+b=c $$ 或跨多行 $$
    if (/^\s*\$\$/.test(line)) {
      flushParagraph();
      closeList();
      closeQuote();
      const trimmed = line.trim();
      const single = /^\$\$([^$]*)\$\$\s*$/.exec(trimmed);
      if (single) {
        output.push(
          `<div class="math-block">${renderMathHtml(single[1].trim(), true)}</div>`,
        );
        lineIndex++;
      } else {
        const tex: string[] = [trimmed.replace(/^\$\$/, "")];
        let next = lineIndex + 1;
        let closed = false;
        for (; next < lines.length; next++) {
          const candidate = lines[next];
          if (!candidate.trim()) break;
          if (/^\s*\$\$\s*$/.test(candidate)) {
            closed = true;
            next++;
            break;
          }
          const tail = /\$\$\s*$/.exec(candidate);
          if (tail) {
            tex.push(candidate.slice(0, tail.index));
            closed = true;
            next++;
            break;
          }
          tex.push(candidate);
        }
        output.push(
          `<div class="math-block">${renderMathHtml(tex.join("\n").trim(), true)}</div>`,
        );
        lineIndex = closed ? next : next - 1;
      }
      continue;
    }
    // 连续图片行 → 按实际张数等宽分栏（2–4 栏；超过 4 张折行）；单张仍走普通段落
    // 编辑器保存时图片之间可能夹多个空行，这里允许跳过空行，但遇到其它内容就停止
    if (isImageLine(line)) {
      flushParagraph();
      closeList();
      closeQuote();
      const group: string[] = [line];
      let next = lineIndex + 1;
      while (next < lines.length) {
        const candidate = lines[next];
        if (isImageLine(candidate)) {
          group.push(candidate);
          next++;
          continue;
        }
        if (!candidate.trim()) {
          // 只有后面（跳过空行后）还是图片行才继续，否则留给空行逻辑处理
          const ahead = lines.slice(next + 1).find((item) => item.trim());
          if (ahead && isImageLine(ahead)) {
            next++;
            continue;
          }
        }
        break;
      }
      if (group.length >= 2) {
        output.push(renderImageGrid(group));
        lineIndex = next - 1;
        continue;
      }
      // 单张：落回下面普通段落处理
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      closeList();
      closeQuote();
      const text = heading[2].trim();
      const base = text.replace(/[^\w\u4e00-\u9fa5-]/g, "-").toLowerCase() || "section";
      const count = usage.get(base) || 0;
      usage.set(base, count + 1);
      const id = count ? `${base}-${count + 1}` : base;
      headings.push({ id, level: heading[1].length, text: plainHeadingText(text) });
      output.push(`<h${heading[1].length} id="${id}">${inlineMarkdown(text)}</h${heading[1].length}>`);
      continue;
    }
    const listItem = /^\s*([-*+]|\d+\.)\s+/.exec(line);
    if (listItem) {
      flushParagraph();
      closeQuote();
      const kind = /^\s*\d+\./.test(line) ? "ol" : "ul";
      if (list !== kind) {
        closeList();
        output.push(`<${kind}>`);
        list = kind;
      }
      output.push(`<li>${inlineMarkdown(line.replace(/^\s*([-*+]|\d+\.)\s+/, ""))}</li>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      flushParagraph();
      closeList();
      if (!quote) {
        output.push("<blockquote>");
        quote = true;
      }
      output.push(inlineMarkdown(line.replace(/^>\s?/, "")));
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      closeQuote();
      // 列表项之间夹空行（loose list）时仍视为同一个列表，避免每项各自带一圈外边距
      const nextLine = lines.slice(lineIndex + 1).find((item) => item.trim());
      const nextIsItem = nextLine ? /^\s*([-*+]|\d+\.)\s+/.test(nextLine) : false;
      const nextKind = nextIsItem
        ? /^\s*\d+\./.test(nextLine!)
          ? "ol"
          : "ul"
        : null;
      if (nextKind !== list) closeList();
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      flushParagraph();
      closeList();
      closeQuote();
      output.push("<hr />");
      continue;
    }
    // GFM 管道表格：表头行 + 分隔行 + 若干数据行
    if (
      line.includes("|") &&
      lineIndex + 1 < lines.length &&
      isTableSeparator(lines[lineIndex + 1])
    ) {
      flushParagraph();
      closeList();
      closeQuote();
      const headerCells = splitTableRow(line);
      const header = headerCells.map(parseTableCell);
      const rows: string[][] = [];
      let next = lineIndex + 2;
      while (
        next < lines.length &&
        lines[next].trim() &&
        lines[next].includes("|") &&
        !/^```/.test(lines[next].trim())
      ) {
        rows.push(splitTableRow(lines[next]));
        next++;
      }
      const widths = header.map((cell) =>
        cell.width ? parseFloat(cell.width) : 0,
      );
      const hasWidth = widths.some((value) => value > 0);
      // 列宽按 px 存储：各列不小于最小宽；容器够宽时按比例铺满，不够时靠 min-width 撑开 + 外层横向滚动
      const sized = widths.filter((value) => value > 0);
      const fallback = sized.length
        ? Math.max(
            TABLE_MIN_COL_WIDTH,
            Math.round(sized.reduce((sum, value) => sum + value, 0) / sized.length),
          )
        : TABLE_MIN_COL_WIDTH;
      const values = widths.map((value) =>
        Math.max(TABLE_MIN_COL_WIDTH, Math.round(value > 0 ? value : fallback)),
      );
      const total = values.reduce((sum, value) => sum + value, 0);
      const colgroup = hasWidth
        ? `<colgroup>${values
            .map(
              (value) =>
                `<col style="width:${((value / total) * 100).toFixed(2)}%" />`,
            )
            .join("")}</colgroup>`
        : "";
      const tableStyle = hasWidth
        ? `table-layout:fixed;min-width:${total}px`
        : `min-width:${headerCells.length * TABLE_MIN_COL_WIDTH}px`;
      const head = `<thead><tr>${header
        .map(
          (cell) =>
            `<th${cell.align ? ` style="text-align:${cell.align}"` : ""}>${cell.html}</th>`,
        )
        .join("")}</tr></thead>`;
      const body = rows.length
        ? `<tbody>${rows
            .map(
              (row) =>
                `<tr>${headerCells
                  .map((_cell, index) => {
                    const parsed = parseTableCell(row[index] ?? "");
                    return `<td${parsed.align ? ` style="text-align:${parsed.align}"` : ""}>${parsed.html}</td>`;
                  })
                  .join("")}</tr>`,
            )
            .join("")}</tbody>`
        : "";
      output.push(
        `<div class="table-wrap"><table style="${tableStyle}">${colgroup}${head}${body}</table></div>`,
      );
      lineIndex = next - 1;
      continue;
    }
    paragraph.push(line.trim());
  }
  flushParagraph();
  closeList();
  closeQuote();
  if (code) output.push(renderCodeBlock(codeLang, codeLines));
  return { html: output.join("\n"), headings };
}

export function MarkdownView({ source }: { source: string }) {
  const { html } = useMemo(() => parseMarkdown(source), [source]);
  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!target.classList.contains("code-copy")) return;
    const block = target.closest(".code-block");
    const code = block?.querySelector("code")?.textContent ?? "";
    const done = () => {
      target.textContent = "已复制";
      window.setTimeout(() => {
        if (target.isConnected) target.textContent = "复制";
      }, 1600);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code).then(done).catch(() => fallbackCopy(code, done));
    } else {
      fallbackCopy(code, done);
    }
  };
  return (
    <div
      className="prose"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={onClick}
    />
  );
}

function fallbackCopy(text: string, done: () => void) {
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  try {
    document.execCommand("copy");
    done();
  } finally {
    area.remove();
  }
}

function wrapSelection(
  input: HTMLTextAreaElement,
  value: string,
  before: string,
  after: string,
  placeholder: string,
) {
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const selected = value.slice(start, end) || placeholder;
  const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
  return {
    value: next,
    selectionStart: start + before.length,
    selectionEnd: start + before.length + selected.length,
  };
}

function prefixLines(
  input: HTMLTextAreaElement,
  value: string,
  prefix: string,
  placeholder: string,
) {
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const selected = value.slice(start, end) || placeholder;
  const next = selected
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");
  const withBreak = start > 0 && value[start - 1] !== "\n" ? `\n${next}` : next;
  return {
    value: `${value.slice(0, start)}${withBreak}${value.slice(end)}`,
    selectionStart: start + withBreak.length,
    selectionEnd: start + withBreak.length,
  };
}

function MarkdownToolbar({
  textarea,
  value,
  onChange,
}: {
  textarea: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const apply = (next: { value: string; selectionStart: number; selectionEnd: number }) => {
    onChange(next.value);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
  };
  const insertImage = async (selected: File) => {
    setBusy(true);
    try {
      const data = new FormData();
      data.append("file", selected);
      const media = await request<{ id: string }>("/api/media?kind=image", {
        method: "POST",
        body: data,
      });
      const input = textarea.current;
      const start = input?.selectionStart ?? value.length;
      const end = input?.selectionEnd ?? value.length;
      const image = `![${selected.name}](${mediaUrl(media.id)})`;
      apply({
        value: `${value.slice(0, start)}${image}${value.slice(end)}`,
        selectionStart: start + image.length,
        selectionEnd: start + image.length,
      });
    } finally {
      setBusy(false);
    }
  };
  const button = (label: string, title: string, icon: React.ReactNode, run: () => void) => (
    <button type="button" key={label} title={title} aria-label={title} onClick={run}>
      {icon}
    </button>
  );
  const run = (action: (input: HTMLTextAreaElement) => { value: string; selectionStart: number; selectionEnd: number }) => {
    if (!textarea.current) return;
    apply(action(textarea.current));
  };
  return (
    <div className="markdown-toolbar">
      {button("heading", "二级标题", <Heading2 size={14} />, () =>
        run((input) => prefixLines(input, value, "## ", "标题")),
      )}
      {button("bold", "粗体", <Bold size={14} />, () =>
        run((input) => wrapSelection(input, value, "**", "**", "粗体文字")),
      )}
      {button("italic", "斜体", <Italic size={14} />, () =>
        run((input) => wrapSelection(input, value, "*", "*", "斜体文字")),
      )}
      {button("link", "链接", <Link2 size={14} />, () =>
        run((input) => wrapSelection(input, value, "[", "](https://)", "链接文字")),
      )}
      {button("list", "列表", <List size={14} />, () =>
        run((input) => prefixLines(input, value, "- ", "列表项")),
      )}
      {button("quote", "引用", <Quote size={14} />, () =>
        run((input) => prefixLines(input, value, "> ", "引用内容")),
      )}
      {button("code", "代码块", <Code2 size={14} />, () =>
        run((input) => wrapSelection(input, value, "\n```\n", "\n```\n", "代码")),
      )}
      {button("image", "插入图片", <ImageIcon size={14} />, () => file.current?.click())}
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        disabled={busy}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          if (selected) void insertImage(selected);
          event.target.value = "";
        }}
      />
      {busy && <small>上传中…</small>}
    </div>
  );
}

export function MarkdownEditor({
  value,
  onChange,
  rows = 16,
  placeholder,
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onChange: (next: string) => void;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const { html } = useMemo(() => parseMarkdown(value), [value]);
  return (
    <div className="markdown-editor">
      <MarkdownToolbar textarea={textarea} value={value} onChange={onChange} />
      <div className="markdown-editor-panels">
        <textarea
          {...({ rows } as TextareaHTMLAttributes<HTMLTextAreaElement>)}
          ref={textarea}
          className="markdown-source"
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="markdown-preview">
          {value.trim() ? (
            <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <p className="markdown-empty">左边写 Markdown，这里会实时显示渲染效果。</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function ArticleToc({ headings }: { headings: MarkdownHeading[] }) {
  const { content } = useSite();
  const tocLabels = content?.labels.reading;
  const [active, setActive] = useState(headings[0]?.id || "");
  useEffect(() => {
    if (!headings.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    for (const heading of headings) {
      const element = document.getElementById(heading.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [headings]);
  if (!headings.length) return null;
  return (
    <nav className="article-toc" aria-label="文章目录">
      <div className="article-toc-head">
        <strong>{tocLabels?.tocTitle || "目录"}</strong>
      </div>
      <div className="article-toc-list">
        {headings.map((heading) => (
          <a
            key={heading.id}
            href={`#${heading.id}`}
            className={`${active === heading.id ? "active" : ""} level-${heading.level}`}
            onClick={(event) => {
              event.preventDefault();
              document.getElementById(heading.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
              setActive(heading.id);
            }}
          >
            <i aria-hidden="true" />
            <span>{heading.text}</span>
          </a>
        ))}
      </div>
    </nav>
  );
}

export function MarkdownImageInsert({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const { content } = useSite();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File) => {
    setBusy(true);
    try {
      const data = new FormData();
      data.append("file", file);
      const media = await request<{ id: string }>("/api/media?kind=image", {
        method: "POST",
        body: data,
      });
      const image = `![${file.name}](${mediaUrl(media.id)})`;
      onChange(`${value}${value && !value.endsWith("\n") ? "\n\n" : ""}${image}\n`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className="markdown-image-button">
      {busy ? "上传中…" : "插入图片"}
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        disabled={busy || !content}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
          event.target.value = "";
        }}
      />
    </label>
  );
}

