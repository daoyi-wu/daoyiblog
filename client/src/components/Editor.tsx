import { useState, type ChangeEvent } from "react";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Upload,
  Image as ImageIcon,
} from "lucide-react";
import { useSite } from "../store";
import { Dialog, SafeImage } from "./Common";
import { MusicCover } from "./MusicCover";
import { LocationEditor } from "./LocationEditor";
import { request } from "../api";
import {
  articleDateFromLocal,
  articleDateParts,
  articleDateSchema,
  articleExcerpt,
} from "../../../shared/articles";
import { mediaUrl, type HomeContent, type Media } from "../../../shared/model";
import { MarkdownEditor } from "./Markdown";
export type EditorSection =
  | "location"
  | "labels"
  | "profile"
  | "projects"
  | "articles"
  | "photos"
  | "collections"
  | "friends"
  | "tracks";
type Entry = Record<string, string | boolean | null | string[]>;
type ContentSection = Exclude<EditorSection, "location" | "labels">;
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
    // Keep incomplete or skipped local times in the draft so validation blocks
    // saving them instead of silently retaining a different publication time.
    onChange(articleDateFromLocal(local, timeZone, value) || local);
  };
  return (
    <fieldset className="article-date-fields">
      <legend>发布时间</legend>
      <div>
        <label>
          日期
          <input
            type="date"
            value={day}
            onChange={(e) => updateDate(e.target.value, time)}
            aria-invalid={!valid}
          />
        </label>
        <label>
          时间（可选）
          <input
            type="time"
            step="1"
            value={time}
            onChange={(e) => updateDate(day, e.target.value)}
            aria-invalid={!valid}
          />
        </label>
      </div>
      <div className="article-date-note">
        <small>时区：{timeZone}。时间留空时只显示日期。</small>
        <button
          className="text-button"
          onClick={() => onChange(new Date().toISOString())}
        >
          使用当前时间
        </button>
      </div>
      {!valid && (
        <p className="form-error" role="alert">
          请填写有效日期和时间；夏令时跳过的时段不可用。
        </p>
      )}
    </fieldset>
  );
}
const names: Record<ContentSection, string> = {
  profile: "个人资料与联系",
  projects: "项目",
  articles: "文章",
  photos: "相册与首页照片",
  collections: "收集",
  friends: "友链",
  tracks: "音乐",
};
export function Editor({
  section,
  onClose,
}: {
  section: EditorSection;
  onClose: () => void;
}) {
  if (section === "location") return <LocationEditor onClose={onClose} />;
  if (section === "labels") return <LabelsEditor onClose={onClose} />;
  return (
    <ContentEditor section={section} onClose={onClose} />
  );
}

type LabelGroup = keyof HomeContent["labels"];
const labelFieldGroups: { group: LabelGroup; title: string }[] = [
  { group: "brand", title: "站点标识" },
  { group: "nav", title: "导航与按钮" },
  { group: "home", title: "首页卡片" },
  { group: "sections", title: "栏目页" },
  { group: "reading", title: "阅读页" },
  { group: "archive", title: "文章归档" },
  { group: "empty", title: "空状态" },
  { group: "music", title: "音乐" },
  { group: "contact", title: "留言" },
  { group: "footer", title: "页脚" },
];
const labelFieldNames: Record<string, string> = {
  text: "站点标识文字（留空则跟随名字）",
  home: "首页",
  projects: "项目",
  articles: "文字",
  chat: "聊聊",
  knowMe: "认识我按钮",
  selectedProject: "精选项目眉题",
  ongoing: "持续更新标签",
  viewProjects: "查看项目",
  recentArticles: "最近写下标题",
  all: "全部",
  checkinTitle: "签到标题",
  welcome: "未签到提示",
  checkedIn: "已签到提示（{count} 为次数）",
  todayVisitors: "今日访客",
  totalViews: "累计访问",
  daysOnline: "运行天数",
  recentCollections: "最近收集标题",
  collectionCaption: "收集说明",
  sideNote: "头像旁装饰文字",
  bottomNote: "头像下方装饰文字",
  projectsTitle: "项目栏目标题",
  projectsEyebrow: "项目栏目眉题",
  projectsDescription: "项目栏目说明",
  projectsUnit: "项目数量单位",
  articlesTitle: "文字栏目标题",
  articlesEyebrow: "文字栏目眉题",
  articlesDescription: "文字栏目说明",
  articlesUnit: "文字数量单位",
  photosTitle: "相册栏目标题",
  photosEyebrow: "相册栏目眉题",
  photosDescription: "相册栏目说明",
  photosUnit: "照片数量单位",
  collectionsTitle: "收集栏目标题",
  collectionsEyebrow: "收集栏目眉题",
  collectionsDescription: "收集栏目说明",
  collectionsUnit: "收集数量单位",
  friendsTitle: "友链栏目标题",
  friendsEyebrow: "友链栏目眉题",
  friendsDescription: "友链栏目说明",
  friendsUnit: "朋友数量单位",
  articleSearch: "文章搜索占位",
  articleFilter: "文章筛选标题",
  allCategories: "全部分类",
  allTags: "全部标签",
  categoryLabel: "分类",
  tagsLabel: "标签",
  like: "点赞",
  liked: "已点赞",
  comments: "评论标题",
  commentName: "评论称呼标签",
  commentNamePlaceholder: "评论称呼占位",
  commentEmail: "评论邮箱标签",
  commentEmailPlaceholder: "评论邮箱占位",
  commentBody: "评论内容标签",
  commentBodyPlaceholder: "评论内容占位",
  commentSubmit: "发表评论",
  commentSending: "正在发送",
  commentEmpty: "评论为空",
  commentPrivacy: "评论隐私提示",
  articleBack: "文章返回文字",
  projectBack: "项目返回文字",
  collectionBack: "收集返回文字",
  tocTitle: "目录标题",
  tocCount: "目录节数单位",
  collectionAll: "收集筛选 · 全部",
  collectionPhoto: "收集筛选 · 图片",
  collectionSite: "收集筛选 · 网站",
  collectionIdea: "收集筛选 · 灵感",
  collectionSearch: "收集搜索占位",
  viewSource: "查看来源按钮",
  categories: "分类标题",
  tags: "标签标题",
  data: "数据标题",
  unitArticles: "文章数量单位",
  unitCategories: "分类数量单位",
  unitTags: "标签数量单位",
  unitWords: "字数单位",
  collectionsHome: "首页收集为空",
  tracks: "音乐为空",
  listEyebrow: "音乐列表眉题（{count} 为数量）",
  current: "当前歌曲",
  playing: "正在播放",
  selected: "当前选择",
  unnamed: "未命名歌曲",
  playingShort: "播放中",
  selectedShort: "已选择",
  emptyTrack: "默认歌名",
  emptyArtist: "默认歌手提示",
  successTitle: "留言成功标题",
  thanks: "留言感谢语",
  delivered: "留言送达提示",
  replyHint: "邮箱回复提示",
  back: "回到页面",
  intro: "留言说明",
  nameLabel: "称呼标签",
  namePlaceholder: "称呼占位",
  emailLabel: "邮箱标签",
  emailPlaceholder: "邮箱占位",
  optional: "选填",
  messageLabel: "留言标签",
  messagePlaceholder: "留言占位",
  privacy: "隐私提示",
  website: "网站（蜜罐）",
  submit: "发送留言",
  sending: "正在发送",
  socials: "社交账号提示",
  madeWith: "页脚寄语",
  admin: "管理",
  administrator: "管理员",
  weatherAndMark: "天气与标识",
  mark: "标识说明",
};

function labelName(group: LabelGroup, key: string): string {
  const overrides: Record<string, string> = {
    "empty.photos": "相册为空",
    "empty.friendsTitle": "友链空标题",
    "music.eyebrow": "音乐眉题",
    "music.title": "音乐标题",
    "sources.weather": "天气与标识",
    "archive.recentArticles": "最近文章标题",
  };
  return overrides[`${group}.${key}`] || labelFieldNames[key] || key;
}

function LabelsEditor({ onClose }: { onClose: () => void }) {
  const { content, change } = useSite();
  const [active, setActive] = useState<LabelGroup>(labelFieldGroups[0].group);
  const [query, setQuery] = useState("");
  const current = labelFieldGroups.find(({ group }) => group === active)!;
  const entries = Object.entries(content!.labels[active]).filter(
    ([key]) =>
      !query.trim() ||
      labelName(active, key).includes(query.trim()) ||
      key.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const update = (key: string, value: string) =>
    change((c) => ({
      ...c,
      labels: {
        ...c.labels,
        [active]: { ...c.labels[active], [key]: value },
      },
    }));

  return (
    <Dialog
      title="全站文案"
      eyebrow="访客看到的文字都在这里，改完点底部「保存修改」发布"
      wide
      className="labels-dialog"
      onClose={onClose}
    >
      <div className="labels-shell">
        <aside className="labels-nav" aria-label="文案分组">
          <div className="labels-nav-title">文案分组</div>
          {labelFieldGroups.map(({ group, title }) => (
            <button
              key={group}
              type="button"
              className={group === active ? "active" : ""}
              aria-pressed={group === active}
              onClick={() => {
                setActive(group);
                setQuery("");
              }}
            >
              <span>{title}</span>
              <small>{Object.keys(content!.labels[group]).length}</small>
            </button>
          ))}
        </aside>
        <section className="labels-main">
          <header className="labels-main-head">
            <div>
              <h3>{current.title}</h3>
              <p>修改后点击底部「保存修改」发布</p>
            </div>
            <label className="labels-search">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索文案…"
                aria-label="搜索文案"
              />
            </label>
          </header>
          <div className="labels-fields">
            {entries.map(([key, value]) => (
              <label className="label-field" key={key}>
                <span className="label-field-top">
                  <b>{labelName(active, key)}</b>
                  <code>{active}.{key}</code>
                </span>
                <textarea
                  rows={value.length > 60 ? 3 : 2}
                  value={value}
                  onChange={(event) => update(key, event.target.value)}
                />
              </label>
            ))}
            {!entries.length && (
              <p className="labels-empty">没有匹配的文案，换个关键词试试。</p>
            )}
          </div>
        </section>
      </div>
    </Dialog>
  );
}
function ContentEditor({
  section,
  onClose,
}: {
  section: ContentSection;
  onClose: () => void;
}) {
  const { content, change } = useSite();
  const [selected, setSelected] = useState<string | null>(
      section === "profile" ? null : content![section][0]?.id || null,
    ),
    [uploading, setUploading] = useState(false),
    [uploadError, setUploadError] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const list = section === "profile" ? [] : content![section];
  const entry = (section === "profile"
    ? { ...content!.profile, ...content!.social }
    : list.find((i) => i.id === selected)) as unknown as Entry | undefined;
  const update = (key: string, value: string | boolean | null | string[]) => {
    change((c) =>
      section === "profile"
        ? ["github", "email", "xiaohongshu", "bilibili", "wechat", "wechatQrId"].includes(key)
          ? { ...c, social: { ...c.social, [key]: value } }
          : { ...c, profile: { ...c.profile, [key]: value } }
        : ({
            ...c,
            [section]: c[section].map((i) =>
              i.id === selected ? { ...i, [key]: value } : i,
            ),
          } as HomeContent),
    );
  };
  const add = () => {
    const id = crypto.randomUUID();
    const base = { id, title: "" };
    let item: unknown;
    if (section === "projects")
      item = {
        ...base,
        title: "新项目",
        summary: "",
        description: "",
        coverId: null,
        url: "",
      };
    if (section === "articles")
      item = {
        ...base,
        summary: "",
        body: "",
        date: new Date().toISOString(),
        coverId: null,
        url: "",
        category: "",
        tags: [],
      };
    if (section === "photos")
      item = {
        ...base,
        title: "新的照片",
        mediaId: "",
        caption: "",
        location: "",
        source: "",
        demo: false,
      };
    if (section === "collections")
      item = {
        ...base,
        title: "新的灵感",
        description: "",
        kind: "灵感",
        imageId: null,
        url: "",
        source: "",
        demo: false,
      };
    if (section === "friends")
      item = {
        ...base,
        title: "新的朋友",
        description: "",
        url: "",
        avatarId: null,
      };
    if (section === "tracks")
      item = {
        ...base,
        title: "新的音乐",
        artist: "",
        audioId: "",
        coverId: null,
        demo: false,
        source: "",
      };
    if (section !== "profile") {
      change(
        (c) => ({ ...c, [section]: [...c[section], item] }) as HomeContent,
      );
      setSelected(id);
    }
  };
  const remove = () => {
    if (
      !window.confirm(
        section === "friends"
          ? "移除这条友链？保存修改后生效。"
          : "从首页移除这条内容？保存修改后生效。",
      )
    )
      return;
    if (section === "profile") return;
    const next = list.filter((i) => i.id !== selected);
    change((c) => ({ ...c, [section]: next }) as HomeContent);
    setSelected(next[0]?.id || null);
  };
  const move = (offset: number) => {
    if (section === "profile") return;
    const at = list.findIndex((i) => i.id === selected),
      to = at + offset;
    if (to < 0 || to >= list.length) return;
    const next = [...list];
    [next[at], next[to]] = [next[to], next[at]];
    change((c) => ({ ...c, [section]: next }) as HomeContent);
  };
  const commitTagDraft = () => {
    const tag = tagDraft.trim();
    if (!tag) return;
    const tags = Array.isArray(entry?.tags) ? entry.tags : [];
    if (!tags.includes(tag) && tags.length < 12) update("tags", [...tags, tag]);
    setTagDraft("");
  };
  const commitProfileTag = () => {
    const tag = tagDraft.trim();
    if (!tag) return;
    const tags = Array.isArray(entry?.tags) ? (entry.tags as string[]) : [];
    if (!tags.includes(tag) && tags.length < 8)
      update("tags", [...tags, tag]);
    setTagDraft("");
  };
  const file = async (
    e: ChangeEvent<HTMLInputElement>,
    field: string,
    kind: "image" | "audio",
  ) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const currentId = selected;
    setUploading(true);
    setUploadError("");
    try {
      const data = new FormData();
      data.append("file", f);
      const m = await request<Media>(`/api/media?kind=${kind}`, {
        method: "POST",
        body: data,
      });
      change((c) =>
        section === "profile"
          ? ["github", "email", "xiaohongshu", "bilibili", "wechat", "wechatQrId"].includes(field)
            ? { ...c, social: { ...c.social, [field]: m.id } }
            : { ...c, profile: { ...c.profile, [field]: m.id } }
          : ({
              ...c,
              [section]: c[section].map((i) =>
                i.id === currentId ? { ...i, [field]: m.id } : i,
              ),
            } as HomeContent),
      );
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };
  const field = (
    key: string,
    label: string,
    multiline = false,
    type = "text",
    placeholder = "",
  ) => (
    <label key={key}>
      {label}
      {multiline ? (
        <textarea
          value={String(entry?.[key] ?? "")}
          rows={key === "body" ? 10 : 3}
          placeholder={placeholder}
          onChange={(e) => update(key, e.target.value)}
        />
      ) : (
        <input
          type={type}
          placeholder={placeholder}
          value={String(entry?.[key] ?? "")}
          onChange={(e) => update(key, e.target.value)}
        />
      )}
    </label>
  );
  const asset = (
    key: string,
    label: string,
    kind: "image" | "audio" = "image",
  ) => (
    <div className="asset-field" key={key}>
      <span>{label}</span>
      {section === "tracks" && key === "coverId" ? (
        <MusicCover
          key={String(entry?.audioId || "") + String(entry?.coverId || "")}
          className="editor-image music-cover-preview"
          coverId={entry?.coverId ? String(entry.coverId) : null}
          audioId={entry?.audioId ? String(entry.audioId) : null}
          alt="音乐封面"
        />
      ) : (
        entry?.[key] &&
        kind === "image" && (
          <SafeImage
            className="editor-image"
            src={mediaUrl(String(entry[key]))}
            alt={label}
          />
        )
      )}
      <div>
        <label className="upload-button">
          <Upload size={14} />
          {uploading ? "上传中…" : entry?.[key] ? "替换文件" : "上传文件"}
          <input
            aria-label={`上传${label}`}
            type="file"
            accept={
              kind === "image"
                ? "image/jpeg,image/png,image/webp"
                : ".mp3,.m4a,.wav"
            }
            disabled={uploading}
            onChange={(e) => void file(e, key, kind)}
          />
        </label>
        {entry?.[key] && (
          <small>{kind === "audio" ? "音频已上传" : "图片已上传"}</small>
        )}
        {entry?.[key] && key !== "mediaId" && key !== "audioId" && (
          <button className="text-button" onClick={() => update(key, null)}>
            {section === "tracks" && key === "coverId"
              ? "恢复自动封面"
              : "移除"}
          </button>
        )}
      </div>
    </div>
  );
  return (
    <Dialog
      title={`编辑${names[section]}`}
      eyebrow="修改会暂存于页面，点击底部「保存修改」后发布"
      busy={uploading}
      wide
      onClose={() => {
        if (!uploading) onClose();
      }}
    >
      <div
        className={`editor-layout ${section === "profile" ? "profile-only" : ""}`}
      >
        {section !== "profile" && (
          <aside className="editor-list">
            {list.map((i, index) => (
              <button
                key={i.id}
                onClick={() => {
                  if (!uploading) setSelected(i.id);
                }}
                className={selected === i.id ? "selected" : ""}
              >
                <small>{String(index + 1).padStart(2, "0")}</small>
                <span>
                  {i.title.trim() ||
                    ("body" in i
                      ? articleExcerpt(i).slice(0, 36) || "新的文字"
                      : "未命名")}
                </span>
              </button>
            ))}
            <button className="add-entry" onClick={add} disabled={uploading}>
              <Plus size={15} />
              添加{names[section]}
            </button>
          </aside>
        )}
        <div className="editor-fields">
          {entry ? (
            <>
              {section !== "profile" && (
                <div className="entry-tools">
                  <span>内容顺序</span>
                  <button
                    aria-label="上移内容"
                    onClick={() => move(-1)}
                    disabled={uploading || list[0]?.id === selected}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    aria-label="下移内容"
                    onClick={() => move(1)}
                    disabled={uploading || list.at(-1)?.id === selected}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    className="delete-entry"
                    onClick={remove}
                    disabled={uploading}
                  >
                    <Trash2 size={14} />
                    删除
                  </button>
                </div>
              )}
              {section === "profile" ? (
                <>
                  {asset("avatarId", "个人头像")}
                  {field("name", "名字")}
                  {field("headline", "首页标题", true)}
                  {field("role", "职位（文章页个人卡片）")}
                  {field("city", "城市（文章页个人卡片，留空取顶部地点）")}
                  {field("introduction", "个人介绍", true)}
                  {field("description", "首页描述", true)}
                  {field("aboutBody", "认识我正文", true)}
                  {field("eyebrow", "顶部标签")}
                  {field("motto", "页脚寄语")}
                  <div className="editor-tags-field">
                    <span>博客标签</span>
                    <input
                      value={tagDraft}
                      placeholder="输入后按回车添加（最多 8 个）"
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitProfileTag();
                        } else if (e.key === "Backspace" && !tagDraft) {
                          const tags = (entry?.tags as string[]) ?? [];
                          if (tags.length)
                            update("tags", tags.slice(0, -1));
                        }
                      }}
                      onBlur={commitProfileTag}
                    />
                    <div className="tag-chips">
                      {((entry?.tags as string[]) ?? []).map((tag) => (
                        <button
                          type="button"
                          className="tag-chip"
                          key={tag}
                          aria-label={`删除标签 ${tag}`}
                          onClick={() =>
                            update(
                              "tags",
                              ((entry?.tags as string[]) ?? []).filter(
                                (item) => item !== tag,
                              ),
                            )
                          }
                        >
                          {tag} ×
                        </button>
                      ))}
                    </div>
                    <small>这些标签会显示在文章页左侧的博主卡片里，最多展示前 3 个（底色各不相同）。</small>
                  </div>
                  {field("xiaohongshu", "小红书主页链接")}
                  {field("wechat", "微信号")}
                  {asset("wechatQrId", "微信二维码")}
                </>
              ) : (
                <>
                  {field(
                    "title",
                    section === "friends"
                      ? "网站名称"
                      : section === "articles"
                        ? "标题（可选）"
                        : "标题",
                    false,
                    "text",
                    section === "articles" ? "留空即可直接展示文字" : "",
                  )}
                  {section === "projects" && (
                    <>
                      {field("summary", "简介", true)}
                      {field("description", "项目说明", true)}
                      {field("url", "项目链接")}
                      {asset("coverId", "项目封面")}
                      <small>不设置封面时，显示默认笔记应用示意图。</small>
                    </>
                  )}
                  {section === "articles" && (
                    <>
                      {field("category", "分类")}
                      <label>
                        标签
                        <input
                          value={tagDraft}
                          placeholder="输入一个标签后按回车添加"
                          onChange={(event) => setTagDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              commitTagDraft();
                            }
                          }}
                          onBlur={commitTagDraft}
                        />
                      </label>
                      <div className="tag-chips">
                        {(Array.isArray(entry?.tags) ? entry.tags : []).map(
                          (tag) => (
                            <button
                              key={tag}
                              type="button"
                              className="tag-chip"
                              aria-label={`删除标签 ${tag}`}
                              onClick={() =>
                                update(
                                  "tags",
                                  (Array.isArray(entry?.tags) ? entry.tags : []).filter(
                                    (item) => item !== tag,
                                  ),
                                )
                              }
                            >
                              {tag} ×
                            </button>
                          ),
                        )}
                      </div>
                      {field(
                        "summary",
                        "摘要（可选）",
                        true,
                        "text",
                        "留空时，列表自动显示正文开头",
                      )}
                      <ArticleDateEditor
                        value={String(entry.date)}
                        timeZone={content!.location.timeZone}
                        onChange={(value) => update("date", value)}
                      />
                      <label className="markdown-field-label">
                        正文 · Markdown 实时渲染
                        <MarkdownEditor
                          value={String(entry?.body ?? "")}
                          onChange={(next) => update("body", next)}
                          placeholder={"# 一级标题\n\n正文内容，支持 **粗体**、*斜体*、[链接](url)、列表、引用、代码块和图片。"}
                        />
                      </label>
                      {field("url", "外部文章链接（可选）")}
                      {asset("coverId", "文章封面（可选）")}
                      <small>
                        不上传封面即使用纯文字布局；已有封面可以直接移除。
                      </small>
                    </>
                  )}
                  {section === "photos" && (
                    <>
                      {asset("mediaId", "照片")}
                      {field("caption", "照片说明", true)}
                      {field("location", "拍摄地点")}
                    </>
                  )}
                  {section === "collections" && (
                    <>
                      <label>
                        分类
                        <select
                          aria-label="分类"
                          value={String(entry.kind)}
                          onChange={(e) => update("kind", e.target.value)}
                        >
                          {["图片", "网站", "灵感"].map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </label>
                      {field("description", "说明", true)}
                      {field("url", "来源链接")}
                      {asset("imageId", "灵感图片")}
                    </>
                  )}
                  {section === "friends" && (
                    <>
                      {field("description", "一句话介绍", true)}
                      {field("url", "网站链接", false, "url")}
                      {asset("avatarId", "友链头像")}
                      <small>
                        链接需以 https:// 或 http:// 开头；头像可留空。
                      </small>
                    </>
                  )}
                  {section === "tracks" && (
                    <>
                      {field("artist", "艺术家")}
                      {asset("audioId", "音乐", "audio")}
                      {asset("coverId", "音乐封面")}
                      <small>
                        自动读取歌曲内嵌封面，没有封面时显示默认唱片；也可以上传自己的封面。
                      </small>
                    </>
                  )}
                  {["photos", "collections", "tracks"].includes(section) &&
                    field("source", "素材来源（可选）")}
                </>
              )}
              {uploadError && (
                <p role="alert" className="form-error">
                  {uploadError}
                </p>
              )}
              <div className="editor-done">
                <button
                  className="button dark"
                  disabled={uploading}
                  onClick={onClose}
                >
                  {section === "friends" ? "返回友链预览" : "返回首页预览"}
                </button>
              </div>
            </>
          ) : (
            <div className="empty-content">
              <ImageIcon size={32} />
              <p>添加第一条内容，开始填满这个空间。</p>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
