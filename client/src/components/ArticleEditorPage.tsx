import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Check,
  Image as ImageIcon,
  SlidersHorizontal,
  Eye,
  X,
  FileDown,
  Copy,
} from "lucide-react";
import { useSite } from "../store";
import { request } from "../api";
import { buildPromoPrompt, downloadArticleMarkdown } from "../articleExport";
import { mediaUrl, type Article } from "../../../shared/model";
import {
  articleDateFromLocal,
  articleDateParts,
  articleDateSchema,
} from "../../../shared/articles";
import { MarkdownView } from "./Markdown";
import TiptapEditorBox from "./TiptapEditorBox";
import CoverCropper from "./CoverCropper";

function ArticleDateEditor({
  value,
  timeZone,
  onChange,
}: {
  value: string;
  timeZone: string;
  onChange: (value: string) => void;
}) {
  const { day, time } = articleDateParts(value, timeZone);
  const valid = articleDateSchema.safeParse(value).success;
  const updateDate = (nextDay: string, nextTime: string) => {
    if (!nextTime) return onChange(nextDay);
    const local = `${nextDay}T${nextTime}`;
    onChange(articleDateFromLocal(local, timeZone, value) || local);
  };
  return (
    <div className="aep-date">
      <label>
        发布日期
        <input
          type="date"
          value={day}
          onChange={(e) => updateDate(e.target.value, time)}
          aria-invalid={!valid}
        />
      </label>
      <label>
        时间
        <input
          type="time"
          step="1"
          value={time}
          onChange={(e) => updateDate(day, e.target.value)}
          aria-invalid={!valid}
        />
      </label>
      <small>时区 {timeZone}；留空只显示日期</small>
      {!valid && <small className="aep-error">日期或时间无效</small>}
    </div>
  );
}

export default function ArticleEditorPage({
  articleId,
  onClose,
  onCreateNew,
}: {
  articleId: string;
  onClose: () => void;
  onCreateNew: () => void;
}) {
  const {
    content,
    change,
    beginEdit,
    save,
    dirty,
    saving,
    saveError,
    auth,
    notify,
  } = useSite();

  const articles = (content?.articles ?? []) as Article[];
  const existing = articles.find((a) => a.id === articleId) ?? null;
  // 新文章：先在界面里占位，第一次填写（标题 / 正文 / 配置任意一项）时才写入草稿
  const blankArticle = useMemo<Article>(
    () => ({
      id: articleId,
      title: "",
      summary: "",
      body: "",
      date: new Date().toISOString(),
      coverId: null,
      cardCoverId: null,
      url: "",
      author: content?.profile.name ?? "",
      category: "",
      tags: [],
      attachments: [],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [articleId],
  );
  const isNew = !existing;
  const selected: Article = existing ?? blankArticle;
  const [uploading, setUploading] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [preview, setPreview] = useState(false);
  const [headings, setHeadings] = useState<{ level: number; text: string }[]>([]);

  // 分类 / 标签词表来自 content.taxonomy：可单独增删记录，不影响已发布文章
  const taxonomy = content?.taxonomy ?? [];
  const categoryOptions = useMemo(
    () => taxonomy.map((group) => group.name).filter(Boolean),
    [taxonomy],
  );
  const currentCategory = selected?.category.trim() ?? "";
  const selectedTags = selected?.tags ?? [];
  const suggestedTags = useMemo(() => {
    const seen = new Set(selectedTags);
    const list: string[] = [];
    const push = (tag: string) => {
      if (!tag || seen.has(tag)) return;
      seen.add(tag);
      list.push(tag);
    };
    taxonomy
      .find((group) => group.name === currentCategory)
      ?.tags.forEach(push);
    for (const group of taxonomy) group.tags.forEach(push);
    return list.slice(0, 18);
  }, [taxonomy, currentCategory, selectedTags]);

  // 进入页面即开启编辑草案（管理员态）。
  useEffect(() => {
    if (auth?.authenticated) beginEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.authenticated]);

  // 修改当前文章；如果是还没落草稿的新文章，第一次修改时顺手把它放进草稿顶部
  const update = (key: keyof Article, value: unknown) => {
    change((c) => {
      if (c.articles.some((a) => a.id === articleId)) {
        return {
          ...c,
          articles: c.articles.map((a) =>
            a.id === articleId ? ({ ...a, [key]: value } as Article) : a,
          ),
        };
      }
      return {
        ...c,
        articles: [{ ...blankArticle, [key]: value } as Article, ...c.articles],
      };
    });
  };

  const jumpTo = (index: number) => {
    const host = document.querySelector<HTMLElement>(".ttp-content");
    if (!host) return;
    const marks = host.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6");
    const target = marks[index];
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    const previous = host.querySelector(".aep-heading-active");
    previous?.classList.remove("aep-heading-active");
    target.classList.add("aep-heading-active");
  };

  const removeArticle = () => {
    if (isNew || !window.confirm("删除这篇文字？保存修改后生效。")) return;
    change((c) => ({
      ...c,
      articles: c.articles.filter((a) => a.id !== articleId),
    }));
    notify("文章已删除，记得点保存生效。");
    onClose();
  };

  // 把新输入的分类 / 标签写入词表（只影响点选列表，不改其它文章）
  const learnCategory = (value: string) => {
    const name = value.trim();
    if (!name) return;
    change((c) => {
      const list = c.taxonomy ?? [];
      if (list.some((group) => group.name === name)) return c;
      return { ...c, taxonomy: [...list, { name, tags: [] }] };
    });
  };
  const learnTag = (tag: string, category: string) => {
    const value = tag.trim();
    if (!value) return;
    const groupName = category.trim();
    change((c) => {
      const list = (c.taxonomy ?? []).map((group) => ({
        ...group,
        tags: [...group.tags],
      }));
      let group = list.find((item) => item.name === groupName);
      if (!group) {
        group = { name: groupName, tags: [] };
        list.push(group);
      }
      if (!group.tags.includes(value)) group.tags.push(value);
      return { ...c, taxonomy: list };
    });
  };
  const removeCategoryRecord = (name: string) => {
    if (
      !window.confirm(
        `删除分类「${name}」及它的标签记录？不会影响已发布的文章。`,
      )
    )
      return;
    change((c) => ({
      ...c,
      taxonomy: (c.taxonomy ?? []).filter((group) => group.name !== name),
    }));
  };
  const removeTagRecord = (tag: string) => {
    change((c) => ({
      ...c,
      taxonomy: (c.taxonomy ?? []).map((group) => ({
        ...group,
        tags: group.tags.filter((item) => item !== tag),
      })),
    }));
  };

  const addTag = (tag: string) => {
    if (!selected || !tag) return;
    const tags = selected.tags ?? [];
    if (tags.includes(tag) || tags.length >= 12) return;
    update("tags", [...tags, tag]);
    learnTag(tag, selected.category);
  };

  // 支持一次输入多个标签：回车 / 逗号 / 中文逗号都可分隔；不存在的标签直接新建
  const commitTag = (value: string) => {
    if (!selected) return;
    const parts = value
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const tags = [...(selected.tags ?? [])];
    const added: string[] = [];
    for (const tag of parts)
      if (!tags.includes(tag) && tags.length < 12) {
        tags.push(tag);
        added.push(tag);
      }
    if (added.length) {
      update("tags", tags);
      for (const tag of added) learnTag(tag, selected.category);
    }
    setTagDraft("");
  };

  const [uploadingAttachments, setUploadingAttachments] = useState(false);

  const addAttachments = (files: FileList | File[]) => {
    if (!selected) return;
    const incoming = Array.from(files).filter((file) => file.size <= 500 * 1024 * 1024);
    if (!incoming.length) {
      notify("附件单个不能超过 500 MB。");
      return;
    }
    const room = 20 - (selected.attachments?.length ?? 0);
    const use = incoming.slice(0, Math.max(0, room));
    if (!use.length) {
      notify("一篇文章最多 20 个附件。");
      return;
    }
    setUploadingAttachments(true);
    void (async () => {
      try {
        const added: { id: string; name: string; size: number; mime: string }[] = [];
        for (const file of use) {
          const data = new FormData();
          data.append("file", file);
          const result = await request<{
            id: string;
            name: string;
            size: number;
          }>("/api/media?kind=attachment", { method: "POST", body: data });
          added.push({
            id: result.id,
            name: result.name || file.name,
            size: result.size || file.size,
            mime: file.type,
          });
        }
        update("attachments", [...(selected.attachments ?? []), ...added]);
        notify(`已添加 ${added.length} 个附件，记得点保存。`);
      } catch (error) {
        notify(`附件上传失败：${(error as Error).message}`);
      } finally {
        setUploadingAttachments(false);
      }
    })();
  };

  const removeAttachment = (id: string) => {
    if (!selected) return;
    update(
      "attachments",
      (selected.attachments ?? []).filter((item) => item.id !== id),
    );
  };

  const doSave = async () => {
    const ok = await save();
    if (ok) notify("文章已保存并发布。");
  };

  const leave = () => {
    if (dirty && !window.confirm("有还没保存的修改，确定离开？")) return;
    onClose();
  };

  return (
    <div className="aep">
      <header className="aep-topbar">
        <button className="aep-back" onClick={leave} title="返回上一页">
          <ArrowLeft size={18} />
        </button>
        <span className="aep-topbar-sep" />
        <div className="aep-topbar-title">
          <strong>{isNew ? "新文章" : "编辑文章"}</strong>
          <span className="aep-topbar-name">
            {selected.title.trim() || "未命名文章"}
          </span>
        </div>
        <div className="aep-topbar-status">
          {dirty ? "有未保存的修改" : "全部已保存"}
        </div>
        <div className="aep-topbar-actions">
          {uploading && <span className="aep-uploading">图片上传中…</span>}
          <button
            className="aep-tb-btn"
            onClick={onCreateNew}
            title="新建一篇文章"
          >
            <Plus size={16} /> 写新文章
          </button>
          <button
            className="aep-tb-btn"
            onClick={() => downloadArticleMarkdown(selected)}
            title="导出为标准 Markdown 文件"
          >
            <FileDown size={16} /> 导出 .md
          </button>
          <button
            className="aep-tb-btn"
            onClick={() => {
              void navigator.clipboard
                .writeText(buildPromoPrompt(selected))
                .then(() => notify("引流提示词已复制，可粘贴给其他 AI。"))
                .catch(() => notify("复制失败，请检查浏览器剪贴板权限。"));
            }}
            title="复制一段提示词，让其他 AI 写出小红书图文与公众号提示词"
          >
            <Copy size={16} /> 引流提示词
          </button>
          <button
            className="aep-tb-btn"
            onClick={() => setPreview(true)}
            title="预览阅读效果"
          >
            <Eye size={16} /> 预览
          </button>
          <button
            className={`aep-tb-btn${settingsOpen ? " active" : ""}`}
            onClick={() => setSettingsOpen((open) => !open)}
            title={settingsOpen ? "收起右侧文章配置" : "展开右侧文章配置"}
          >
            <SlidersHorizontal size={16} /> 设置
          </button>
          <button
            className="aep-publish"
            onClick={() => void doSave()}
            disabled={saving || !auth?.authenticated}
            title="保存并立即发布到站点"
          >
            <Check size={16} /> {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </header>

      {saveError && <div className="aep-error-bar">{saveError}</div>}

      <div className={`aep-body${settingsOpen ? "" : " no-aside"}`}>
        <aside className="aep-outline" aria-label="文章大纲">
          <div className="aep-outline-head">大纲</div>
          {headings.length ? (
            <nav>
              {headings.map((h, index) => (
                <button
                  key={`${h.level}-${h.text}-${index}`}
                  className={`aep-outline-item level-${h.level}`}
                  onClick={() => jumpTo(index)}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          ) : (
            <p className="aep-outline-empty">
              用工具栏的标题按钮（或 Ctrl+Alt+1~6）写标题后，这里会自动出现大纲。
            </p>
          )}
        </aside>

        <div className="aep-main">
          <div className="aep-doc">
            <input
              className="aep-doc-title"
              value={selected.title}
              placeholder="请输入标题"
              onChange={(e) => update("title", e.target.value)}
            />
            <TiptapEditorBox
              key={articleId}
              initialValue={selected.body || ""}
              onChange={(value) => update("body", value)}
              onUploading={setUploading}
              onNotify={notify}
              onOutlineChange={setHeadings}
            />
          </div>
        </div>

        {settingsOpen && (
          <aside className="aep-aside" aria-label="文章配置">
            <div className="aep-aside-head">文章配置</div>
            <div className="aep-tabpanel aep-detail">
              {selected && (
                <>
                  <div className="aep-detail-field">
                    <span>分类</span>
                    <input
                      value={selected.category}
                      placeholder="输入新分类，或点选下面已有的"
                      autoComplete="off"
                      onChange={(e) => update("category", e.target.value)}
                      onBlur={() => learnCategory(selected.category)}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          learnCategory(selected.category);
                        }
                      }}
                    />
                    {categoryOptions.length > 0 && (
                      <div className="aep-suggest" aria-label="已有分类">
                        {categoryOptions.map((name) => {
                          const active = currentCategory === name;
                          return (
                            <span
                              key={name}
                              className={`aep-chip${active ? " active" : ""}`}
                            >
                              <button
                                type="button"
                                className="aep-chip-label"
                                aria-pressed={active}
                                onClick={() =>
                                  update("category", active ? "" : name)
                                }
                              >
                                {name}
                              </button>
                              <button
                                type="button"
                                className="aep-chip-del"
                                title={`删除分类记录「${name}」（不影响历史文章）`}
                                aria-label={`删除分类 ${name}`}
                                onClick={() => removeCategoryRecord(name)}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="aep-detail-field">
                    <span>标签</span>
                    <input
                      value={tagDraft}
                      placeholder="输入后按回车或逗号添加，可添加多个"
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        // 中文输入法选字时的回车不算提交
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === "Enter" || e.key === "," || e.key === "，") {
                          e.preventDefault();
                          commitTag(tagDraft);
                        } else if (e.key === "Backspace" && !tagDraft) {
                          const tags = selected.tags ?? [];
                          if (tags.length) update("tags", tags.slice(0, -1));
                        }
                      }}
                      onBlur={() => commitTag(tagDraft)}
                    />
                    {selectedTags.length > 0 && (
                      <div className="aep-tags">
                        {selectedTags.map((tag) => (
                          <button
                            type="button"
                            key={tag}
                            onClick={() =>
                              update(
                                "tags",
                                selectedTags.filter((t) => t !== tag),
                              )
                            }
                            title={`移除标签 ${tag}`}
                          >
                            {tag} ×
                          </button>
                        ))}
                      </div>
                    )}
                    {suggestedTags.length > 0 && (
                      <div
                        className="aep-suggest"
                        aria-label={
                          currentCategory
                            ? `「${currentCategory}」用过的标签`
                            : "已有标签"
                        }
                      >
                        {suggestedTags.map((tag) => (
                          <span className="aep-chip" key={tag}>
                            <button
                              type="button"
                              className="aep-chip-label"
                              onClick={() => addTag(tag)}
                              title={`添加标签 ${tag}`}
                            >
                              + {tag}
                            </button>
                            <button
                              type="button"
                              className="aep-chip-del"
                              title={`删除标签记录「${tag}」（不影响历史文章）`}
                              aria-label={`删除标签 ${tag}`}
                              onClick={() => removeTagRecord(tag)}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <small className="aep-field-hint">
                      没有的标签直接输入并回车即可新建；点 × 只删这条记录，不改已发布文章。
                    </small>
                  </div>

                  <div className="aep-detail-field aep-cover-field">
                    <span>封面</span>
                    <div className="aep-cover-frames">
                      <div className="aep-cover-frame">
                        <label>小图（列表卡）</label>
                        <div className="aep-cover-frame-box small">
                          {selected.cardCoverId ? (
                            <img
                              src={mediaUrl(selected.cardCoverId)}
                              alt="列表卡封面"
                            />
                          ) : (
                            <em>未设置</em>
                          )}
                        </div>
                      </div>
                      <div className="aep-cover-frame">
                        <label>大图（文章详情）</label>
                        <div className="aep-cover-frame-box big">
                          {selected.coverId ? (
                            <img src={mediaUrl(selected.coverId)} alt="文章详情图" />
                          ) : (
                            <em>未设置</em>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="aep-cover-actions">
                      <button
                        type="button"
                        className="aep-cover-btn"
                        onClick={() =>
                          document
                            .getElementById("aep-cover-input")
                            ?.click()
                        }
                        disabled={uploading}
                      >
                        <ImageIcon size={15} />
                        {uploading ? "处理中…" : "更换封面"}
                      </button>
                      <button
                        type="button"
                        className="aep-cover-btn ghost"
                        onClick={() => {
                          update("coverId", null);
                          update("cardCoverId", null);
                        }}
                        disabled={uploading || !selected.coverId}
                      >
                        移除
                      </button>
                      <input
                        id="aep-cover-input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={uploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setCoverFile(f);
                          e.target.value = "";
                        }}
                      />
                    </div>
                    <small className="aep-field-hint">
                      上传后进入裁切：框内为列表卡小图，整张图用于文章详情页。
                    </small>
                  </div>

                  <label className="aep-detail-field">
                    <span>摘要</span>
                    <textarea
                      value={selected.summary}
                      placeholder="留空则取正文开头"
                      rows={3}
                      onChange={(e) => update("summary", e.target.value)}
                    />
                  </label>

                  <label className="aep-detail-field">
                    <span>作者</span>
                    <input
                      value={selected.author}
                      placeholder={`留空则显示「${content!.profile.name}」`}
                      onChange={(e) => update("author", e.target.value)}
                    />
                    <small className="aep-field-hint">
                      引用他人文章时填写原作者，留空则默认为站主。
                    </small>
                  </label>

                  <label className="aep-detail-field">
                    <span>原文链接</span>
                    <input
                      value={selected.url}
                      placeholder="https://…（引用文章时填写）"
                      type="url"
                      onChange={(e) => update("url", e.target.value)}
                    />
                    <small className="aep-field-hint">
                      填写后显示在文章摘要下方，可点击跳转到原文。
                    </small>
                  </label>

                  <div className="aep-detail-field">
                    <span>附件（最多 20 个，单个 ≤ 500 MB）</span>
                    <label className="aep-attach-upload">
                      <Plus size={15} />
                      {uploadingAttachments ? "上传中…" : "添加附件（可多选）"}
                      <input
                        type="file"
                        multiple
                        disabled={uploadingAttachments}
                        onChange={(e) => {
                          if (e.target.files?.length) addAttachments(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {(selected.attachments ?? []).length > 0 && (
                      <div className="aep-attach-list">
                        {(selected.attachments ?? []).map((item) => (
                          <div className="aep-attach-item" key={item.id}>
                            <span title={item.name}>{item.name}</span>
                            <small>{(item.size / 1024 / 1024).toFixed(1)} MB</small>
                            <button
                              type="button"
                              aria-label={`移除附件 ${item.name}`}
                              onClick={() => removeAttachment(item.id)}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <small className="aep-field-hint">
                      附件会显示在文章阅读页右侧的下载区，访客可点击下载。
                    </small>
                  </div>

                  <div className="aep-detail-field">
                    <ArticleDateEditor
                      value={selected.date}
                      timeZone={content!.location.timeZone}
                      onChange={(v) => update("date", v)}
                    />
                  </div>

                  {!isNew && (
                    <div className="aep-detail-field">
                      <button className="aep-del" onClick={removeArticle}>
                        <Trash2 size={15} /> 删除文章
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {preview && selected && (
        <div className="aep-preview" role="dialog" aria-label="文章预览">
          <div className="aep-preview-bar">
            <span>预览 · {selected.title.trim() || "未命名文章"}</span>
            <button onClick={() => setPreview(false)} title="关闭预览">
              <X size={18} />
            </button>
          </div>
          <div className="aep-preview-body">
            <h1>{selected.title.trim() || "未命名文章"}</h1>
            <MarkdownView source={selected.body || ""} />
          </div>
        </div>
      )}
      {coverFile && (
        <CoverCropper
          file={coverFile}
          onCancel={() => setCoverFile(null)}
          onConfirm={async ({ card, full }) => {
            setCoverFile(null);
            setUploading(true);
            try {
              const uploadBlob = async (blob: Blob, name: string) => {
                const data = new FormData();
                data.append("file", blob, name);
                const m = await request<{ id: string }>(
                  "/api/media?kind=image",
                  { method: "POST", body: data },
                );
                return m.id;
              };
              const cardId = await uploadBlob(card, "cover-card.jpg");
              const fullId = await uploadBlob(full, "cover-full.jpg");
              update("coverId", fullId);
              update("cardCoverId", cardId);
              notify("封面已更新。");
            } catch (error) {
              notify(`封面没存上：${(error as Error).message}`);
            } finally {
              setUploading(false);
            }
          }}
        />
      )}
    </div>
  );
}
