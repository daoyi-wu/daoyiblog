import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Check,
  Image as ImageIcon,
  SlidersHorizontal,
  History,
  Eye,
  X,
} from "lucide-react";
import { useSite } from "../store";
import { request } from "../api";
import { mediaUrl, type Article } from "../../../shared/model";
import {
  articleDateFromLocal,
  articleDateParts,
  articleDateSchema,
  articleExcerpt,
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

export default function ArticleEditorPage({ onClose }: { onClose: () => void }) {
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
  const [selectedId, setSelectedId] = useState<string | null>(
    () => articles[0]?.id ?? null,
  );
  const selected = articles.find((a) => a.id === selectedId) ?? null;
  const [uploading, setUploading] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [rightTab, setRightTab] = useState<"outline" | "detail">("outline");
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

  // 左侧文章列表按发布日期倒序自动排列（改日期后实时重排）
  const sortedArticles = useMemo(() => {
    const stamp = (value: string) => {
      const time = Date.parse(value);
      return Number.isNaN(time) ? 0 : time;
    };
    return [...articles].sort(
      (left, right) => stamp(right.date) - stamp(left.date),
    );
  }, [articles]);

  // 进入页面即开启编辑草案（管理员态）。
  useEffect(() => {
    if (auth?.authenticated) beginEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.authenticated]);

  const update = (key: keyof Article, value: unknown) => {
    if (!selectedId) return;
    change((c) => ({
      ...c,
      articles: c.articles.map((a) =>
        a.id === selectedId ? ({ ...a, [key]: value } as Article) : a,
      ),
    }));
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

  const addArticle = () => {
    if (!auth?.authenticated) return;
    const id = crypto.randomUUID();
    const item: Article = {
      id,
      title: "",
      summary: "",
      body: "",
      date: new Date().toISOString(),
      coverId: null,
      url: "",
      author: content?.profile.name ?? "",
      category: "",
      tags: [],
    };
    change((c) => ({ ...c, articles: [item, ...c.articles] }));
    setSelectedId(id);
  };

  const removeArticle = () => {
    if (!selected || !window.confirm("删除这篇文字？保存修改后生效。")) return;
    const next = sortedArticles.filter((a) => a.id !== selected.id);
    change((c) => ({ ...c, articles: next }));
    setSelectedId(next[0]?.id ?? null);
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
        <button className="aep-back" onClick={leave} title="返回站点">
          <ArrowLeft size={18} />
        </button>
        <span className="aep-topbar-sep" />
        <div className="aep-topbar-title">
          <strong>文章</strong>
        </div>
        <div className="aep-topbar-status">
          {dirty ? "有未保存的修改" : "全部已保存"}
        </div>
        <div className="aep-topbar-actions">
          {uploading && <span className="aep-uploading">图片上传中…</span>}
          <button
            className="aep-tb-btn"
            disabled
            title="当前版本暂不支持历史记录"
          >
            <History size={16} /> 版本历史
          </button>
          <button
            className="aep-tb-btn"
            onClick={() => setPreview(true)}
            disabled={!selected}
          >
            <Eye size={16} /> 预览
          </button>
          <button
            className="aep-tb-btn"
            onClick={() => setRightTab("detail")}
            title="打开右侧设置"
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

      <div className="aep-body">
        <aside className="aep-list">
          <div className="aep-list-head">文章列表</div>
          {sortedArticles.map((a, index) => (
            <button
              key={a.id}
              className={selectedId === a.id ? "selected" : ""}
              onClick={() => setSelectedId(a.id)}
            >
              <small>{String(index + 1).padStart(2, "0")}</small>
              <span>
                {a.title.trim() || articleExcerpt(a).slice(0, 30) || "新的文字"}
              </span>
            </button>
          ))}
          <button className="aep-add" onClick={addArticle}>
            <Plus size={15} /> 新建文章
          </button>
        </aside>

        {selected ? (
          <div className="aep-main">
            <div className="aep-doc">
              <input
                className="aep-doc-title"
                value={selected.title}
                placeholder="请输入标题"
                onChange={(e) => update("title", e.target.value)}
              />
              <TiptapEditorBox
                key={selected.id}
                initialValue={selected.body || ""}
                onChange={(value) => update("body", value)}
                onUploading={setUploading}
                onNotify={notify}
                onOutlineChange={setHeadings}
              />
            </div>
          </div>
        ) : (
          <div className="aep-empty">
            <ImageIcon size={36} />
            <p>还没有文章，点左边「新建文章」开始写。</p>
          </div>
        )}

        <aside className="aep-aside">
          <div className="aep-tabs">
            <button
              className={rightTab === "outline" ? "active" : ""}
              onClick={() => setRightTab("outline")}
            >
              大纲
            </button>
            <button
              className={rightTab === "detail" ? "active" : ""}
              onClick={() => setRightTab("detail")}
            >
              文章配置
            </button>
          </div>

          {rightTab === "outline" ? (
            <div className="aep-tabpanel">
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
                  用工具栏的标题按钮（或 Ctrl+1）写标题后，这里会自动出现大纲。
                </p>
              )}
            </div>
          ) : (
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

                  <label className="aep-detail-field aep-cover-field">
                    <span>封面</span>
                    <div className={`aep-cover-box${selected.coverId ? " has-cover" : ""}`}>
                      {selected.coverId ? (
                        <>
                          <img
                            className="aep-cover-preview"
                            src={mediaUrl(selected.coverId, true)}
                            alt="当前封面"
                          />
                          <span>更换封面</span>
                        </>
                      ) : (
                        <>
                          <ImageIcon size={16} />
                          <span>设置封面</span>
                        </>
                      )}
                      <input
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
                  </label>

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
                    <ArticleDateEditor
                      value={selected.date}
                      timeZone={content!.location.timeZone}
                      onChange={(v) => update("date", v)}
                    />
                  </div>

                  <div className="aep-detail-field">
                    <button className="aep-del" onClick={removeArticle}>
                      <Trash2 size={15} /> 删除文章
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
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
          onConfirm={async (blob) => {
            setCoverFile(null);
            setUploading(true);
            try {
              const data = new FormData();
              data.append("file", blob, "cover.jpg");
              const m = await request<{ id: string }>(
                "/api/media?kind=image",
                { method: "POST", body: data },
              );
              update("coverId", m.id);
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
