import { z } from "zod";
import { articleDateSchema } from "./articles.js";
const text = (max: number) => z.string().max(max);
const id = z.string().min(1, "请补全内容或先上传所需素材。").max(80);
const mediaId = id.nullable();
const webLink = text(2048).refine(
  (v) =>
    !v ||
    (/^https?:\/\//i.test(v) &&
      (() => {
        try {
          new URL(v);
          return true;
        } catch {
          return false;
        }
      })()),
  "请输入 http 或 https 链接",
);
export const projectSchema = z.object({
  id,
  title: text(100),
  summary: text(240),
  description: text(20000),
  coverId: mediaId,
  url: webLink,
});
export const articleAttachmentSchema = z.object({
  id,
  name: text(200),
  size: z.number().int().nonnegative().default(0),
  mime: text(120).default(""),
});
export type ArticleAttachment = z.infer<typeof articleAttachmentSchema>;

export const articleSchema = z.object({
  id,
  title: text(160),
  summary: text(200),
  body: text(50000),
  date: articleDateSchema,
  coverId: mediaId,
  // 方形卡片封面（列表卡用），由封面裁切时从框选区域产出；老数据没有该字段
  cardCoverId: mediaId.optional(),
  url: webLink,
  author: text(60).default(""),
  category: text(80).default(""),
  tags: z.array(text(40)).max(12).default([]),
  attachments: z.array(articleAttachmentSchema).max(20).default([]),
});

// 分类 / 标签的「词表」：记录已有分类及该分类下用过的标签，供编辑页点选与删除。
// 删除词条只影响选择列表，不会改动任何已发布文章里的 category / tags。
export const taxonomyGroupSchema = z.object({
  name: text(80).default(""),
  tags: z.array(text(40)).max(60).default([]),
});
export const taxonomySchema = z.array(taxonomyGroupSchema).max(100).default([]);
export type TaxonomyGroup = z.infer<typeof taxonomyGroupSchema>;

export function deriveTaxonomy(
  articles: { category?: string; tags?: string[] }[],
): TaxonomyGroup[] {
  const map = new Map<string, string[]>();
  for (const article of articles) {
    const name = (article.category || "").trim();
    const tags = article.tags || [];
    if (!name && !tags.length) continue;
    if (!map.has(name)) map.set(name, []);
    const list = map.get(name)!;
    for (const tag of tags) {
      const value = tag.trim();
      if (value && !list.includes(value)) list.push(value);
    }
  }
  return [...map.entries()].map(([name, tags]) => ({ name, tags }));
}

export const articleCommentSchema = z.object({
  submissionId: z.uuid(),
  name: z.string().trim().max(60).default(""),
  email: z.email().max(254).or(z.literal("")),
  body: z.string().trim().min(1, "请写下评论内容。").max(2000),
  parentId: z.string().max(80).default(""),
  replyTo: z.string().trim().max(60).default(""),
  website: z.string().max(0, "评论提交失败，请重试。").default(""),
});
export const photoSchema = z.object({
  id,
  mediaId: id,
  title: text(160),
  caption: text(2000),
  location: text(160),
  source: text(2000),
  demo: z.boolean(),
});
export const collectionSchema = z.object({
  id,
  title: text(160),
  description: text(2000),
  kind: z.enum(["图片", "网站", "灵感"]),
  imageId: mediaId,
  url: webLink,
  source: text(2000),
  demo: z.boolean(),
});
export const friendSchema = z.object({
  id,
  title: text(80).trim().min(1, "请填写友链的网站名称"),
  description: text(300),
  url: z.string().trim().min(1, "请填写友链的网站链接").pipe(webLink),
  avatarId: mediaId,
});
export const trackSchema = z.object({
  id,
  title: text(160),
  artist: text(160),
  audioId: id,
  coverId: mediaId,
  demo: z.boolean(),
  source: text(2000),
});
export const timeZoneSchema = z
  .string()
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value }).format();
      return true;
    } catch {
      return false;
    }
  }, "请选择有效时区");
export const weatherLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timeZone: timeZoneSchema,
});
export const locationSchema = weatherLocationSchema.extend({
  name: z.string().trim().min(1, "请填写地点名称").max(80),
  region: z.string().trim().max(40),
});
export type SiteLocation = z.infer<typeof locationSchema>;
export type WeatherLocation = z.infer<typeof weatherLocationSchema>;
export interface LocationResult extends SiteLocation {
  country: string;
  area: string;
}
export const DEFAULT_LOCATION: SiteLocation = {
  name: "Sydney",
  region: "AU",
  timeZone: "Australia/Sydney",
  latitude: -33.8688,
  longitude: 151.2093,
};
export const weatherLocationKey = (location: WeatherLocation) =>
  `${location.latitude},${location.longitude},${location.timeZone}`;
export const DEFAULT_ABOUT_BODY =
  "这是我的个人空间。把作品、文字和日常放在一起，也为下一次突如其来的灵感，留一个位置。";
export const siteThemeSchema = z.enum(["fresh", "blush", "midnight"]);
export type SiteTheme = z.infer<typeof siteThemeSchema>;

const label = (max = 200) => z.string().max(max);
export const labelsSchema = z.object({
  brand: z.object({
    text: label(40),
  }),
  nav: z.object({
    home: label(20),
    projects: label(20),
    articles: label(20),
    photos: label(20),
    collections: label(20),
    friends: label(20),
    chat: label(20),
  }),
  home: z.object({
    knowMe: label(40),
    selectedProject: label(80),
    ongoing: label(40),
    viewProjects: label(40),
    recentArticles: label(60),
    all: label(20),
    checkinTitle: label(80),
    welcome: label(120),
    checkedIn: label(160),
    todayVisitors: label(40),
    totalViews: label(40),
    daysOnline: label(40),
    recentCollections: label(60),
    collectionCaption: label(160),
    sideNote: label(120),
    bottomNote: label(120),
  }),
  sections: z.object({
    projectsTitle: label(80),
    projectsEyebrow: label(80),
    projectsDescription: label(300),
    projectsUnit: label(40),
    articlesTitle: label(80),
    articlesEyebrow: label(80),
    articlesDescription: label(300),
    articlesUnit: label(40),
    photosTitle: label(80),
    photosEyebrow: label(80),
    photosDescription: label(300),
    photosUnit: label(40),
    collectionsTitle: label(80),
    collectionsEyebrow: label(80),
    collectionsDescription: label(300),
    collectionsUnit: label(40),
    friendsTitle: label(80),
    friendsEyebrow: label(80),
    friendsDescription: label(300),
    friendsUnit: label(40),
    articleSearch: label(80),
    articleFilter: label(80),
    allCategories: label(80),
    allTags: label(80),
    categoryLabel: label(40),
    tagsLabel: label(40),
    like: label(40),
    liked: label(40),
    comments: label(80),
    commentName: label(80),
    commentNamePlaceholder: label(80),
    commentEmail: label(80),
    commentEmailPlaceholder: label(80),
    commentBody: label(80),
    commentBodyPlaceholder: label(160),
    commentSubmit: label(40),
    commentSending: label(40),
    commentEmpty: label(160),
    commentPrivacy: label(200),
  }),
  reading: z.object({
    articleBack: label(40),
    projectBack: label(40),
    collectionBack: label(40),
    tocTitle: label(40),
    tocCount: label(40),
    collectionAll: label(40),
    collectionPhoto: label(40),
    collectionSite: label(40),
    collectionIdea: label(40),
    collectionSearch: label(80),
    viewSource: label(40),
  }),
  archive: z.object({
    recentArticles: label(40),
    categories: label(40),
    tags: label(40),
    data: label(40),
    unitArticles: label(20),
    unitCategories: label(20),
    unitTags: label(20),
    unitWords: label(20),
  }),
  empty: z.object({
    photos: label(160),
    articles: label(160),
    projects: label(160),
    collections: label(160),
    collectionsHome: label(160),
    tracks: label(160),
    friendsTitle: label(80),
    friends: label(200),
  }),
  music: z.object({
    eyebrow: label(80),
    title: label(80),
    listEyebrow: label(100),
    current: label(80),
    playing: label(40),
    selected: label(40),
    unnamed: label(80),
    playingShort: label(40),
    selectedShort: label(40),
    emptyTrack: label(80),
    emptyArtist: label(80),
  }),
  contact: z.object({
    title: label(80),
    successTitle: label(80),
    thanks: label(120),
    delivered: label(200),
    replyHint: label(200),
    back: label(40),
    intro: label(300),
    nameLabel: label(80),
    namePlaceholder: label(80),
    emailLabel: label(80),
    emailPlaceholder: label(80),
    optional: label(40),
    messageLabel: label(80),
    messagePlaceholder: label(200),
    privacy: label(200),
    website: label(40),
    submit: label(40),
    sending: label(40),
    socials: label(120),
  }),
  footer: z.object({
    sources: label(40),
    madeWith: label(100),
    admin: label(40),
    administrator: label(40),
  }),
  sources: z.object({
    intro: label(300),
    photos: label(40),
    collections: label(40),
    music: label(40),
    weather: label(40),
    mark: label(300),
  }),
});
export type Labels = z.infer<typeof labelsSchema>;
export const DEFAULT_LABELS: Labels = {
  brand: {
    text: "",
  },
  nav: {
    home: "首页",
    projects: "项目",
    articles: "文字",
    photos: "相册",
    collections: "收集",
    friends: "友链",
    chat: "聊聊",
  },
  home: {
    knowMe: "认识我",
    selectedProject: "01 / SELECTED PROJECT",
    ongoing: "持续更新",
    viewProjects: "查看项目",
    recentArticles: "最近写下的",
    all: "全部",
    checkinTitle: "来过，留个脚印。",
    welcome: "很高兴，今天也在这里遇见你。",
    checkedIn: "今天已签到，累计留下 {count} 次足迹。",
    todayVisitors: "今日访客",
    totalViews: "累计访问",
    daysOnline: "运行天数",
    recentCollections: "最近收集",
    collectionCaption: "一些值得留下的灵感。",
    sideNote: "A Brighter Daily Life",
    bottomNote: "A PERSONAL SPACE / 2026",
  },
  sections: {
    projectsTitle: "作品与实验",
    projectsEyebrow: "SELECTED WORK",
    projectsDescription: "把好奇心，变成可以触碰的作品。",
    projectsUnit: "个项目",
    articlesTitle: "最近写下的",
    articlesEyebrow: "NOTES & THOUGHTS",
    articlesDescription: "关于创造，也关于正在发生的日常。",
    articlesUnit: "篇文字",
    photosTitle: "日常切片",
    photosEyebrow: "LITTLE MOMENTS",
    photosDescription: "走走，停停。留住一些喜欢的片刻。",
    photosUnit: "张照片",
    collectionsTitle: "收集一点喜欢",
    collectionsEyebrow: "A CABINET OF CURIOSITIES",
    collectionsDescription: "图片、网站，以及一闪而过的灵感。",
    collectionsUnit: "份收藏",
    friendsTitle: "去朋友家坐坐",
    friendsEyebrow: "FRIENDS & NEIGHBORS",
    friendsDescription: "顺着链接，遇见一些有趣的人和他们的小小世界。",
    friendsUnit: "位朋友",
    articleSearch: "搜索文章标题、正文、分类或标签",
    articleFilter: "筛选文章",
    allCategories: "全部分类",
    allTags: "全部标签",
    categoryLabel: "分类",
    tagsLabel: "标签",
    like: "点赞",
    liked: "已点赞",
    comments: "评论",
    commentName: "怎么称呼你",
    commentNamePlaceholder: "你的名字或昵称",
    commentEmail: "邮箱（选填）",
    commentEmailPlaceholder: "方便回复你",
    commentBody: "写下你的评论",
    commentBodyPlaceholder: "读完这篇文章，你有什么想法？",
    commentSubmit: "发表评论",
    commentSending: "正在发送…",
    commentEmpty: "还没有评论，来留下第一条吧。",
    commentPrivacy: "评论会显示在文章下方；邮箱仅用于回复，不会公开显示。",
  },
  reading: {
    articleBack: "全部文章",
    projectBack: "所有项目",
    collectionBack: "返回收集",
    tocTitle: "目录",
    tocCount: "节",
    collectionAll: "全部",
    collectionPhoto: "图片",
    collectionSite: "网站",
    collectionIdea: "灵感",
    collectionSearch: "找一点灵感…",
    viewSource: "查看来源",
  },
  archive: {
    recentArticles: "最近文章",
    categories: "分类",
    tags: "标签",
    data: "数据",
    unitArticles: "文章",
    unitCategories: "分类",
    unitTags: "标签",
    unitWords: "字",
  },
  empty: {
    photos: "相册还空着，期待下一张喜欢的照片。",
    articles: "这里会慢慢长出新的文字。",
    projects: "新的作品正在路上。",
    collections: "这个角落还没有收集到灵感。",
    collectionsHome: "留一份喜欢的灵感。",
    tracks: "还没有歌曲，添加音乐后就会显示在这里。",
    friendsTitle: "给朋友留个位置",
    friends: "这里会慢慢收集朋友们的网站。下一次来，也许就有新的相遇。",
  },
  music: {
    eyebrow: "ON REPEAT",
    title: "此刻的旋律",
    listEyebrow: "ON REPEAT / {count} 首歌曲",
    current: "当前歌曲",
    playing: "正在播放",
    selected: "当前选择",
    unnamed: "未命名歌曲",
    playingShort: "播放中",
    selectedShort: "已选择",
    emptyTrack: "等一首喜欢的歌",
    emptyArtist: "登录后添加音乐",
  },
  contact: {
    title: "留一句话吧。",
    successTitle: "留言已收到。",
    thanks: "谢谢你，来这里打个招呼。",
    delivered: "留言已送达我的私人留言箱。",
    replyHint: "有留下邮箱的话，我们也可以继续聊聊。",
    back: "回到页面",
    intro: "关于作品、合作，或只是分享一个有趣的想法。",
    nameLabel: "怎么称呼你",
    namePlaceholder: "你的名字或昵称",
    emailLabel: "邮箱",
    emailPlaceholder: "方便我回复你",
    optional: "选填",
    messageLabel: "想说的话",
    messagePlaceholder: "最近在做什么？有什么想一起聊聊的？",
    privacy: "留言仅我可见，邮箱用于回复。",
    website: "网站",
    submit: "发送留言",
    sending: "正在发送…",
    socials: "也可以在这里找到我",
  },
  footer: {
    sources: "素材说明",
    madeWith: "Made with curiosity.",
    admin: "管理",
    administrator: "管理员",
  },
  sources: {
    intro: "页面内容由站主管理；素材来源列于下方。",
    photos: "照片",
    collections: "收集",
    music: "音乐",
    weather: "天气与标识",
    mark: "时区。像素牛为本项目原创品牌标识。",
  },
};
export function mergeLabels(value: Partial<Labels> | undefined | null): Labels {
  const base = DEFAULT_LABELS;
  const input = value || {};
  const group = <K extends keyof Labels>(key: K): Labels[K] => ({
    ...base[key],
    ...((input[key] as object | undefined) || {}),
  });
  return {
    brand: group("brand"),
    nav: group("nav"),
    home: group("home"),
    sections: group("sections"),
    reading: group("reading"),
    archive: group("archive"),
    empty: group("empty"),
    music: group("music"),
    contact: group("contact"),
    footer: group("footer"),
    sources: group("sources"),
  };
}
export const contentSchema = z
  .object({
    theme: siteThemeSchema.default("fresh"),
    location: locationSchema.default(() => ({ ...DEFAULT_LOCATION })),
    labels: labelsSchema.default(() => mergeLabels(undefined)),
    profile: z.object({
      name: text(40),
      avatarId: mediaId.default(null),
      headline: text(160),
      role: text(40).default(""),
      city: text(40).default(""),
      introduction: text(300),
      description: text(300),
      aboutBody: text(5000).default(DEFAULT_ABOUT_BODY),
      eyebrow: text(100),
      motto: text(150),
      // 文章页博主卡片里的一行标签，由「关于/个人资料」编辑器维护
      tags: z.array(text(24)).max(8).default([]),
    }),
    social: z.object({
      github: webLink,
      xiaohongshu: webLink.default(""),
      bilibili: webLink.default(""),
      wechat: text(60).default(""),
      wechatQrId: mediaId.default(null),
      email: text(254).refine(
        (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
        "请输入有效邮箱",
      ),
    }),
    projects: z.array(projectSchema).max(100),
    articles: z.array(articleSchema).max(100),
    taxonomy: taxonomySchema,
    photos: z.array(photoSchema).max(200),
    collections: z.array(collectionSchema).max(200),
    friends: z.array(friendSchema).max(100).default([]),
    tracks: z.array(trackSchema).max(100),
  })
  .superRefine((c, ctx) => {
    for (const key of [
      "projects",
      "articles",
      "photos",
      "collections",
      "friends",
      "tracks",
    ] as const) {
      const ids = c[key].map((v) => v.id);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "内容标识不能重复",
        });
    }
  });
export type HomeContent = z.infer<typeof contentSchema>;
export const messageSchema = z.object({
  submissionId: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1, "请留下你的称呼。")
    .max(60, "称呼请控制在 60 字以内。"),
  email: z
    .string()
    .trim()
    .max(254)
    .refine(
      (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      "请输入有效邮箱，或留空。",
    ),
  body: z
    .string()
    .trim()
    .min(1, "先写下一点想说的话吧。")
    .max(2000, "留言请控制在 2000 字以内。"),
  website: z.string().max(0, "暂时无法提交，请重试。").default(""),
});
export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  body: string;
  createdAt: string;
  read: boolean;
}
export interface MessageInbox {
  messages: ContactMessage[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
}
export type Project = z.infer<typeof projectSchema>;
export type Article = z.infer<typeof articleSchema>;
export type Photo = z.infer<typeof photoSchema>;
export type Collection = z.infer<typeof collectionSchema>;
export type Friend = z.infer<typeof friendSchema>;
export type Track = z.infer<typeof trackSchema>;
export interface HomeResponse {
  revision: number;
  content: HomeContent;
}
export interface Stats {
  todayVisitors: number;
  totalViews: number;
  daysOnline: number;
  checkedIn: boolean;
  checkins: number;
  likeCount: number;
  liked: boolean;
}
export interface ArticleLikeState {
  count: number;
  liked: boolean;
}
export interface ArticleComment {
  id: string;
  parentId: string;
  replyTo: string;
  name: string;
  body: string;
  createdAt: string;
  likes: number;
  dislikes: number;
  reaction: -1 | 0 | 1;
}
export interface ArticleCommentsResponse {
  comments: ArticleComment[];
  total: number;
}
export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  email?: string;
}
export interface VisitorState {
  auth: AuthStatus;
  stats: Stats;
}
export interface Media {
  id: string;
  kind: "image" | "audio";
  url: string;
  duration?: number;
}
export interface Weather {
  available: boolean;
  temperature?: number;
  code?: number;
  updatedAt?: string;
  stale?: boolean;
}
/**
 * 媒体地址。size 控制服务端派生尺寸：
 * - "thumb"：800px 缩略图（列表小图）
 * - "card"：800×800 方形卡片图（卡片封面，按裁切区）
 * 不传则返回原图（详情页、正文图用）
 */
export const mediaUrl = (
  id: string | null | undefined,
  size?: "thumb" | "card",
) =>
  id
    ? `/api/media/${encodeURIComponent(id)}${size ? `?size=${size}` : ""}`
    : "";
export type MediaKind = "image" | "audio" | "attachment";
export function referencedMedia(
  c: HomeContent,
): Map<string, MediaKind> {
  const refs = new Map<string, MediaKind>();
  const add = (id: string | null, kind: MediaKind = "image") => {
    if (id) {
      if (refs.has(id) && refs.get(id) !== kind)
        throw new Error("同一素材不能同时用于图片和音频");
      refs.set(id, kind);
    }
  };
  add(c.profile.avatarId);
  add(c.social.wechatQrId);
  c.photos.forEach((p) => add(p.mediaId));
  c.projects.forEach((p) => add(p.coverId));
  c.articles.forEach((p) => {
    add(p.coverId);
    add(p.cardCoverId ?? null);
    // 正文里插入的图片（Markdown 中的 /api/media/<id>）也要算作公开引用，
    // 否则未登录访客读取时会被当作草稿素材拒绝（404）。
    for (const match of p.body.matchAll(/\/api\/media\/([A-Za-z0-9_-]+)/g)) {
      const id = match[1];
      if (id && !refs.has(id)) refs.set(id, "image");
    }
    // 文章附件对访客公开
    for (const attachment of p.attachments || [])
      if (attachment.id && !refs.has(attachment.id))
        refs.set(attachment.id, "attachment");
  });
  c.collections.forEach((p) => add(p.imageId));
  c.friends.forEach((p) => add(p.avatarId));
  c.tracks.forEach((p) => {
    add(p.audioId, "audio");
    add(p.coverId);
  });
  return refs;
}
export function zonedDay(date: Date, timeZone = DEFAULT_LOCATION.timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
