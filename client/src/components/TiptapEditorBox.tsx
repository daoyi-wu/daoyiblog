import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { Extension, InputRule, type NodeViewRendererProps } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import { StarterKit } from "@tiptap/starter-kit";
import { CodeBlock } from "@tiptap/extension-code-block";
import { TextStyle } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import { InlineMath, BlockMath } from "@tiptap/extension-mathematics";
import { Markdown } from "@tiptap/markdown";
import { Underline } from "@tiptap/extension-underline";
import { Link } from "@tiptap/extension-link";
import { TextAlign } from "@tiptap/extension-text-align";
import { Highlight } from "@tiptap/extension-highlight";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { Image as TiptapImage } from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import { CharacterCount } from "@tiptap/extension-character-count";
import { Superscript } from "@tiptap/extension-superscript";
import { Subscript } from "@tiptap/extension-subscript";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Highlighter,
  Code,
  Link2,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Minus,
  Table as TableIcon,
  Image as ImageIcon,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Undo2,
  Redo2,
  RotateCcw,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Palette,
  Plus,
  Trash2,
  Rows3,
  Columns3,
} from "lucide-react";
import { request } from "../api";
import { mediaUrl } from "../../../shared/model";
import {
  CODE_LANGUAGES,
  codeHighlightRanges,
  normalizeCodeLang,
} from "../codeHighlight";
import { normalizeTextColor, TEXT_COLORS } from "../textColors";
import { fixLegacyLinks } from "../markdownFix";

type Props = {
  initialValue: string;
  onChange: (value: string) => void;
  onUploading: (busy: boolean) => void;
  onNotify: (text: string) => void;
  onOutlineChange: (headings: { level: number; text: string }[]) => void;
};

type ImageAlign = "left" | "center" | "right";
type ImageMeta = { width?: number; height?: number; align?: ImageAlign };

function parseImageTitle(title: string | undefined | null): ImageMeta {
  const meta: ImageMeta = {};
  for (const part of String(title ?? "").split(/\s+/)) {
    const [key, raw] = part.split("=");
    if (!raw) continue;
    if (key === "w" || key === "h") {
      const value = Number(raw);
      if (Number.isFinite(value) && value > 0) {
        if (key === "w") meta.width = value;
        else meta.height = value;
      }
    }
    if (key === "align" && ["left", "center", "right"].includes(raw)) {
      meta.align = raw as ImageAlign;
    }
  }
  return meta;
}

function buildImageTitle(attrs: Record<string, unknown> | undefined) {
  const width = Number(attrs?.width ?? 0);
  const height = Number(attrs?.height ?? 0);
  const align = String(attrs?.align ?? "left") as ImageAlign;
  return [
    width > 0 ? `w=${Math.round(width)}` : "",
    height > 0 ? `h=${Math.round(height)}` : "",
    align !== "left" ? `align=${align}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** 判断粘贴的纯文本是否含 Markdown 结构（链接/表格），需要走 Markdown 解析而非纯文本粘贴 */
function isMarkdownText(text: string) {
  // Markdown 链接 [文字](url)：避免 Tiptap 把括号转义成 \[..]([url])(url) 的坏格式
  if (/\[[^\]\n]+\]\([^)]+\)/.test(text)) return true;
  // 代码块围栏
  if (/^```/m.test(text)) return true;
  // 公式：行内 $...$ 与独立行 $$...$$（排除纯金额 $100$）
  if (/(?<!\$)\$(?!\d+\$)([^\d$\n][^$\n]*|\d[^$\n]*[^\d\s$])\$(?!\$)/.test(text)) return true;
  if (/\$\$/.test(text)) return true;
  return isMarkdownTable(text);
}

/** 判断粘贴的纯文本是不是一段 Markdown 管道表格：有表头行 + 分隔行。 */
function isMarkdownTable(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return false;
  const separator = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;
  return lines.slice(0, 4).some((line) => separator.test(line) && line.includes("|"));
}

/** 分栏图片之间的横向间距（px），与阅读页保持一致 */
const IMAGE_GAP = 10;

/** 记录每个图片节点视图的 getPos，拖拽落点判断时用来定位节点位置 */
const imagePosGetters = new WeakMap<HTMLElement, () => number | undefined>();

type DropTargetInfo = {
  dom: HTMLElement;
  pos: number;
  side: "left" | "right";
  blocked: boolean;
  self: boolean;
};

/** 行内公式输入规则：优先标准 $...$，并兼容旧习惯 $$...$$（行内） */
const findInlineMathInput = (text: string) => {
  const single = /\$([^$\n]+)\$(?!\$)/g;
  let match = single.exec(text);
  while (match !== null) {
    if (match.index === 0 || text[match.index - 1] !== "$") {
      return { index: match.index, text: match[0], data: { latex: match[1] } };
    }
    match = single.exec(text);
  }
  const double = /\$\$([^$\n]+)\$\$(?!\$)/g;
  match = double.exec(text);
  while (match !== null) {
    // 独占一行的 $$...$$ 交给块公式规则，避免被行内规则抢先吃掉
    const standalone = match.index === 0 && match[0].length === text.length;
    if (!standalone && (match.index === 0 || text[match.index - 1] !== "$")) {
      return { index: match.index, text: match[0], data: { latex: match[1] } };
    }
    match = double.exec(text);
  }
  return null;
};

/** 行内公式：补上标准 $...$ 的即时渲染，兼容 $$...$$；序列化仍是 $...$ */
const BlogInlineMath = InlineMath.extend({
  addInputRules() {
    return [
      new InputRule({
        find: findInlineMathInput,
        handler: ({ state, range, match }) => {
          const latex = (match.data as { latex?: string } | undefined)?.latex;
          if (typeof latex !== "string" || !latex.trim()) return null;
          if (state.selection.$from.parent.type.name === "codeBlock") return null;
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ latex: latex.trim() }),
          );
        },
      }),
    ];
  },
});

/** 独立行公式：官方 BlockMath 的 markdownTokenizer 只支持单行 $$...$$，这里补上多行写法 */
const BlogBlockMath = BlockMath.extend({
  markdownTokenizer: {
    name: "blockMath",
    level: "block",
    start: (src: string) => src.indexOf("$$"),
    tokenize: (src: string) => {
      const single = /^\$\$([^$]+)\$\$/.exec(src);
      if (single) {
        return { type: "blockMath", raw: single[0], latex: single[1].trim() };
      }
      const multi = /^\$\$\s*\n([\s\S]*?)\n\$\$/.exec(src);
      if (multi) {
        return { type: "blockMath", raw: multi[0], latex: multi[1].trim() };
      }
      return undefined;
    },
  },
  addInputRules() {
    return [
      // 独占一行的 $$公式$$ 即时渲染为块公式（官方只支持 $$$公式$$$）
      new InputRule({
        find: /^\$\$([^$\n]+)\$\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1]?.trim();
          if (!latex) return null;
          const $from = state.doc.resolve(range.from);
          const replacement =
            $from.depth > 0 &&
            $from.parent.isTextblock &&
            range.from === $from.start() &&
            range.to === $from.end() &&
            $from.node(-1).canReplaceWith(
              $from.index(-1),
              $from.indexAfter(-1),
              this.type,
            )
              ? { from: $from.before(), to: $from.after() }
              : range;
          state.tr.replaceWith(
            replacement.from,
            replacement.to,
            this.type.create({ latex }),
          );
        },
      }),
      ...(this.parent?.() ?? []),
    ];
  },
});

/** 文字颜色：textStyle mark 携带 color，Markdown 里写成 <span style="color:#hex">…</span> */
const ColoredTextStyle = TextStyle.extend({
  renderMarkdown: (node: any, h: any) => {
    const color = normalizeTextColor(node.attrs?.color);
    if (!color) return h.renderChildren(node);
    return `<span style="color:${color}">${h.renderChildren(node)}</span>`;
  },
});

/** 表格列宽：最小列宽（px），编辑器拖拽与阅读页兜底共用同一口径 */
const MIN_COL_WIDTH = 80;
/** 单元格级对齐/列宽：正文用 <div style="width:120px; text-align:center">…</div> 表达，与阅读页 parseTableCell 对称 */
const CELL_ALIGN_RE = /^<div\b[^>]*\bstyle\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/div>$/i;
function markdownCellMeta(cell: any): {
  align: string | null;
  width: number | null;
  tokens: any[];
} {
  const raw = String(cell.text ?? "").trim();
  const match = CELL_ALIGN_RE.exec(raw);
  if (!match) return { align: null, width: null, tokens: cell.tokens ?? [] };
  const foundAlign = /\btext-align\s*:\s*(left|center|right)\b/i.exec(match[1]);
  const foundWidth = /\bwidth\s*:\s*(\d+)\s*(?:px)?\b/i.exec(match[1]);
  const tokens = Array.isArray(cell.tokens) ? cell.tokens.slice() : [];
  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  if (first?.type === "html" && /<div\b/i.test(String(first.raw ?? first.text ?? ""))) tokens.shift();
  if (last?.type === "html" && /<\/div>/i.test(String(last.raw ?? last.text ?? ""))) tokens.pop();
  return {
    align: foundAlign ? foundAlign[1].toLowerCase() : null,
    width: foundWidth ? parseInt(foundWidth[1], 10) : null,
    tokens,
  };
}
function withCellAlign(Base: typeof TableCell | typeof TableHeader) {
  return Base.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        align: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = (
              element.style.textAlign ||
              element.getAttribute("align") ||
              ""
            )
              .trim()
              .toLowerCase();
            return ["left", "center", "right"].includes(value) ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) =>
            attributes.align
              ? { style: `text-align: ${attributes.align}` }
              : {},
        },
      };
    },
  });
}
const AlignedTableCell = withCellAlign(TableCell);
const AlignedTableHeader = withCellAlign(TableHeader);

const AlignedTable = Table.extend({
  parseMarkdown: (token: any, h: any) => {
    const headerMeta = (token.header ?? []).map((cell: any) =>
      markdownCellMeta(cell),
    );
    const rawWidths: (number | null)[] = headerMeta.map((meta: any) => meta.width);
    const hasAnyWidth = rawWidths.some((w) => typeof w === "number" && w > 0);
    let columnWidths: (number | null)[] = rawWidths.map(() => null);
    if (hasAnyWidth) {
      const sized = rawWidths.filter((w): w is number => typeof w === "number" && w > 0);
      const fallback = Math.max(
        MIN_COL_WIDTH,
        Math.round(sized.reduce((sum, w) => sum + w, 0) / sized.length),
      );
      columnWidths = rawWidths.map((w) =>
        Math.max(MIN_COL_WIDTH, Math.round(w && w > 0 ? w : fallback)),
      );
    }
    const cellAttrs = (align: string | null, width: number | null) => {
      const attrs: Record<string, unknown> = {};
      if (align) attrs.align = align;
      if (width) attrs.colwidth = [width];
      return attrs;
    };
    const rows: any[] = [];
    const headerCells = headerMeta.map((meta: any, index: number) =>
      h.createNode(
        "tableHeader",
        cellAttrs(meta.align, columnWidths[index] ?? null),
        [{ type: "paragraph", content: h.parseInline(meta.tokens) }],
      ),
    );
    if (headerCells.length) rows.push(h.createNode("tableRow", {}, headerCells));
    for (const row of token.rows ?? []) {
      const bodyCells = row.map((cell: any, index: number) => {
        const meta = markdownCellMeta(cell);
        return h.createNode(
          "tableCell",
          cellAttrs(meta.align, columnWidths[index] ?? null),
          [{ type: "paragraph", content: h.parseInline(meta.tokens) }],
        );
      });
      rows.push(h.createNode("tableRow", {}, bodyCells));
    }
    return h.createNode("table", {}, rows);
  },
  renderMarkdown: (node: any, h: any) => {
    const rows: {
      text: string;
      align: string | null;
      isHeader: boolean;
      colwidth: number | null;
    }[][] = [];
    node.content.forEach((rowNode: any) => {
      const cells: {
        text: string;
        align: string | null;
        isHeader: boolean;
        colwidth: number | null;
      }[] = [];
      rowNode.content.forEach((cellNode: any) => {
        const raw = h
          .renderChildren(cellNode.content)
          .replace(/[ \t]*\r?\n[ \t]*/g, "<br>")
          .replace(/\|/g, "\\|")
          .trim();
        const cw = cellNode.attrs?.colwidth;
        const width =
          Array.isArray(cw) && typeof cw[0] === "number" && cw[0] > 0
            ? Math.max(MIN_COL_WIDTH, Math.round(cw[0]))
            : null;
        cells.push({
          text: raw,
          align: cellNode.attrs?.align ?? null,
          isHeader: cellNode.type === "tableHeader",
          colwidth: width,
        });
      });
      rows.push(cells);
    });
    const columnCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
    if (!columnCount) return "";
    // 列宽只写在表头单元格（阅读页只读表头）；表体保留 align
    const headerRow = rows.find((r) => r.some((c) => c.isHeader)) ?? rows[0];
    const columnWidths = Array.from({ length: columnCount }).map((_, i) =>
      headerRow?.[i]?.colwidth ?? null,
    );
    const wrap = (
      cell: { text: string; align: string | null; isHeader: boolean },
      width: number | null,
    ) => {
      const styles: string[] = [];
      if (width) styles.push(`width:${width}px`);
      if (cell.align) styles.push(`text-align:${cell.align}`);
      return styles.length
        ? `<div style="${styles.join("; ")}">${cell.text}</div>`
        : cell.text;
    };
    const colWidths = Array.from({ length: columnCount }).fill(0) as number[];
    rows.forEach((r) =>
      r.forEach((cell, i) => {
        const len = wrap(cell, columnWidths[i]).length;
        if (len > colWidths[i]) colWidths[i] = len;
        if (colWidths[i] < 3) colWidths[i] = 3;
      }),
    );
    const pad = (s: string, w: number) =>
      s + " ".repeat(Math.max(0, w - s.length));
    const hasHeader = rows[0]?.some((c) => c.isHeader) ?? false;
    const headerTexts = Array.from({ length: columnCount }).map((_, i) =>
      hasHeader
        ? wrap(
            rows[0][i] ?? { text: "", align: null, isHeader: true },
            columnWidths[i],
          )
        : "",
    );
    let out = "\n";
    out += `| ${headerTexts.map((t, i) => pad(t, colWidths[i])).join(" | ")} |\n`;
    out += `| ${colWidths.map((w) => "-".repeat(Math.max(3, w))).join(" | ")} |\n`;
    (hasHeader ? rows.slice(1) : rows).forEach((r) => {
      out += `| ${Array.from({ length: columnCount })
        .map((_, i) =>
          pad(
            wrap(
              r[i] ?? { text: "", align: null, isHeader: false },
              null,
            ),
            colWidths[i],
          ),
        )
        .join(" | ")} |\n`;
    });
    return out;
  },
});

/** 代码块：右上角语言入口（下拉 + 直接输入），正文由 Decoration 做语法高亮 */
function buildCodeDecorations(doc: ProseMirrorNode) {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return;
    const code = node.textContent;
    if (!code) return;
    for (const range of codeHighlightRanges(code, node.attrs.language)) {
      decos.push(
        Decoration.inline(pos + 1 + range.from, pos + 1 + range.to, {
          class: range.className,
        }),
      );
    }
  });
  return DecorationSet.create(doc, decos);
}
const codeHighlightKey = new PluginKey<DecorationSet>("codeHighlight");
const CodeHighlight = Extension.create({
  name: "codeHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: codeHighlightKey,
        state: {
          init: (_, { doc }) => buildCodeDecorations(doc),
          apply: (tr, value) =>
            tr.docChanged
              ? buildCodeDecorations(tr.doc)
              : value.map(tr.mapping, tr.doc),
        },
        props: {
          decorations: (state) => codeHighlightKey.getState(state),
        },
      }),
    ];
  },
});
type LangControlStorage = {
  open: (pos: number, lang: string, rect: DOMRect) => void;
};
const CodeBlockLangControl = Extension.create<LangControlStorage>({
  name: "codeBlockLangControl",
  addStorage() {
    return { open: () => {} };
  },
});
const CodeBlockView = CodeBlock.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const wrapper = document.createElement("div");
      wrapper.className = "ttp-code-block";
      const head = document.createElement("div");
      head.className = "ttp-code-head";
      const label = document.createElement("button");
      label.type = "button";
      label.className = "ttp-code-lang-btn";
      let currentLanguage = String(node.attrs.language || "");
      label.addEventListener("mousedown", (e) => e.preventDefault());
      label.addEventListener("click", () => {
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (typeof pos === "number") {
          (editor.storage as unknown as { codeBlockLangControl: LangControlStorage })
            .codeBlockLangControl.open(
              pos,
              currentLanguage,
              label.getBoundingClientRect(),
            );
        }
      });
      head.append(label);
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      pre.appendChild(code);
      wrapper.append(head, pre);
      const syncLabel = (current: ProseMirrorNode) => {
        const lang = String(current.attrs.language || "");
        currentLanguage = lang;
        label.textContent = lang || "选择语言";
        label.classList.toggle("is-set", Boolean(lang));
      };
      syncLabel(node);
      return {
        dom: wrapper,
        contentDOM: code,
        stopEvent: (event) => head.contains(event.target as Node),
        update: (updated: ProseMirrorNode) => {
          syncLabel(updated);
          return true;
        },
      };
    };
  },
});

/** 从节点 decoration 属性里读出分栏参数（由 ImageRowLayout 插件挂上） */
function readGridDecorations(decorations: readonly Decoration[]) {
  let cols = 0;
  let last = true;
  for (const deco of decorations) {
    const attrs = (
      deco as unknown as { type?: { attrs?: Record<string, unknown> | null } }
    ).type?.attrs;
    if (!attrs || attrs["data-cols"] == null) continue;
    cols = Number(attrs["data-cols"]) || 0;
    last = attrs["data-last"] === "1";
  }
  return { cols: cols >= 2 ? cols : 0, last };
}

const AlignedImage = TiptapImage.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      align: {
        default: "left",
        parseHTML: (element) => element.getAttribute("data-align") || "left",
        renderHTML: (attributes) =>
          attributes.align && attributes.align !== "left"
            ? { "data-align": attributes.align }
            : {},
      },
    };
  },
  parseMarkdown: (token: any, helpers: any) => {
    const title = String(token.title ?? "");
    return helpers.createNode("image", {
      src: token.href,
      alt: token.text,
      title,
      ...parseImageTitle(title),
    });
  },
  renderMarkdown: (node: any) => {
    const src = node.attrs?.src ?? "";
    const alt = String(node.attrs?.alt ?? "");
    const title = buildImageTitle(node.attrs).replace(/["\\]/g, "\\$&");
    return title ? `![${alt}](${src} "${title}")` : `![${alt}](${src})`;
  },
  // 自定义图片节点视图：
  // - 单图：可拖右下角缩放、左/中/右对齐（保留原有能力）
  // - 连续多张（≥2）：自动并排成等宽分栏，禁止单独缩放，可整张拖动
  addNodeView() {
    return ({ node, editor, getPos, decorations }: NodeViewRendererProps) => {
      const dom = document.createElement("div");
      dom.className = "ttp-img";
      dom.draggable = true;
      dom.dataset.node = "image";

      const img = document.createElement("img");
      img.draggable = false;
      dom.appendChild(img);

      const handle = document.createElement("span");
      handle.className = "ttp-img-handle";
      handle.title = "拖动右下角缩放";
      handle.setAttribute("aria-hidden", "true");
      dom.appendChild(handle);

      imagePosGetters.set(dom, getPos);

      let currentNode = node;
      let dragState: {
        startX: number;
        width: number;
        ratio: number;
      } | null = null;

      const applyNodeAttrs = () => {
        const src = String(currentNode.attrs.src ?? "");
        if (img.getAttribute("src") !== src) img.src = src;
        img.alt = String(currentNode.attrs.alt ?? "");
        const title = String(currentNode.attrs.title ?? "");
        if (title) img.title = title;
        else img.removeAttribute("title");
        dom.dataset.align = String(currentNode.attrs.align ?? "left");
        if (!dom.classList.contains("is-grid")) {
          const width = Number(currentNode.attrs.width ?? 0);
          const height = Number(currentNode.attrs.height ?? 0);
          img.style.width = width > 0 ? `${width}px` : "";
          img.style.height = height > 0 ? `${height}px` : "";
        }
      };

      const applyDecorations = (decos: readonly Decoration[]) => {
        const { cols, last } = readGridDecorations(decos);
        dom.classList.toggle("is-grid", cols > 0);
        if (cols > 0) {
          dom.dataset.cols = String(cols);
          dom.style.width = `calc((100% - ${(cols - 1) * IMAGE_GAP}px) / ${cols})`;
          dom.style.marginRight = last ? "0px" : `${IMAGE_GAP}px`;
          img.style.width = "";
          img.style.height = "";
        } else {
          delete dom.dataset.cols;
          dom.style.width = "";
          dom.style.marginRight = "";
          img.style.width = "";
          img.style.height = "";
        }
        applyNodeAttrs();
      };

      const onPointerMove = (event: PointerEvent) => {
        if (!dragState) return;
        event.preventDefault();
        const hostWidth = dom.parentElement?.clientWidth ?? 900;
        const nextWidth = Math.min(
          Math.max(120, hostWidth),
          Math.max(120, dragState.width + (event.clientX - dragState.startX)),
        );
        img.style.width = `${Math.round(nextWidth)}px`;
        img.style.height = `${Math.round(nextWidth / dragState.ratio)}px`;
      };

      const onPointerUp = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        if (!dragState) return;
        dragState = null;
        const width = parseFloat(img.style.width);
        const height = parseFloat(img.style.height);
        if (!Number.isFinite(width) || !Number.isFinite(height)) return;
        const pos = getPos();
        if (typeof pos !== "number") return;
        editor
          .chain()
          .setNodeSelection(pos)
          .updateAttributes("image", {
            width: Math.round(width),
            height: Math.round(height),
          })
          .run();
      };

      const onHandleDown = (event: PointerEvent) => {
        if (dom.classList.contains("is-grid")) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = img.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        // 先切回像素尺寸，避免百分比/自然尺寸在拖动时跳变
        img.style.width = `${Math.round(rect.width)}px`;
        img.style.height = `${Math.round(rect.height)}px`;
        dragState = {
          startX: event.clientX,
          width: rect.width,
          ratio: rect.width / rect.height,
        };
        window.addEventListener("pointermove", onPointerMove);
        window.addEventListener("pointerup", onPointerUp);
      };

      handle.addEventListener("pointerdown", onHandleDown);
      handle.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });

      applyDecorations(decorations);

      return {
        dom,
        update: (updatedNode: ProseMirrorNode, nextDecos: readonly Decoration[]) => {
          if (updatedNode.type !== currentNode.type) return false;
          currentNode = updatedNode;
          applyDecorations(nextDecos);
          return true;
        },
        selectNode: () => dom.classList.add("is-selected"),
        deselectNode: () => dom.classList.remove("is-selected"),
        stopEvent: (event: Event) =>
          event.target instanceof Node && handle.contains(event.target),
        ignoreMutation: () => true,
        destroy: () => {
          imagePosGetters.delete(dom);
          window.removeEventListener("pointermove", onPointerMove);
          window.removeEventListener("pointerup", onPointerUp);
        },
      };
    };
  },
});

/**
 * 相邻图片自动分栏：把文档里连续出现的图片节点按最多 4 张一行切分，
 * 给同一行的每张图挂上列数与宽度信息（渲染在编辑区里就是并排等宽）。
 */
const ImageRowLayout = Extension.create({
  name: "imageRowLayout",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("imageRowLayout"),
        props: {
          decorations(state) {
            const decos: Decoration[] = [];
            let run: { pos: number; size: number }[] = [];
            const flush = () => {
              for (let start = 0; start < run.length; start += 4) {
                const row = run.slice(start, start + 4);
                if (row.length < 2) continue;
                row.forEach((item, index) => {
                  decos.push(
                    Decoration.node(item.pos, item.pos + item.size, {
                      "data-cols": String(row.length),
                      "data-last": index === row.length - 1 ? "1" : "0",
                    }),
                  );
                });
              }
              run = [];
            };
            state.doc.forEach((child, offset) => {
              if (child.type.name === "image") {
                run.push({ pos: offset, size: child.nodeSize });
              } else {
                flush();
              }
            });
            flush();
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

/** 当前拖拽的是不是一张图片 */
function isDraggingImage(view: EditorView) {
  const dragging = view.dragging as null | { slice?: Slice };
  if (!dragging?.slice) return false;
  const { content } = dragging.slice;
  return content.childCount === 1 && content.firstChild?.type.name === "image";
}

/** 光标落在哪张图片上、应该插到它的左边还是右边、该行是否已满 4 张 */
function findImageDropTarget(
  view: EditorView,
  clientX: number,
  clientY: number,
): DropTargetInfo | null {
  const hit = document.elementFromPoint(clientX, clientY);
  const dom =
    hit instanceof Element ? (hit.closest(".ttp-img") as HTMLElement | null) : null;
  if (!dom || !view.dom.contains(dom)) return null;
  const pos = imagePosGetters.get(dom)?.();
  if (typeof pos !== "number") return null;
  const doc = view.state.doc;
  const children: { pos: number; isImage: boolean }[] = [];
  doc.forEach((child, offset) =>
    children.push({ pos: offset, isImage: child.type.name === "image" }),
  );
  const index = children.findIndex((item) => item.pos === pos);
  if (index < 0 || !children[index].isImage) return null;
  let first = index;
  let last = index;
  while (
    first > 0 &&
    children[first - 1].isImage &&
    children[first - 1].pos + 1 === children[first].pos
  )
    first--;
  while (
    last < children.length - 1 &&
    children[last + 1].isImage &&
    children[last + 1].pos === children[last].pos + 1
  )
    last++;
  const runIndex = index - first;
  const rowStart = first + Math.floor(runIndex / 4) * 4;
  const rowCount = Math.min(
    4,
    last - first + 1 - Math.floor(runIndex / 4) * 4,
  );
  const rowEnd = rowStart + rowCount;
  const dragging = view.dragging as null | { node?: NodeSelection };
  const dragged = dragging?.node;
  const draggedPos = dragged && typeof dragged.from === "number" ? dragged.from : null;
  const draggedIndex =
    draggedPos == null ? -1 : children.findIndex((item) => item.pos === draggedPos);
  const sameRow = draggedIndex >= rowStart && draggedIndex < rowEnd;
  const rect = dom.getBoundingClientRect();
  return {
    dom,
    pos,
    side: clientX < rect.left + rect.width / 2 ? "left" : "right",
    blocked: rowCount >= 4 && !sameRow,
    self: draggedPos === pos,
  };
}

/** 显示/清除插入位指示条：左半边亮左线，右半边亮右线 */
function setDropIndicator(view: EditorView, target: DropTargetInfo | null) {
  const active = target && !target.blocked && !target.self ? target : null;
  view.dom.querySelectorAll<HTMLElement>(".ttp-img[data-drop]").forEach((el) => {
    if (!active || el !== active.dom) el.removeAttribute("data-drop");
  });
  if (active) active.dom.dataset.drop = active.side;
}

/** 当前选中的是不是分栏里的一张图（分栏内不允许单独调大小/对齐） */
function selectionInImageRow(state: { doc: ProseMirrorNode; selection: { from: number; to: number; empty: boolean } }) {
  if (state.selection.empty) return false;
  const pos = state.selection.from;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "image") return false;
  const children: { pos: number; isImage: boolean }[] = [];
  state.doc.forEach((child, offset) =>
    children.push({ pos: offset, isImage: child.type.name === "image" }),
  );
  const index = children.findIndex((child) => child.pos === pos);
  if (index < 0) return false;
  let first = index;
  let last = index;
  while (
    first > 0 &&
    children[first - 1].isImage &&
    children[first - 1].pos + 1 === children[first].pos
  )
    first--;
  while (
    last < children.length - 1 &&
    children[last + 1].isImage &&
    children[last + 1].pos === children[last].pos + 1
  )
    last++;
  // 每 4 张一行切分，看当前图所在的那一行是不是 ≥2 张（是则处于分栏中）
  const rowStart = first + Math.floor((index - first) / 4) * 4;
  const rowEnd = Math.min(last, rowStart + 3);
  return rowEnd - rowStart + 1 >= 2;
}

function ToolButton({
  active,
  disabled,
  title,
  onClick,
  children,
  className,
}: {
  active?: boolean;
  disabled?: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`ttp-tb${active ? " active" : ""}${className ? ` ${className}` : ""}`}
      title={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export default function TiptapEditorBox({
  initialValue,
  onChange,
  onUploading,
  onNotify,
  onOutlineChange,
}: Props) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onOutlineRef = useRef(onOutlineChange);
  onOutlineRef.current = onOutlineChange;
  const onUploadingRef = useRef(onUploading);
  onUploadingRef.current = onUploading;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const [chars, setChars] = useState(0);

  const uploadImage = async (file: File) => {
    onUploadingRef.current(true);
    try {
      const data = new FormData();
      data.append("file", file);
      const media = await request<{ id: string }>("/api/media?kind=image", {
        method: "POST",
        body: data,
      });
      return mediaUrl(media.id);
    } catch (error) {
      onNotifyRef.current(`图片没存上：${(error as Error).message}`);
      return "";
    } finally {
      onUploadingRef.current(false);
    }
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ underline: false, link: false, codeBlock: false }),
      CodeBlockView,
      CodeBlockLangControl,
      CodeHighlight,
      Underline,
      Link.configure({ openOnClick: false, autolink: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      ColoredTextStyle,
      Color,
      Highlight,
      BlogBlockMath.configure({
        katexOptions: { throwOnError: false, displayMode: true, strict: false },
      }),
      BlogInlineMath.configure({
        katexOptions: { throwOnError: false, displayMode: false, strict: false },
      }),
      Superscript,
      Subscript,
      TaskList,
      TaskItem.configure({ nested: true }),
      AlignedTable.configure({
        resizable: true,
        cellMinWidth: MIN_COL_WIDTH,
      }),
      TableRow,
      AlignedTableHeader,
      AlignedTableCell,
      AlignedImage,
      ImageRowLayout,
      Placeholder.configure({
        placeholder:
          "在这里写文章。输入 / 唤起命令，Ctrl+Alt+1~6 变标题，Ctrl+V 粘贴图片。",
      }),
      CharacterCount,
      Markdown,
    ],
    contentType: "markdown",
    content: fixLegacyLinks(initialValue),
    editorProps: {
      attributes: { class: "ttp-prose" },
      handlePaste: (_view, event) => {
        const items = Array.from(event.clipboardData?.items ?? []);
        const images = items.filter((it) => it.type.startsWith("image/"));
        if (images.length) {
          event.preventDefault();
          const files = images
            .map((it) => it.getAsFile())
            .filter((f): f is File => !!f);
          void (async () => {
            for (const file of files) {
              const url = await uploadImage(file);
              if (url && editor?.isDestroyed !== true) {
                editor
                  ?.chain()
                  .focus()
                  .insertContent({
                    type: "image",
                    attrs: { src: url, alt: file.name, align: "left" },
                  })
                  .run();
              }
            }
          })();
          return true;
        }
        // 粘贴纯文本 Markdown（表格 / 链接）时，交给 Markdown 解析器还原成真正的节点，
        // 否则管道符表格、[文字](url) 链接会以转义后的字符粘进来且无法编辑。
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (text && isMarkdownText(text)) {
          event.preventDefault();
          editor
            ?.chain()
            .focus()
            .insertContent(text.trim(), { contentType: "markdown" })
            .run();
          return true;
        }
        return false;
      },
      handleDOMEvents: {
        dragover: (view, event) => {
          const dragEvent = event as DragEvent;
          if (!isDraggingImage(view)) return false;
          const target = findImageDropTarget(view, dragEvent.clientX, dragEvent.clientY);
          setDropIndicator(view, target);
          if (dragEvent.dataTransfer) {
            dragEvent.dataTransfer.dropEffect =
              target && !target.blocked && !target.self ? "move" : "none";
          }
          return false;
        },
        dragleave: (view, event) => {
          const related = (event as DragEvent).relatedTarget as Node | null;
          if (!related || !view.dom.contains(related)) setDropIndicator(view, null);
          return false;
        },
        dragend: (view) => {
          setDropIndicator(view, null);
          return false;
        },
      },
      // 把文档里已有的图片拖到另一张图片上：自动贴到它的左/右并排成栏（最多 4 栏）
      handleDrop: (view, event, slice, moved) => {
        setDropIndicator(view, null);
        if (!isDraggingImage(view)) return false;
        const dragEvent = event as DragEvent;
        const target = findImageDropTarget(view, dragEvent.clientX, dragEvent.clientY);
        if (!target) return false;
        // 拖回自己身上、或目标所在行已经满 4 张：吞掉这次落点，不改文档
        if (target.self || target.blocked) return true;
        const imageNode = slice.content.firstChild;
        if (!imageNode || imageNode.type.name !== "image") return false;
        const dragging = view.dragging as null | { node?: NodeSelection };
        const tr = view.state.tr;
        if (moved) {
          if (dragging?.node) {
            dragging.node.replace(tr);
          } else if (!view.state.selection.empty) {
            tr.deleteSelection();
          } else {
            return false;
          }
        }
        let insertPos = target.side === "left" ? target.pos : target.pos + 1;
        insertPos = tr.mapping.map(insertPos);
        tr.replaceRangeWith(insertPos, insertPos, imageNode);
        tr.setSelection(NodeSelection.create(tr.doc, insertPos));
        view.dispatch(tr.scrollIntoView().setMeta("uiEvent", "drop"));
        view.focus();
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      onChangeRef.current(editor.getMarkdown());
    },
  });

  const [langPop, setLangPop] = useState<{
    pos: number;
    lang: string;
    top: number;
    left: number;
  } | null>(null);
  const [colorPop, setColorPop] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [spellcheck, setSpellcheck] = useState(() => {
    try {
      return window.localStorage.getItem("daoyiblog:spellcheck") === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!editor) return;
    (editor.storage as unknown as { codeBlockLangControl: LangControlStorage })
      .codeBlockLangControl.open = (pos, lang, rect) => {
        setLangPop({
          pos,
          lang,
          top: rect.bottom + 6,
          left: Math.min(rect.left, window.innerWidth - 236),
        });
      };
    const close = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest(".ttp-code-lang-pop, .ttp-code-lang-btn"))
        setLangPop(null);
      if (!target.closest(".ttp-color-pop, .ttp-color-btn")) setColorPop(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [editor]);
  useEffect(() => {
    if (!editor) return;
    editor.view.dom.setAttribute("spellcheck", spellcheck ? "true" : "false");
    try {
      window.localStorage.setItem("daoyiblog:spellcheck", String(spellcheck));
    } catch {
      // localStorage 不可用时只影响记忆
    }
  }, [editor, spellcheck]);
  const applyCodeLanguage = (value: string) => {
    if (!langPop || !editor) return;
    editor
      .chain()
      .focus()
      .setNodeSelection(langPop.pos)
      .updateAttributes("codeBlock", {
        language: normalizeCodeLang(value) || null,
      })
      .run();
    setLangPop(null);
  };
  const currentTextColor = String(
    editor?.getAttributes("textStyle").color ?? "",
  ).toLowerCase();
  const applyTextColor = (value: string | null) => {
    if (!editor) return;
    if (value) editor.chain().focus().setColor(value).run();
    else editor.chain().focus().unsetColor().run();
    setColorPop(null);
  };
  const openColorPop = (anchor: HTMLElement | null) => {
    const rect = anchor?.getBoundingClientRect();
    setColorPop({
      top: rect ? rect.bottom + 6 : 120,
      left: rect
        ? Math.max(8, Math.min(rect.left - 90, window.innerWidth - 260))
        : 120,
    });
  };

  // 大纲 + 字数：随文档变化刷新。
  useEffect(() => {
    if (!editor) return;
    const refresh = () => {
      const heads: { level: number; text: string }[] = [];
      editor.state.doc.descendants((node) => {
        if (node.type.name === "heading") {
          heads.push({
            level: (node.attrs.level as number) ?? 1,
            text: node.textContent,
          });
        }
      });
      onOutlineRef.current(heads);
      setChars(editor.storage.characterCount.characters());
    };
    refresh();
    editor.on("update", refresh);
    return () => {
      editor.off("update", refresh);
    };
  }, [editor]);

  if (!editor) return <div className="ttp-editor ttp-loading">编辑器加载中…</div>;

  const addImage = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void (async () => {
        const url = await uploadImage(file);
        if (url) {
          editor
            .chain()
            .focus()
            .insertContent({
              type: "image",
              attrs: { src: url, alt: file.name, align: "left" },
            })
            .run();
        }
      })();
    };
    input.click();
  };

  const setLink = () => {
    const previous = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("输入链接地址", previous ?? "https://");
    if (url === null) return;
    if (url.trim() === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  };

  const headingLevel = [1, 2, 3, 4, 5, 6].find((l) =>
    editor.isActive("heading", { level: l }),
  );
  const tableActive = editor.isActive("table");
  const resetTableWidths = () => {
    const { state, view } = editor;
    const { $from } = state.selection;
    let tableDepth = -1;
    for (let depth = $from.depth; depth > 0; depth--) {
      if ($from.node(depth).type.name === "table") {
        tableDepth = depth;
        break;
      }
    }
    if (tableDepth < 0) return;
    const start = $from.before(tableDepth);
    const end = $from.after(tableDepth);
    const tr = state.tr;
    let changed = false;
    state.doc.nodesBetween(start, end, (node, pos) => {
      if (node.type.name !== "tableCell" && node.type.name !== "tableHeader")
        return;
      if (node.attrs.colwidth) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, colwidth: null });
        changed = true;
      }
    });
    if (changed) view.dispatch(tr);
  };
  const imageSelected = editor.isActive("image");
  const imageInRow = imageSelected && selectionInImageRow(editor.state);
  const imageAlign = String(editor.getAttributes("image").align ?? "left");
  const setImageAlign = (align: ImageAlign) => {
    if (!imageSelected) return;
    editor.chain().focus().updateAttributes("image", { align }).run();
  };
  const resetImageSize = () => {
    if (!imageSelected) return;
    editor
      .chain()
      .focus()
      .updateAttributes("image", { width: null, height: null, align: "left" })
      .run();
  };
  const inTableCell =
    editor.isActive("tableCell") || editor.isActive("tableHeader");
  const alignActive = (value: string) =>
    editor.isActive({ textAlign: value }) ||
    editor.isActive("tableCell", { align: value }) ||
    editor.isActive("tableHeader", { align: value });
  const applyAlign = (value: string) => {
    if (inTableCell) {
      editor
        .chain()
        .focus()
        .updateAttributes("tableCell", { align: value })
        .updateAttributes("tableHeader", { align: value })
        .run();
    } else {
      editor.chain().focus().setTextAlign(value).run();
    }
  };

  return (
    <div className="ttp-editor">
      <div className="ttp-toolbar">
        <div className="ttp-tb-group">
          <ToolButton
            title="撤销 (Ctrl+Z)"
            onClick={() => editor.chain().focus().undo().run()}
          >
            <Undo2 size={17} />
          </ToolButton>
          <ToolButton
            title="重做 (Ctrl+Shift+Z)"
            onClick={() => editor.chain().focus().redo().run()}
          >
            <Redo2 size={17} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title="正文"
            active={editor.isActive("paragraph")}
            onClick={() => editor.chain().focus().setParagraph().run()}
          >
            <span className="ttp-tb-text">正文</span>
          </ToolButton>
          <ToolButton
            title="一级标题 (Ctrl+Alt+1)"
            active={headingLevel === 1}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 1 }).run()
            }
          >
            <Heading1 size={17} />
          </ToolButton>
          <ToolButton
            title="二级标题 (Ctrl+Alt+2)"
            active={headingLevel === 2}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
          >
            <Heading2 size={17} />
          </ToolButton>
          <ToolButton
            title="三级标题 (Ctrl+Alt+3)"
            active={headingLevel === 3}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
          >
            <Heading3 size={17} />
          </ToolButton>
          <ToolButton
            title="四级标题 (Ctrl+Alt+4)"
            active={headingLevel === 4}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 4 }).run()
            }
          >
            <Heading4 size={17} />
          </ToolButton>
          <ToolButton
            title="五级标题 (Ctrl+Alt+5)"
            active={headingLevel === 5}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 5 }).run()
            }
          >
            <Heading5 size={17} />
          </ToolButton>
          <ToolButton
            title="六级标题 (Ctrl+Alt+6)"
            active={headingLevel === 6}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 6 }).run()
            }
          >
            <Heading6 size={17} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title="加粗 (Ctrl+B)"
            active={editor.isActive("bold")}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold size={16} />
          </ToolButton>
          <ToolButton
            title="斜体 (Ctrl+I)"
            active={editor.isActive("italic")}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic size={16} />
          </ToolButton>
          <ToolButton
            title="下划线 (Ctrl+U)"
            active={editor.isActive("underline")}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon size={16} />
          </ToolButton>
          <ToolButton
            title="删除线"
            active={editor.isActive("strike")}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <Strikethrough size={16} />
          </ToolButton>
          <ToolButton
            title="高亮"
            active={editor.isActive("highlight")}
            onClick={() => editor.chain().focus().toggleHighlight().run()}
          >
            <Highlighter size={16} />
          </ToolButton>
          <ToolButton
            title="字体颜色"
            className="ttp-color-btn"
            active={Boolean(currentTextColor)}
            onClick={() =>
              openColorPop(document.querySelector<HTMLElement>(".ttp-color-btn"))
            }
          >
            <Palette size={16} />
          </ToolButton>
          <ToolButton
            title="行内代码"
            active={editor.isActive("code")}
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Code size={16} />
          </ToolButton>
          <ToolButton
            title="插入行内公式（$...$）"
            onClick={() => {
              const latex = window.prompt("行内公式（LaTeX）", "a+b=c");
              if (latex?.trim())
                editor
                  .chain()
                  .focus()
                  .insertContent({
                    type: "inlineMath",
                    attrs: { latex: latex.trim() },
                  })
                  .run();
            }}
          >
            <span className="ttp-tb-text">行内公式</span>
          </ToolButton>
          <ToolButton
            title="插入独立行公式（$$...$$）"
            onClick={() => {
              const latex = window.prompt("独立行公式（LaTeX，可多行）", "a+b=c");
              if (latex?.trim())
                editor
                  .chain()
                  .focus()
                  .insertContent({
                    type: "blockMath",
                    attrs: { latex: latex.trim() },
                  })
                  .run();
            }}
          >
            <span className="ttp-tb-text">独立公式</span>
          </ToolButton>
          <ToolButton
            title="链接"
            active={editor.isActive("link")}
            onClick={setLink}
          >
            <Link2 size={16} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title="无序列表"
            active={editor.isActive("bulletList")}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List size={17} />
          </ToolButton>
          <ToolButton
            title="有序列表"
            active={editor.isActive("orderedList")}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered size={17} />
          </ToolButton>
          <ToolButton
            title="任务列表"
            active={editor.isActive("taskList")}
            onClick={() => editor.chain().focus().toggleTaskList().run()}
          >
            <ListChecks size={17} />
          </ToolButton>
          <ToolButton
            title="引用"
            active={editor.isActive("blockquote")}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            <Quote size={16} />
          </ToolButton>
          <ToolButton
            title="分割线"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
          >
            <Minus size={16} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title="插入表格"
            active={tableActive}
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
          >
            <TableIcon size={16} />
          </ToolButton>
          {tableActive && (
            <>
              <ToolButton
                title="在下方加一行"
                onClick={() => editor.chain().focus().addRowAfter().run()}
              >
                <Rows3 size={16} />
              </ToolButton>
              <ToolButton
                title="在右侧加一列"
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              >
                <Columns3 size={16} />
              </ToolButton>
              <ToolButton
                title="删除当前行"
                onClick={() => editor.chain().focus().deleteRow().run()}
              >
                <span className="ttp-tb-text">删行</span>
              </ToolButton>
              <ToolButton
                title="删除当前列"
                onClick={() => editor.chain().focus().deleteColumn().run()}
              >
                <span className="ttp-tb-text">删列</span>
              </ToolButton>
              <ToolButton
                title="删除整个表格"
                onClick={() => editor.chain().focus().deleteTable().run()}
              >
                <Trash2 size={16} />
              </ToolButton>
              <ToolButton title="重置列宽（恢复自动布局）" onClick={resetTableWidths}>
                <span className="ttp-tb-text">重置列宽</span>
              </ToolButton>
            </>
          )}
        </div>
        <div className="ttp-tb-group">
          <ToolButton title="插入图片（再拖动到另一张图上即可并排分栏）" onClick={addImage}>
            <ImageIcon size={16} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title={imageInRow ? "分栏里的图片按栏等宽，不能单独调对齐" : "图片左对齐"}
            disabled={imageInRow}
            active={imageSelected && imageAlign === "left"}
            onClick={() => setImageAlign("left")}
          >
            <AlignLeft size={16} />
          </ToolButton>
          <ToolButton
            title={imageInRow ? "分栏里的图片按栏等宽，不能单独调对齐" : "图片居中"}
            disabled={imageInRow}
            active={imageSelected && imageAlign === "center"}
            onClick={() => setImageAlign("center")}
          >
            <AlignCenter size={16} />
          </ToolButton>
          <ToolButton
            title={imageInRow ? "分栏里的图片按栏等宽，不能单独调对齐" : "图片右对齐"}
            disabled={imageInRow}
            active={imageSelected && imageAlign === "right"}
            onClick={() => setImageAlign("right")}
          >
            <AlignRight size={16} />
          </ToolButton>
          <ToolButton
            title={imageInRow ? "分栏里的图片按栏平均分宽，不能单独调整大小" : "图片恢复原尺寸"}
            disabled={imageInRow}
            onClick={resetImageSize}
          >
            <RotateCcw size={15} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title="左对齐"
            active={alignActive("left")}
            onClick={() => applyAlign("left")}
          >
            <AlignLeft size={16} />
          </ToolButton>
          <ToolButton
            title="居中"
            active={alignActive("center")}
            onClick={() => applyAlign("center")}
          >
            <AlignCenter size={16} />
          </ToolButton>
          <ToolButton
            title="右对齐"
            active={alignActive("right")}
            onClick={() => applyAlign("right")}
          >
            <AlignRight size={16} />
          </ToolButton>
        </div>
      </div>

      <BubbleMenu editor={editor} className="ttp-bubble">
        <ToolButton
          title="加粗"
          active={editor.isActive("bold")}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold size={15} />
        </ToolButton>
        <ToolButton
          title="斜体"
          active={editor.isActive("italic")}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic size={15} />
        </ToolButton>
        <ToolButton
          title="下划线"
          active={editor.isActive("underline")}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <UnderlineIcon size={15} />
        </ToolButton>
        <ToolButton
          title="高亮"
          active={editor.isActive("highlight")}
          onClick={() => editor.chain().focus().toggleHighlight().run()}
        >
          <Highlighter size={15} />
        </ToolButton>
        <ToolButton title="链接" onClick={setLink}>
          <Link2 size={15} />
        </ToolButton>
      </BubbleMenu>

      <EditorContent editor={editor} className="ttp-content" />

      <div className="ttp-statusbar">
        <span>{chars} 字</span>
        <div className="ttp-status-right">
          <span className="ttp-status-hint">
            把图片拖到另一张图上即可并排分栏（最多 4 栏）· 单图可拖右下角缩放 · Ctrl+V 粘贴图片
          </span>
          <button
            type="button"
            className={`ttp-spell-toggle${spellcheck ? " active" : ""}`}
            onClick={() => setSpellcheck((value) => !value)}
            title="拼写检查开关（浏览器红色波浪线）"
            aria-pressed={spellcheck}
          >
            拼写检查：{spellcheck ? "开" : "关"}
          </button>
        </div>
      </div>
      {colorPop && (
        <div
          className="ttp-color-pop"
          style={{ position: "fixed", top: colorPop.top, left: colorPop.left }}
        >
          {TEXT_COLORS.map((item) => {
            const active = item.value
              ? currentTextColor === item.value.toLowerCase()
              : !currentTextColor;
            return (
              <button
                key={item.name}
                type="button"
                title={item.name}
                className={`ttp-color-swatch${active ? " active" : ""}`}
                onClick={() => applyTextColor(item.value)}
              >
                <i style={{ color: item.value ?? "#20221e" }}>A</i>
                <span>{item.name}</span>
              </button>
            );
          })}
        </div>
      )}
      {langPop && (
        <div
          className="ttp-code-lang-pop"
          style={{ position: "fixed", top: langPop.top, left: langPop.left }}
        >
          <input
            autoFocus
            aria-label="代码语言"
            placeholder="直接输入语言，如 python"
            defaultValue={langPop.lang}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyCodeLanguage(event.currentTarget.value);
              } else if (event.key === "Escape") {
                event.preventDefault();
                setLangPop(null);
              }
            }}
          />
          <div className="ttp-code-lang-options">
            {CODE_LANGUAGES.map((lang) => (
              <button key={lang} type="button" onClick={() => applyCodeLanguage(lang)}>
                {lang}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
