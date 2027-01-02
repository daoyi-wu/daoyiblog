import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Paperclip, Download, FileDown, Copy, Plus } from "lucide-react";
import { useSite } from "../store";
import { isAppMode, openInDefaultBrowser } from "../app-mode";
import { mediaUrl } from "../../../shared/model";
import { buildPromoPrompt, downloadArticleMarkdown } from "../articleExport";
import { Dialog, SafeImage, Empty, Cat, EditButton } from "./Common";
import type { Panel } from "./HomeCards";
import { sectionKeys, type Section } from "../navigation";
import { Album } from "./Album";
import { ContactDialog } from "./Contact";
import { Friends } from "./Friends";
import { ArticleTime } from "./ArticleTime";
import { articleExcerpt } from "../../../shared/articles";
import { ArticleExtras } from "./ArticleExtras";
import { ArticleShareButton } from "./ShareArticle";
import {
  ArticleToc,
  MarkdownView,
  parseMarkdown,
  recordArticleView,
  useArticleMetrics,
} from "./Markdown";

const sectionNumbers = {
  projects: "01",
  articles: "02",
  photos: "03",
  collections: "04",
  friends: "05",
};

function sectionInfoFor(content: NonNullable<ReturnType<typeof useSite>["content"]>) {
  const labels = content.labels.sections;
  return {
    projects: {
      title: labels.projectsTitle,
      eyebrow: labels.projectsEyebrow,
      description: labels.projectsDescription,
      unit: labels.projectsUnit,
      number: sectionNumbers.projects,
    },
    articles: {
      title: labels.articlesTitle,
      eyebrow: labels.articlesEyebrow,
      description: labels.articlesDescription,
      unit: labels.articlesUnit,
      number: sectionNumbers.articles,
    },
    photos: {
      title: labels.photosTitle,
      eyebrow: labels.photosEyebrow,
      description: labels.photosDescription,
      unit: labels.photosUnit,
      number: sectionNumbers.photos,
    },
    collections: {
      title: labels.collectionsTitle,
      eyebrow: labels.collectionsEyebrow,
      description: labels.collectionsDescription,
      unit: labels.collectionsUnit,
      number: sectionNumbers.collections,
    },
    friends: {
      title: labels.friendsTitle,
      eyebrow: labels.friendsEyebrow,
      description: labels.friendsDescription,
      unit: labels.friendsUnit,
      number: sectionNumbers.friends,
    },
  };
}

function AboutText({
  field,
  label,
  className = "",
  maxLength,
}: {
  field: "introduction" | "description" | "aboutBody" | "motto";
  label: string;
  className?: string;
  maxLength: number;
}) {
  const { content, editing, change } = useSite();
  const input = useRef<HTMLTextAreaElement>(null);
  const value = content!.profile[field];
  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    const fit = () => {
      element.style.height = "0px";
      element.style.height = `${element.scrollHeight + 2}px`;
    };
    fit();
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) {
        width = element.clientWidth;
        fit();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [editing, value]);
  return editing ? (
    <label className={`about-text-field ${className}`}>
      <span>{label}</span>
      <textarea
        ref={input}
        className="inline-edit"
        aria-label={`编辑${label}`}
        rows={1}
        maxLength={maxLength}
        value={value}
        onChange={(event) =>
          change((c) => ({
            ...c,
            profile: { ...c.profile, [field]: event.target.value },
          }))
        }
      />
    </label>
  ) : value ? (
    <p className={className}>{value}</p>
  ) : null;
}

export function ContentPage({
  panel,
  id,
  query,
  onSelect,
  onEdit,
  onEditArticle,
  onCreateArticle,
}: {
  panel: Section;
  id?: string;
  query?: string;
  onSelect: (id: string) => void;
  onEdit: () => void;
  onEditArticle: (articleId: string) => void;
  onCreateArticle?: () => void;
}) {
  const { content, editing } = useSite();
  const info = sectionInfoFor(content!)[panel];
  const isDetail =
    panel !== "friends" &&
    !!id &&
    content![panel].some((item) => item.id === id);
  return (
    <>
      {!isDetail && (
        <header className="section-heading">
          <div>
            <span className="eyebrow">
              <i />
              {info.eyebrow}
            </span>
            <h1>
              {info.title}
              <span>.</span>
            </h1>
            <p>{info.description}</p>
          </div>
          <div className="section-heading-meta">
            <span className="section-number" aria-hidden="true">
              {info.number}
            </span>
            <span className="section-count">
              {String(content![panel].length).padStart(2, "0")} {info.unit}
            </span>
            {panel === "articles" && editing && onCreateArticle && (
              <button
                type="button"
                className="edit-trigger section-new-article"
                onClick={onCreateArticle}
                aria-label="新建文章"
              >
                <Plus size={13} />
                <span>新建文章</span>
              </button>
            )}
            {panel !== "articles" && (
              <EditButton
                onClick={onEdit}
                label={`编辑${content!.labels.nav[panel]}`}
              />
            )}
          </div>
        </header>
      )}
      <div className={`section-content${isDetail ? " section-detail" : ""}`}>
        <ContentBody
          panel={panel}
          id={id}
          query={query}
          onSelect={onSelect}
          onEdit={onEdit}
          onEditArticle={onEditArticle}
        />
      </div>
    </>
  );
}

export function ContentDialog({
  panel,
  id,
  onClose,
  onEdit,
}: {
  panel: Panel;
  id?: string;
  onClose: () => void;
  onEdit?: () => void;
}) {
  const { content } = useSite();
  if (panel === "contact") return <ContactDialog onClose={onClose} />;
  const sectionInfo = sectionInfoFor(content!);
  const info =
    panel in sectionInfo
      ? sectionInfo[panel as Section]
      : {
          about: {
            title: "你好，我是 " + content!.profile.name + "。",
            eyebrow: "DESIGN · CODE · EVERYDAY",
          },
          contact: { title: "从一句你好开始。", eyebrow: "SAY HELLO" },
        }[panel as "about" | "contact"];
  return (
    <Dialog
      title={info.title}
      eyebrow={info.eyebrow}
      onClose={onClose}
      wide={panel !== "about"}
    >
      <ContentBody panel={panel} id={id} onEdit={onEdit} />
    </Dialog>
  );
}

function ContentBody({
  panel,
  id,
  query: articleQuery,
  onSelect,
  onEdit,
  onEditArticle,
}: {
  panel: Panel;
  id?: string;
  query?: string;
  onSelect?: (id: string) => void;
  onEdit?: () => void;
  onEditArticle?: (articleId: string) => void;
}) {
  const { content, editing, auth, notify } = useSite();
  const { metrics } = useArticleMetrics();
  const [localSelected, setLocalSelected] = useState(id || ""),
    [filter, setFilter] = useState(
      ["图片", "网站", "灵感"].includes(id || "") ? id! : "全部",
    ),
    [query, setQuery] = useState(articleQuery || ""),
    [category, setCategory] = useState("全部"),
    [tag, setTag] = useState("全部"),
    [inlineAttachOpen, setInlineAttachOpen] = useState(false);
  const selected = onSelect ? id || "" : localSelected;
  const setSelected = onSelect || setLocalSelected;
  useEffect(() => {
    if (!id || ["图片", "网站", "灵感"].includes(id)) setFilter(id || "全部");
  }, [id]);
  useEffect(() => {
    if (panel === "articles") setQuery(articleQuery || "");
  }, [panel, articleQuery]);
  const article = content!.articles.find((a) => a.id === selected);
  useEffect(() => {
    if (panel === "articles" && article?.id) recordArticleView(article.id);
  }, [panel, article?.id]);
  const articleMarkdown = useMemo(
    () => parseMarkdown(article?.body || ""),
    [article?.body],
  );
  const articleLabels = content!.labels.sections;
  const readingLabels = content!.labels.reading;
  const archiveLabels = content!.labels.archive;
  const kindLabels: Record<string, string> = {
    全部: readingLabels.collectionAll,
    图片: readingLabels.collectionPhoto,
    网站: readingLabels.collectionSite,
    灵感: readingLabels.collectionIdea,
  };
  const articleTags = Array.from(
    new Set(content!.articles.flatMap((a) => a.tags || [])),
  );
  const categoryCounts = Array.from(
    content!.articles.reduce<Map<string, number>>((counts, article) => {
      const category = article.category.trim();
      if (category) counts.set(category, (counts.get(category) || 0) + 1);
      return counts;
    }, new Map<string, number>()),
  ).sort((left, right) => right[1] - left[1]);
  const recentArticles = [...content!.articles]
    .sort((left, right) => right.date.localeCompare(left.date))
    .slice(0, 5);
  const articleWordCount = (article: { title: string; summary: string; body: string }) =>
    `${article.title} ${article.summary} ${article.body}`.replace(/\s/g, "").length;
  const visibleArticles = content!.articles.filter((a) => {
    const text = `${a.title} ${a.category} ${(a.tags || []).join(" ")}`.toLowerCase();
    return (
      (!category || category === "全部" || a.category === category) &&
      (!tag || tag === "全部" || (a.tags || []).includes(tag)) &&
      (!query || text.includes(query.toLowerCase()))
    );
  });
  const displayedArticles = [...visibleArticles].sort((left, right) =>
    right.date.localeCompare(left.date),
  );
  const visibleProjects = content!.projects.filter((p) =>
    `${p.title}`.toLowerCase().includes(query.toLowerCase()),
  );
  const visiblePhotos = content!.photos.filter((p) =>
    `${p.title}`.toLowerCase().includes(query.toLowerCase()),
  );
  const project = content!.projects.find((p) => p.id === selected);
  const collection = content!.collections.find((c) => c.id === selected);
  const DetailHeading = onSelect ? "h1" : "h3";
  const detailToolbar = (label: string, onBack: () => void, frozen = false) => (
    <div className={`reading-toolbar${frozen ? " reading-toolbar-frozen" : ""}`}>
      <button className="text-button back-link" onClick={onBack}>
        <ArrowLeft size={16} />
        {label}
      </button>
      <div className="reading-toolbar-actions">
        {frozen && article && auth?.authenticated && (
          <>
            <button
              type="button"
              className="text-button reading-toolbar-btn"
              title="导出为标准 Markdown 文件"
              onClick={() => downloadArticleMarkdown(article)}
            >
              <FileDown size={14} /> 导出 .md
            </button>
            <button
              type="button"
              className="text-button reading-toolbar-btn"
              title="复制一段提示词，让其他 AI 写出小红书图文与公众号提示词"
              onClick={() => {
                void navigator.clipboard
                  .writeText(buildPromoPrompt(article))
                  .then(() => notify("引流提示词已复制，可粘贴给其他 AI。"))
                  .catch(() => notify("复制失败，请检查浏览器剪贴板权限。"));
              }}
            >
              <Copy size={14} /> 引流提示词
            </button>
          </>
        )}
        {onEdit && (
          <EditButton
            onClick={() => {
              if (panel === "articles" && article && onEditArticle) {
                onEditArticle(article.id);
                return;
              }
              onEdit();
            }}
            label={
              panel === "articles"
                ? "编辑文章"
                : panel === "projects"
                  ? "编辑项目"
                  : "编辑收集"
            }
          />
        )}
      </div>
    </div>
  );
  return (
    <>
      {panel === "articles" &&
        (article ? (
          <>
          {detailToolbar(readingLabels.articleBack, () => setSelected(""), true)}
          <div className="article-reading-grid">
            <ArticleToc headings={articleMarkdown.headings} />
            <aside className="article-attachments" aria-label="文章附件">
              <div className="article-attachments-head">
                <Paperclip size={14} />
                <strong>附件下载</strong>
                <small>{article.attachments?.length || 0}</small>
              </div>
              <div className="article-attachments-list">
                {(article.attachments || []).map((item) => (
                  <a
                    key={item.id}
                    className="article-attachment-item"
                    href={`/api/media/${encodeURIComponent(item.id)}?download=1`}
                    download
                  >
                    <span className="article-attachment-name" title={item.name}>
                      {item.name}
                    </span>
                    <small>{(item.size / 1024 / 1024).toFixed(1)} MB</small>
                    <Download size={14} />
                  </a>
                ))}
              </div>
              {!(article.attachments || []).length && (
                <p className="article-attachments-empty">暂无附件</p>
              )}
            </aside>
            <article
              className={`reading-view article-reading${article.coverId ? "" : " text-only"}`}
            >
              {article.coverId && (
                <SafeImage
                  className="reading-cover"
                  src={mediaUrl(article.coverId)}
                  alt={article.title}
                />
              )}
            <ArticleTime
              date={article.date}
              timeZone={content!.location.timeZone}
            />
            {article.title.trim() && (
              <DetailHeading>{article.title}</DetailHeading>
            )}
            {article.author.trim() && (
              <p className="reading-author">作者 · {article.author}</p>
            )}
            {article.summary.trim() && (
              <p className="reading-summary">{article.summary}</p>
            )}
            {article.url && (
              <a
                className="reading-source"
                href={article.url}
                target="_blank"
                rel="noreferrer"
                title={article.url}
              >
                原文链接 · {article.url}
              </a>
            )}
            {(article.category || article.tags?.length > 0) && (
              <div className="article-taxonomy">
                {article.category && (
                  <span className="article-category">
                    {articleLabels.categoryLabel} · {article.category}
                  </span>
                )}
                {(article.tags || []).map((item) => (
                  <span className="article-tag" key={item}>
                    #{item}
                  </span>
                ))}
              </div>
            )}
            <MarkdownView source={article.body} />
            {(article.attachments?.length ?? 0) > 0 && (
              <div className="article-attachments-inline">
                <button
                  type="button"
                  className="article-inline-download-btn"
                  aria-expanded={inlineAttachOpen}
                  onClick={() => setInlineAttachOpen((open) => !open)}
                >
                  <Download size={14} />
                  <span>下载附件（{article.attachments!.length}）</span>
                  <small>{inlineAttachOpen ? "收起" : "展开"}</small>
                </button>
                {inlineAttachOpen && (
                  <div className="article-inline-download-list">
                    {article.attachments!.map((item) => (
                      <a
                        key={item.id}
                        href={`/api/media/${encodeURIComponent(item.id)}?download=1`}
                        download
                      >
                        <span className="article-attachment-name" title={item.name}>
                          {item.name}
                        </span>
                        <small>{(item.size / 1024 / 1024).toFixed(1)} MB</small>
                        <Download size={13} />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
            <ArticleExtras article={article} />
            </article>
          </div>
        </>
      ) : (
        <>
          <div className="article-archive">
              <aside className="article-side-column article-nav-column" aria-label="文章导航">
                <section className="article-author-card">
                  <div className="article-author-profile">
                    <SafeImage
                      src={content!.profile.avatarId ? mediaUrl(content!.profile.avatarId, "thumb") : ""}
                      alt={content!.profile.name}
                    />
                    <div>
                      <strong>{content!.profile.name}</strong>
                      <span>{content!.profile.headline}</span>
                    </div>
                  </div>
                  {(() => {
                    const role = content!.profile.role?.trim() || "";
                    const city =
                      content!.profile.city?.trim() ||
                      content!.location.name?.trim() ||
                      "";
                    return role || city ? (
                      <div className="article-author-role">
                        {role && <strong>{role}</strong>}
                        {city && <span>{city}</span>}
                      </div>
                    ) : null;
                  })()}
                  {(content!.profile.tags || []).length > 0 && (
                    <div className="author-tag-row article-author-tags">
                      {(content!.profile.tags || []).slice(0, 4).map((item, index) => (
                        <span
                          key={item}
                          className={`author-tag author-tag-${[2, 3, 8, 5][index % 4]}`}
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="article-nav-stats">
                    <span><b>{content!.articles.length}</b><small>{archiveLabels.unitArticles}</small></span>
                    <span><b>{categoryCounts.length}</b><small>{archiveLabels.unitCategories}</small></span>
                    <span><b>{articleTags.length}</b><small>{archiveLabels.unitTags}</small></span>
                    <span>
                      <b>
                        {(
                          content!.articles.reduce(
                            (total, article) => total + articleWordCount(article),
                            0,
                          ) / 10000
                        ).toFixed(2)}
                      </b>
                      <small>总字数(万)</small>
                    </span>
                  </div>
                  {content!.social.github && (
                    <a
                      className="article-author-link"
                      href={content!.social.github}
                      target="_blank"
                      rel="noreferrer"
                    >
                      访问主页 <ArrowUpRight size={14} />
                    </a>
                  )}
                </section>
                <section className="article-side-card">
                  <h2>{archiveLabels.recentArticles}</h2>
                  {recentArticles.map((article) => (
                    <button
                      key={article.id}
                      onClick={() => setSelected(article.id)}
                      className="article-recent-item"
                    >
                      <span>{article.title.trim() || "未命名文字"}</span>
                      <small>{article.date.slice(0, 10)}</small>
                    </button>
                  ))}
                </section>
              </aside>
              <section className="article-card-column" aria-label="文章列表">
                {displayedArticles.map((a) => (
                  <article className="article-archive-card" key={a.id}>
                    <button
                      type="button"
                      className="article-card-hit"
                      aria-label={`阅读《${a.title.trim() || "未命名文字"}》`}
                      onClick={() => setSelected(a.id)}
                    />
                    <div className="article-card-content">
                      <div className="article-card-title-row">
                        <h3>{a.title.trim() || "未命名文字"}</h3>
                        {onEditArticle && (
                          <EditButton
                            onClick={() => onEditArticle(a.id)}
                            label={`编辑文章《${a.title.trim() || "未命名文字"}》`}
                          />
                        )}
                      </div>
                      <p>{articleExcerpt(a)}</p>
                      <div className="article-card-meta">
                        {a.category && (
                          <span className="article-category">{a.category}</span>
                        )}
                        {(a.tags || []).map((item) => (
                          <span className="article-tag" key={item}>
                            #{item}
                          </span>
                        ))}
                      </div>
                      <div className="article-card-footer">
                        <div className="article-card-stats">
                          <span>阅读 {metrics?.views[a.id] || 0}</span>
                          <span>点赞 {metrics?.likes[a.id] || 0}</span>
                          <span>评论 {metrics?.comments[a.id] || 0}</span>
                        </div>
                        <div className="article-byline">
                          <span>{a.author.trim() || content!.profile.name}</span>
                          <span>{a.date.slice(0, 10).replaceAll("-", ".")}</span>
                          <span>约 {articleWordCount(a)} 字</span>
                          <ArticleShareButton article={a} variant="stat" />
                        </div>
                      </div>
                    </div>
                    <div className="article-card-cover">
                      {a.coverId ? (
                        <SafeImage
                          src={mediaUrl(a.cardCoverId || a.coverId, "card")}
                          alt={a.title}
                        />
                      ) : (
                        <span>NO COVER</span>
                      )}
                    </div>
                  </article>
                ))}
                {!displayedArticles.length && (
                  <Empty>{content!.labels.empty.articles}</Empty>
                )}
              </section>
              <aside className="article-side-column article-insight-column" aria-label="文章信息">
                <section className="article-side-card">
                  <h2>{archiveLabels.categories}</h2>
                  <button
                    className={`article-category-item${category === "全部" ? " active" : ""}`}
                    onClick={() => setCategory("全部")}
                  >
                    <span>全部</span>
                    <small>{content!.articles.length}</small>
                  </button>
                  {categoryCounts.map(([item, count]) => (
                    <button
                      key={item}
                      className={`article-category-item${category === item ? " active" : ""}`}
                      onClick={() =>
                        setCategory(category === item ? "全部" : item)
                      }
                    >
                      <span>{item}</span>
                      <small>{count}</small>
                    </button>
                  ))}
                </section>
                <section className="article-side-card">
                  <h2>{archiveLabels.tags}</h2>
                  <div className="article-tag-cloud">
                    {articleTags.map((item) => (
                      <button
                        key={item}
                        className={`article-tag-chip${tag === item ? " active" : ""}`}
                        onClick={() => setTag(tag === item ? "全部" : item)}
                      >
                        #{item}
                      </button>
                    ))}
                  </div>
                </section>
              </aside>
            </div>
          </>
        ))}
      {panel === "friends" && <Friends />}
      {panel === "photos" && (
        <Album
          id={selected}
          photos={visiblePhotos}
          onSelect={setSelected}
          onEdit={onEdit}
          fullPage={Boolean(onSelect)}
        />
      )}
      {panel === "projects" &&
        (project ? (
          <article className="reading-view">
            {detailToolbar(readingLabels.projectBack, () => setSelected(""))}
            {project.coverId && (
              <SafeImage
                className="reading-cover"
                src={mediaUrl(project.coverId)}
                alt={project.title}
              />
            )}
            <span className="eyebrow">A WORK IN PROGRESS</span>
            <DetailHeading>{project.title}</DetailHeading>
            <p className="reading-summary">{project.summary}</p>
            <div className="prose">
              {project.description.split(/\n\s*\n/).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
            {project.url && (
              <a
                className="button dark"
                href={project.url}
                target="_blank"
                rel="noreferrer"
              >
                打开项目
                <ArrowUpRight size={16} />
              </a>
            )}
          </article>
        ) : (
          <div className="project-list">
            {visibleProjects.map((p, i) => (
              <button key={p.id} onClick={() => setSelected(p.id)}>
                <span className="project-index">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {p.coverId ? (
                  <SafeImage src={mediaUrl(p.coverId, "thumb")} alt={p.title} />
                ) : (
                  <div className="project-cover-placeholder" aria-hidden="true">
                    <span>{p.title}</span>
                    <i>✳</i>
                  </div>
                )}
                <h3>{p.title}</h3>
                <p>{p.summary}</p>
                <ArrowUpRight size={24} />
              </button>
            ))}
            {!visibleProjects.length && (
              <Empty>{content!.labels.empty.projects}</Empty>
            )}
          </div>
        ))}
      {panel === "collections" &&
        (collection ? (
          <article className="reading-view collection-detail">
            {detailToolbar(readingLabels.collectionBack, () =>
              setSelected(filter === "全部" ? "" : filter),
            )}
            <span className="small-tag">{kindLabels[collection.kind] || collection.kind}</span>
            <DetailHeading>{collection.title}</DetailHeading>
            {collection.imageId && (
              <SafeImage
                className="collection-detail-image"
                src={mediaUrl(collection.imageId)}
                alt={collection.title}
              />
            )}
            <div className="prose">
              {collection.description.split(/\n\s*\n/).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
            {collection.source && (
              <p className="collection-detail-source">
                来源 · {collection.source}
              </p>
            )}
            {collection.url && (
              <a
                className="button dark"
                href={collection.url}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (!isAppMode()) return;
                  event.preventDefault();
                  openInDefaultBrowser(collection.url);
                }}
              >
                {readingLabels.viewSource}
                <ArrowUpRight size={16} />
              </a>
            )}
          </article>
        ) : (
          <>
            <div className="collection-list">
              {content!.collections
                .filter(
                  (c) =>
                    (filter === "全部" || c.kind === filter) &&
                    `${c.title} ${c.description}`
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                )
                .map((c) => (
                  <article key={c.id}>
                    {c.imageId && (
                      <SafeImage src={mediaUrl(c.imageId)} alt={c.title} />
                    )}
                    <div>
                      <span className="small-tag">{c.kind}</span>
                      <h3>
                        <button
                          className="collection-open"
                          aria-label={`查看${c.title}`}
                          onClick={() => {
                            if (isAppMode() && c.url) {
                              openInDefaultBrowser(c.url);
                              return;
                            }
                            setSelected(c.id);
                          }}
                        >
                          {c.title}
                        </button>
                      </h3>
                      <p>{c.description}</p>
                      {c.source && (
                        <small className="source-line">{c.source}</small>
                      )}
                      <span
                        className="collection-detail-hint"
                        aria-hidden="true"
                      >
                        {isAppMode() && c.url ? "打开链接" : "查看详情"}{" "}
                        <ArrowUpRight size={15} />
                      </span>
                      {c.url && (
                        <a
                          className="text-button"
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(event) => {
                            if (!isAppMode()) return;
                            event.preventDefault();
                            openInDefaultBrowser(c.url);
                          }}
                        >
                          查看来源
                          <ArrowUpRight size={15} />
                        </a>
                      )}
                    </div>
                  </article>
                ))}
            </div>
            {!content!.collections.some(
              (c) =>
                (filter === "全部" || c.kind === filter) &&
                `${c.title} ${c.description}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
            ) && <Empty>{content!.labels.empty.collections}</Empty>}
          </>
        ))}
      {panel === "about" && (
        <div className="about-content">
          <div className="about-heading">
            <Cat />
            {onEdit && <EditButton onClick={onEdit} label="编辑认识我" />}
          </div>
          {editing && (
            <p className="about-edit-hint">
              点击下方文字直接修改，点击底部悬浮栏的「保存修改」。
            </p>
          )}
          <AboutText
            field="introduction"
            label="个人介绍"
            className="about-intro"
            maxLength={300}
          />
          <AboutText
            field="description"
            label="简介（与首页共用）"
            maxLength={300}
          />
          <AboutText field="aboutBody" label="认识我正文" maxLength={5000} />
          <AboutText
            field="motto"
            label="寄语（与页脚共用）"
            className="about-motto"
            maxLength={150}
          />
        </div>
      )}
    </>
  );
}


