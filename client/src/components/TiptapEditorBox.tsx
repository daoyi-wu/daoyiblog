import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { StarterKit } from "@tiptap/starter-kit";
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
  Plus,
  Trash2,
  Rows3,
  Columns3,
  Images,
} from "lucide-react";
import { request } from "../api";
import { mediaUrl } from "../../../shared/model";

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
}).configure({
  resize: {
    enabled: true,
    directions: ["bottom-right"],
    minWidth: 120,
    minHeight: 80,
    alwaysPreserveAspectRatio: true,
  },
});

function ToolButton({
  active,
  title,
  onClick,
  children,
}: {
  active?: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`ttp-tb${active ? " active" : ""}`}
      title={title}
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
      StarterKit.configure({ underline: false, link: false }),
      Underline,
      Link.configure({ openOnClick: false, autolink: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Highlight,
      Superscript,
      Subscript,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      AlignedImage,
      Placeholder.configure({
        placeholder:
          "在这里写文章。输入 / 唤起命令，Ctrl+1 变一级标题，Ctrl+V 粘贴图片。",
      }),
      CharacterCount,
      Markdown,
    ],
    contentType: "markdown",
    content: initialValue,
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
    },
    onUpdate: ({ editor }) => {
      onChangeRef.current(editor.getMarkdown());
    },
  });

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

  const addImageGrid = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = () => {
      const files = Array.from(input.files ?? []).slice(0, 4);
      if (!files.length) return;
      void (async () => {
        const uploaded: { url: string; name: string }[] = [];
        for (const file of files) {
          const url = await uploadImage(file);
          if (url) uploaded.push({ url, name: file.name });
        }
        if (uploaded.length && editor?.isDestroyed !== true) {
          // 每张图片各占一个段落；保存后 getMarkdown() 写成连续图片行，
          // 阅读页据此渲染成一行网格。一次性插入完整节点数组，避免链式插入位置错乱。
          const nodes = uploaded.flatMap((item) => [
            {
              type: "image",
              attrs: { src: item.url, alt: item.name, align: "left" },
            },
            { type: "paragraph" },
          ]);
          editor.chain().focus().insertContent(nodes).run();
          onNotifyRef.current(
            uploaded.length < 2
              ? "已插入 1 张图片；再多放几张就会排成一行网格。"
              : `已插入 ${uploaded.length} 张图片，阅读页会排成一行网格。`,
          );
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

  const headingLevel = [1, 2, 3].find((l) =>
    editor.isActive("heading", { level: l }),
  );
  const tableActive = editor.isActive("table");
  const imageSelected = editor.isActive("image");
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
            title="一级标题 (Ctrl+1)"
            active={headingLevel === 1}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 1 }).run()
            }
          >
            <Heading1 size={17} />
          </ToolButton>
          <ToolButton
            title="二级标题 (Ctrl+2)"
            active={headingLevel === 2}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
          >
            <Heading2 size={17} />
          </ToolButton>
          <ToolButton
            title="三级标题 (Ctrl+3)"
            active={headingLevel === 3}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
          >
            <Heading3 size={17} />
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
            title="行内代码"
            active={editor.isActive("code")}
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Code size={16} />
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
            </>
          )}
        </div>
        <div className="ttp-tb-group">
          <ToolButton title="插入图片" onClick={addImage}>
            <ImageIcon size={16} />
          </ToolButton>
          <ToolButton title="插入图片网格（一次最多4张，横排对齐）" onClick={addImageGrid}>
            <Images size={16} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title="图片左对齐"
            active={imageSelected && imageAlign === "left"}
            onClick={() => setImageAlign("left")}
          >
            <AlignLeft size={16} />
          </ToolButton>
          <ToolButton
            title="图片居中"
            active={imageSelected && imageAlign === "center"}
            onClick={() => setImageAlign("center")}
          >
            <AlignCenter size={16} />
          </ToolButton>
          <ToolButton
            title="图片右对齐"
            active={imageSelected && imageAlign === "right"}
            onClick={() => setImageAlign("right")}
          >
            <AlignRight size={16} />
          </ToolButton>
          <ToolButton title="图片恢复原尺寸" onClick={resetImageSize}>
            <RotateCcw size={15} />
          </ToolButton>
        </div>
        <div className="ttp-tb-group">
          <ToolButton
            title="左对齐"
            active={editor.isActive({ textAlign: "left" })}
            onClick={() => editor.chain().focus().setTextAlign("left").run()}
          >
            <AlignLeft size={16} />
          </ToolButton>
          <ToolButton
            title="居中"
            active={editor.isActive({ textAlign: "center" })}
            onClick={() => editor.chain().focus().setTextAlign("center").run()}
          >
            <AlignCenter size={16} />
          </ToolButton>
          <ToolButton
            title="右对齐"
            active={editor.isActive({ textAlign: "right" })}
            onClick={() => editor.chain().focus().setTextAlign("right").run()}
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
        <span className="ttp-status-hint">
          选中图片可拖右下角缩放 · 左/中/右对齐 · Ctrl+V 粘贴图片
        </span>
      </div>
    </div>
  );
}
