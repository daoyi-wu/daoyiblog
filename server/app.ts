import express from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { SiteAuth } from "./auth.js";
import {
  contentSchema,
  articleCommentSchema,
  referencedMedia,
  zonedDay,
  weatherLocationSchema,
  type WeatherLocation,
  type LocationResult,
  type Stats,
  type ArticleLikeState,
  type ArticleCommentsResponse,
  type Weather,
} from "../shared/model.js";
import {
  HttpError,
  importAudio,
  importImage,
  importAttachment,
  createAudioCoverReader,
} from "./media.js";
import { readHome } from "./db.js";
import { createWeatherService } from "./weather.js";
import { createLocationSearch } from "./locations.js";
import { mountMessages } from "./messages.js";
export interface AppOptions {
  auth: SiteAuth;
  uploads: string;
  secret: string;
  trustProxy?: number | false;
  staticDir?: string;
  secure?: boolean;
  now?: () => Date;
  weather?: (location: WeatherLocation) => Promise<Weather>;
  locations?: (query: string) => Promise<LocationResult[]>;
}
export function createApp(db: DatabaseSync, o: AppOptions) {
  const app = express();
  if (o.trustProxy !== undefined) app.set("trust proxy", o.trustProxy);
  const now = o.now || (() => new Date());
  const weather = o.weather || createWeatherService();
  const locations = o.locations || createLocationSearch();
  const siteTimeZone = () => readHome(db).content.location.timeZone;
  const audioCover = createAudioCoverReader(db, o.uploads);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.use(
    "/api",
    (_req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      next();
    },
    o.auth.originGuard,
  );
  o.auth.mount(app);
  const signed = (id: string) =>
    `${id}.${createHmac("sha256", o.secret).update(id).digest("hex")}`;
  const getVisitor = (req: express.Request, res: express.Response) => {
    const raw = req.headers.cookie
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("hejia-home-visitor="))
      ?.slice(19);
    let visitor = "";
    if (raw && /^[\da-f-]{36}\.[\da-f]{64}$/.test(raw)) {
      const expected = signed(raw.slice(0, 36));
      if (
        Buffer.byteLength(raw) === Buffer.byteLength(expected) &&
        timingSafeEqual(Buffer.from(raw), Buffer.from(expected)) &&
        db.prepare("SELECT id FROM visitors WHERE id=?").get(raw.slice(0, 36))
      )
        visitor = raw.slice(0, 36);
    }
    if (!visitor) {
      visitor = randomUUID();
      db.prepare("INSERT INTO visitors(id) VALUES(?)").run(visitor);
      res.cookie("hejia-home-visitor", signed(visitor), {
        httpOnly: true,
        sameSite: "lax",
        secure: o.secure ?? false,
        path: "/api",
        maxAge: 365 * 86400000,
      });
    }
    return visitor;
  };
  const stats = (visitor: string): Stats => {
    const timeZone = siteTimeZone();
    const day = zonedDay(now(), timeZone);
    const started = String(
      db.prepare("SELECT value FROM settings WHERE key='startedAt'").get()!
        .value,
    );
    return {
      todayVisitors: Number(
        db
          .prepare(
            "SELECT COUNT(DISTINCT visitor_id) n FROM visits WHERE day=?",
          )
          .get(day)!.n,
      ),
      totalViews: Number(db.prepare("SELECT COUNT(*) n FROM visits").get()!.n),
      daysOnline: Math.max(
        1,
        Math.floor(
          (Date.parse(day) -
            Date.parse(zonedDay(new Date(started), timeZone))) /
            86400000,
        ) + 1,
      ),
      checkedIn: !!db
        .prepare("SELECT 1 FROM checkins WHERE visitor_id=? AND day=?")
        .get(visitor, day),
      checkins: Number(
        db
          .prepare("SELECT COUNT(*) n FROM checkins WHERE visitor_id=?")
          .get(visitor)!.n,
      ),
      likeCount: Number(db.prepare("SELECT COUNT(*) n FROM likes").get()!.n),
      liked: !!db
        .prepare("SELECT 1 FROM likes WHERE visitor_id=?")
        .get(visitor),
    };
  };
  app.get("/api/home", (_req, res) => {
    const home = readHome(db);
    // Version the response shape as well as edits, so an upgrade also
    // invalidates browser caches created before new settings existed.
    res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    res.setHeader("ETag", `"home-v5-${home.revision}"`);
    res.json(home);
  });
  app.put("/api/home", o.auth.requireAdmin, (req, res) => {
    const input = z
      .object({ revision: z.number().int().positive(), content: contentSchema })
      .safeParse(req.body);
    if (!input.success)
      throw new HttpError(
        400,
        input.error.issues[0]?.message || "请检查内容格式。",
      );
    let refs: Map<string, "image" | "audio" | "attachment">;
    try {
      refs = referencedMedia(input.data.content);
    } catch {
      throw new HttpError(400, "素材类型不匹配。");
    }
    for (const [id, kind] of refs) {
      const m = db.prepare("SELECT kind FROM media WHERE id=?").get(id);
      if (!m || m.kind !== kind)
        throw new HttpError(400, "部分素材已不存在或类型不正确，请重新选择。");
    }
    const result = db
      .prepare(
        "UPDATE site_content SET data=?,revision=revision+1 WHERE id=1 AND revision=?",
      )
      .run(JSON.stringify(input.data.content), input.data.revision);
    if (!result.changes)
      throw new HttpError(
        409,
        "另一个窗口已更新首页。你的草稿仍在，请先取消编辑并重新载入，再重新应用修改。",
      );
    res.json(readHome(db));
  });
  app.get("/api/state", async (req, res) => {
    const visitor = getVisitor(req, res),
      session = await o.auth.session(req);
    res.json({
      auth: {
        initialized: o.auth.initialized(),
        authenticated: !!session,
        ...(session ? { email: session.user.email } : {}),
      },
      stats: stats(visitor),
    });
  });
  app.get("/api/stats", (req, res) => res.json(stats(getVisitor(req, res))));
  const limiter = rateLimit({
    windowMs: 60000,
    limit: 90,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "操作有点频繁，请稍后重试。" },
  });
  const articleLikes = (visitor: string, articleId: string): ArticleLikeState => ({
    count: Number(
      db
        .prepare("SELECT COUNT(*) n FROM article_likes WHERE article_id=?")
        .get(articleId)!.n,
    ),
    liked: !!db
      .prepare("SELECT 1 FROM article_likes WHERE article_id=? AND visitor_id=?")
      .get(articleId, visitor),
  });
  app.get("/api/articles/metrics", (req, res) => {
    const visitor = getVisitor(req, res);
    const likes = db
      .prepare("SELECT article_id, COUNT(*) count FROM article_likes GROUP BY article_id")
      .all();
    const comments = db
      .prepare("SELECT article_id, COUNT(*) count FROM article_comments WHERE approved=1 GROUP BY article_id")
      .all();
    const views = db
      .prepare("SELECT article_id, COUNT(*) count FROM article_views GROUP BY article_id")
      .all();
    const toMap = (rows: Record<string, unknown>[]) =>
      Object.fromEntries(rows.map((row) => [String(row.article_id), Number(row.count)]));
    res.json({
      likes: toMap(likes),
      comments: toMap(comments),
      views: toMap(views),
      visitor,
    });
  });
  app.post("/api/articles/:id/views", (req, res) => {
    const visitor = getVisitor(req, res);
    db.prepare(
      "INSERT OR IGNORE INTO article_views(article_id,visitor_id) VALUES(?,?)",
    ).run(String(req.params.id), visitor);
    res.json({ ok: true });
  });
  app.get("/api/articles/:id/likes", (req, res) => {
    res.json(articleLikes(getVisitor(req, res), String(req.params.id)));
  });
  app.post("/api/articles/:id/likes", limiter, (req, res) => {
    const visitor = getVisitor(req, res);
    const body = z.object({ liked: z.boolean() }).safeParse(req.body);
    if (!body.success) throw new HttpError(400, "点赞状态无效。");
    if (body.data.liked)
      db.prepare(
        "INSERT OR IGNORE INTO article_likes(article_id,visitor_id) VALUES(?,?)",
      ).run(String(req.params.id), visitor);
    else
      db
        .prepare("DELETE FROM article_likes WHERE article_id=? AND visitor_id=?")
        .run(String(req.params.id), visitor);
    res.json(articleLikes(visitor, String(req.params.id)));
  });
  const commentLimiter = rateLimit({
    windowMs: 15 * 60000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "评论有点频繁，请稍后再试。" },
  });
  app.get("/api/articles/:id/comments", (req, res) => {
    const articleId = String(req.params.id);
    const visitor = getVisitor(req, res);
    const rows = db
      .prepare(
        "SELECT id,parent_id,reply_to,name,body,created_at FROM article_comments WHERE article_id=? AND approved=1 ORDER BY created_at,id DESC LIMIT 300",
      )
      .all(articleId);
    const reactions = db
      .prepare(
        "SELECT comment_id,value,COUNT(*) count FROM article_comment_reactions GROUP BY comment_id,value",
      )
      .all() as {
      comment_id: string;
      value: number;
      count: number;
    }[];
    const mine = db
      .prepare("SELECT comment_id,value FROM article_comment_reactions WHERE visitor_id=?")
      .all(visitor) as { comment_id: string; value: number }[];
    const reactionMap = new Map<string, { likes: number; dislikes: number; reaction: -1 | 0 | 1 }>();
    for (const reaction of reactions) {
      const current = reactionMap.get(reaction.comment_id) || { likes: 0, dislikes: 0, reaction: 0 };
      if (reaction.value === 1) current.likes = reaction.count;
      else current.dislikes = reaction.count;
      reactionMap.set(reaction.comment_id, current);
    }
    for (const reaction of mine) {
      const current = reactionMap.get(reaction.comment_id) || { likes: 0, dislikes: 0, reaction: 0 };
      current.reaction = reaction.value === 1 ? 1 : -1;
      reactionMap.set(reaction.comment_id, current);
    }
    const response: ArticleCommentsResponse = {
      comments: rows.map((row) => ({
        id: String(row.id),
        parentId: String(row.parent_id || ""),
        replyTo: String(row.reply_to || ""),
        name: String(row.name),
        body: String(row.body),
        createdAt: String(row.created_at),
        ...(reactionMap.get(String(row.id)) || { likes: 0, dislikes: 0, reaction: 0 }),
      })),
      total: Number(
        db
          .prepare(
            "SELECT COUNT(*) n FROM article_comments WHERE article_id=? AND approved=1",
          )
          .get(articleId)!.n,
      ),
    };
    res.json(response);
  });
  app.post("/api/articles/:id/comments", commentLimiter, (req, res) => {
    const input = articleCommentSchema.safeParse(req.body);
    if (!input.success)
      throw new HttpError(
        400,
        input.error.issues[0]?.message || "请检查评论内容。",
      );
    const articleId = String(req.params.id);
    if (!readHome(db).content.articles.some((a) => a.id === articleId))
      throw new HttpError(404, "这篇文章不存在。");
    const visitor = getVisitor(req, res);
    const { submissionId, email, body, parentId, replyTo } = input.data;
    const year = now().getUTCFullYear();
    const name = `访客-${year}${String(now().getUTCMonth() + 1).padStart(2, "0")}${String(now().getUTCDate()).padStart(2, "0")}${visitor.slice(0, 3).replace(/\D/g, "").padStart(3, "0")}`;
    const previous = db
      .prepare("SELECT visitor_id,email,body,parent_id,reply_to FROM article_comments WHERE id=?")
      .get(submissionId);
    if (previous) {
      if (
        previous.visitor_id !== visitor ||
        previous.email !== email ||
        previous.body !== body ||
        String(previous.parent_id || "") !== parentId ||
        String(previous.reply_to || "") !== replyTo
      )
        throw new HttpError(409, "这条评论已提交，请修改内容后重新发送。");
      res.json({ received: true });
      return;
    }
    db.prepare(
      "INSERT INTO article_comments(id,article_id,visitor_id,name,email,body,parent_id,reply_to,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      submissionId,
      articleId,
      visitor,
      name,
      email,
      body,
      parentId,
      replyTo,
      now().toISOString(),
    );
    res.status(201).json({ received: true });
  });
  app.post("/api/articles/:id/comments/:commentId/reaction", commentLimiter, (req, res) => {
    const parsed = z.object({ value: z.union([z.literal(1), z.literal(-1)]) }).safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "操作无效。");
    const visitor = getVisitor(req, res);
    const commentId = String(req.params.commentId);
    const current = db
      .prepare("SELECT value FROM article_comment_reactions WHERE comment_id=? AND visitor_id=?")
      .get(commentId, visitor) as { value: number } | undefined;
    if (current?.value === parsed.data.value)
      db.prepare("DELETE FROM article_comment_reactions WHERE comment_id=? AND visitor_id=?").run(commentId, visitor);
    else
      db.prepare(
        "INSERT INTO article_comment_reactions(comment_id,visitor_id,value) VALUES(?,?,?) ON CONFLICT(comment_id,visitor_id) DO UPDATE SET value=excluded.value",
      ).run(commentId, visitor, parsed.data.value);
    res.json({ ok: true });
  });
  // 管理员删除评论：连同其下的所有子回复与表情一起删除
  app.delete(
    "/api/articles/:id/comments/:commentId",
    o.auth.requireAdmin,
    (req, res) => {
      const articleId = String(req.params.id);
      const commentId = String(req.params.commentId);
      const rows = db
        .prepare("SELECT id,parent_id FROM article_comments WHERE article_id=?")
        .all(articleId) as { id: string; parent_id: string | null }[];
      if (!rows.some((row) => String(row.id) === commentId))
        throw new HttpError(404, "评论不存在或已删除。");
      const ids = [commentId];
      for (let i = 0; i < ids.length; i++) {
        for (const row of rows)
          if (String(row.parent_id || "") === ids[i]) ids.push(String(row.id));
      }
      const marks = ids.map(() => "?").join(",");
      db.prepare(
        `DELETE FROM article_comment_reactions WHERE comment_id IN (${marks})`,
      ).run(...ids);
      db.prepare(
        `DELETE FROM article_comments WHERE article_id=? AND id IN (${marks})`,
      ).run(articleId, ...ids);
      res.json({ ok: true, removed: ids.length });
    },
  );
  app.post("/api/visits", limiter, async (req, res) => {
    const visitor = getVisitor(req, res);
    const p = z.object({ pageViewId: z.uuid() }).safeParse(req.body);
    if (!p.success) throw new HttpError(400, "访问标识无效。");
    if (!(await o.auth.session(req)))
      db.prepare(
        "INSERT OR IGNORE INTO visits(id,visitor_id,day) VALUES(?,?,?)",
      ).run(p.data.pageViewId, visitor, zonedDay(now(), siteTimeZone()));
    res.json(stats(visitor));
  });
  app.post("/api/checkin", limiter, (req, res) => {
    const visitor = getVisitor(req, res);
    db.prepare(
      "INSERT OR IGNORE INTO checkins(visitor_id,day) VALUES(?,?)",
    ).run(visitor, zonedDay(now(), siteTimeZone()));
    res.json(stats(visitor));
  });
  app.post("/api/likes", limiter, (req, res) => {
    const visitor = getVisitor(req, res);
    const body = z.object({ liked: z.boolean() }).safeParse(req.body);
    if (!body.success) throw new HttpError(400, "点赞状态无效。");
    if (body.data.liked)
      db.prepare("INSERT OR IGNORE INTO likes(visitor_id) VALUES(?)").run(
        visitor,
      );
    else db.prepare("DELETE FROM likes WHERE visitor_id=?").run(visitor);
    res.json(stats(visitor));
  });
  const locationLimiter = rateLimit({
    windowMs: 60000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "地点查询有点频繁，请稍后重试。" },
  });
  app.get("/api/weather", async (_req, res) =>
    res.json(await weather(readHome(db).content.location)),
  );
  // 访客浏览器定位后的天气（公开接口，按经纬度+时区查询，限流）
  app.get("/api/weather/at", locationLimiter, async (req, res) => {
    const parsed = weatherLocationSchema.safeParse({
      latitude: Number(req.query.latitude),
      longitude: Number(req.query.longitude),
      timeZone: String(req.query.timeZone || ""),
    });
    if (!parsed.success) throw new HttpError(400, "天气位置无效。");
    res.json(await weather(parsed.data));
  });
  app.get(
    "/api/locations",
    o.auth.requireAdmin,
    locationLimiter,
    async (req, res) => {
      const parsed = z.string().trim().min(2).max(80).safeParse(req.query.q);
      if (!parsed.success)
        throw new HttpError(400, "请输入 2 至 80 个字的城市名称。");
      res.json(await locations(parsed.data));
    },
  );
  app.post(
    "/api/weather/preview",
    o.auth.requireAdmin,
    locationLimiter,
    async (req, res) => {
      const parsed = weatherLocationSchema.safeParse(req.body);
      if (!parsed.success) throw new HttpError(400, "请检查天气位置和时区。");
      res.json(await weather(parsed.data));
    },
  );
  mountMessages(app, db, o.auth, getVisitor, now);
  const incoming = join(o.uploads, "incoming");
  mkdirSync(incoming, { recursive: true });
  const IMAGE_MAX = 20 * 1024 * 1024; // 图片上限 20 MB
  const AUDIO_MAX = 600 * 1024 * 1024; // 音频上限 600 MB（容纳约 500 MB 的单个文件）
  const ATTACHMENT_MAX = 500 * 1024 * 1024; // 附件上限 500 MB
  const upload = multer({
    dest: incoming,
    limits: { fileSize: AUDIO_MAX, files: 1, fields: 2 },
  });
  app.post(
    "/api/media",
    o.auth.requireAdmin,
    upload.single("file"),
    async (req, res) => {
      if (!req.file) throw new HttpError(400, "请选择文件。");
      try {
        const kind = req.query.kind;
        if (!["image", "audio", "attachment"].includes(String(kind)))
          throw new HttpError(400, "请选择图片、音乐或附件素材。");
        if (kind === "image" && req.file.size > IMAGE_MAX)
          throw new HttpError(400, "图片不能超过 20 MB。");
        if (kind === "attachment" && req.file.size > ATTACHMENT_MAX)
          throw new HttpError(400, "单个附件不能超过 500 MB。");
        let id: string;
        let attachmentName: string | undefined;
        if (kind === "audio") {
          id = await importAudio(db, o.uploads, req.file.path);
        } else if (kind === "attachment") {
          // multer 按 latin1 解析 filename，中文名需转回 UTF-8
          const rawName = req.file.originalname || "附件";
          const originalName = /[\u0080-\u00ff]/.test(rawName)
            ? Buffer.from(rawName, "latin1").toString("utf8")
            : rawName;
          const imported = await importAttachment(
            db,
            o.uploads,
            req.file.path,
            originalName,
            req.file.mimetype,
          );
          id = imported.id;
          attachmentName = imported.name;
        } else {
          id = await importImage(db, o.uploads, req.file.path);
        }
        const row = db
          .prepare("SELECT duration FROM media WHERE id=?")
          .get(id)!;
        res.status(201).json({
          id,
          kind,
          url: `/api/media/${id}`,
          ...(attachmentName ? { name: attachmentName } : {}),
          ...(req.file.size ? { size: req.file.size } : {}),
          ...(row.duration ? { duration: Number(row.duration) } : {}),
        });
      } finally {
        // Windows 下 sharp 可能还短暂占用文件，带重试删除临时文件
        await rm(req.file.path, {
          force: true,
          maxRetries: 5,
          retryDelay: 60,
        }).catch(() => {});
      }
    },
  );
  app.get("/api/media/:id", async (req, res) => {
    const row = db.prepare("SELECT * FROM media WHERE id=?").get(req.params.id);
    if (!row) throw new HttpError(404, "素材不存在。");
    const publicMedia = referencedMedia(readHome(db).content);
    const isPublic = publicMedia.has(String(req.params.id));
    if (!isPublic && !(await o.auth.session(req)))
      throw new HttpError(404, "素材不存在。");
    const size = String(req.query.size || "");
    const thumb =
      size === "thumb" &&
      (row.kind === "audio" ? await audioCover(String(row.id)) : row.thumb);
    if (size === "thumb" && row.kind === "audio" && !thumb)
      throw new HttpError(404, "这首音乐没有内嵌封面。");
    // 方形卡片封面档；老数据没有该派生图时回退到缩略图
    const card = size === "card" ? row.card || row.thumb : null;
    res.setHeader(
      "Content-Type",
      String(thumb || card ? "image/webp" : row.mime),
    );
    // 附件下载：带原始文件名，强制浏览器保存而不是打开
    if (req.query.download === "1") {
      const home = readHome(db).content;
      const attachment = home.articles
        .flatMap((article) => article.attachments || [])
        .find((item) => item.id === req.params.id);
      const fallback = String(row.filename).replace(/\.bin$/, "");
      const safeName = (attachment?.name || fallback).replace(/[\r\n"\\]/g, "_");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      );
    }
    // Published media uses immutable UUID URLs. Draft-only uploads stay private.
    res.setHeader(
      "Cache-Control",
      isPublic ? "public, max-age=31536000, immutable" : "private, no-store",
    );
    res.sendFile(resolve(o.uploads, String(thumb || card || row.filename)));
  });
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "接口不存在。" }),
  );
  if (o.staticDir) {
    // Vite fingerprints files under /assets, so they are safe to cache forever.
    app.use(
      "/assets",
      express.static(join(o.staticDir, "assets"), {
        immutable: true,
        maxAge: "1y",
      }),
    );
    app.use(express.static(o.staticDir, { index: false, maxAge: 0 }));
    // 分享出去的 /articles?item=<id> 由服务端注入文章标题/摘要/封面，
    // 微信、微博、QQ 等抓取预览时才能拿到正确的卡片，而不是站点通用标题。
    const escapeMeta = (value: string) =>
      value.replace(/[&<>"']/g, (char) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
          char
        ]!,
      );
    const withArticleMeta = (req: express.Request, html: string) => {
      const id = typeof req.query.item === "string" ? req.query.item : "";
      if (req.path !== "/articles" || !id) return html;
      const home = readHome(db).content;
      const article = home.articles.find((item) => item.id === id);
      if (!article) return html;
      const title = article.title.trim() || "未命名文字";
      const description =
        article.summary.trim() ||
        article.body
          .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
          .replace(/[#*>`|\[\]()\-]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 140);
      const origin = `${req.protocol}://${req.get("host") || ""}`;
      const url = `${origin}/articles?item=${encodeURIComponent(id)}`;
      const image = article.coverId ? `${origin}/api/media/${article.coverId}` : "";
      const tags = [
        `<title>${escapeMeta(`${title} · ${home.profile.name}`)}</title>`,
        `<meta name="description" content="${escapeMeta(description)}" />`,
        `<meta property="og:type" content="article" />`,
        `<meta property="og:site_name" content="${escapeMeta(home.profile.name)}" />`,
        `<meta property="og:title" content="${escapeMeta(title)}" />`,
        `<meta property="og:description" content="${escapeMeta(description)}" />`,
        `<meta property="og:url" content="${escapeMeta(url)}" />`,
        image ? `<meta property="og:image" content="${escapeMeta(image)}" />` : "",
        `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
      ]
        .filter(Boolean)
        .join("\n    ");
      return html
        .replace(/<title>[\s\S]*?<\/title>/, tags)
        .replace(/<meta\s+name="description"[\s\S]*?\/>/, "");
    };
    app.get(
      [
        "/",
        "/login",
        "/edit",
        "/projects",
        "/articles",
        "/photos",
        "/collections",
        "/friends",
      ],
      async (req, res, next) => {
        try {
          const html = await readFile(join(o.staticDir!, "index.html"), "utf8");
          res.setHeader("Cache-Control", "no-cache");
          res.type("html").send(withArticleMeta(req, html));
        } catch (error) {
          next(error);
        }
      },
    );
  }
  app.use(
    (
      error: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (error instanceof HttpError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      if (error instanceof multer.MulterError) {
        res.status(400).json({
          error: "文件过大或上传无效，请使用 20 MB 以内图片或 600 MB 以内音频。",
        });
        return;
      }
      if ((error as { type?: string }).type === "entity.too.large") {
        res.status(413).json({ error: "内容过大，请缩短正文。" });
        return;
      }
      if ((error as { type?: string }).type === "entity.parse.failed") {
        res.status(400).json({ error: "内容格式无效。" });
        return;
      }
      console.error(error.message);
      res.status(500).json({ error: "暂时无法完成，请稍后重试。" });
    },
  );
  return app;
}
