import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  DEFAULT_ABOUT_BODY,
  DEFAULT_LOCATION,
  deriveTaxonomy,
  mergeLabels,
  type HomeContent,
  type HomeResponse,
} from "../shared/model.js";
export function openDatabase(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS site_content (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY,kind TEXT NOT NULL,filename TEXT NOT NULL,thumb TEXT,card TEXT,mime TEXT NOT NULL,width INTEGER,height INTEGER,duration REAL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS visitors (id TEXT PRIMARY KEY,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS visits (id TEXT PRIMARY KEY,visitor_id TEXT NOT NULL REFERENCES visitors(id),day TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS visit_day_visitor ON visits(day,visitor_id);
CREATE TABLE IF NOT EXISTS checkins (visitor_id TEXT NOT NULL REFERENCES visitors(id),day TEXT NOT NULL,PRIMARY KEY(visitor_id,day));
CREATE TABLE IF NOT EXISTS likes (visitor_id TEXT PRIMARY KEY REFERENCES visitors(id));
CREATE TABLE IF NOT EXISTS article_likes (article_id TEXT NOT NULL,visitor_id TEXT NOT NULL REFERENCES visitors(id),PRIMARY KEY(article_id,visitor_id));
CREATE TABLE IF NOT EXISTS article_comments (id TEXT PRIMARY KEY,article_id TEXT NOT NULL,visitor_id TEXT NOT NULL REFERENCES visitors(id),name TEXT NOT NULL,email TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS article_comments_article_created ON article_comments(article_id,created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS article_views (article_id TEXT NOT NULL,visitor_id TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(article_id,visitor_id));
CREATE TABLE IF NOT EXISTS article_comment_reactions (comment_id TEXT NOT NULL,visitor_id TEXT NOT NULL,value INTEGER NOT NULL CHECK(value IN (-1,1)),PRIMARY KEY(comment_id,visitor_id));
CREATE TABLE IF NOT EXISTS contact_messages (id TEXT PRIMARY KEY, visitor_id TEXT NOT NULL REFERENCES visitors(id), name TEXT NOT NULL, email TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS contact_messages_created ON contact_messages(created_at DESC,id DESC);`);
  for (const column of [
    "ALTER TABLE article_comments ADD COLUMN parent_id TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE article_comments ADD COLUMN reply_to TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE media ADD COLUMN card TEXT",
  ]) {
    try {
      db.exec(column);
    } catch {
      // Existing databases already have the column.
    }
  }
  db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)").run(
    "startedAt",
    new Date().toISOString(),
  );
  return db;
}
export function readHome(db: DatabaseSync): HomeResponse {
  const row = db
    .prepare("SELECT revision,data FROM site_content WHERE id=1")
    .get();
  if (!row) throw new Error("首页尚未初始化");
  const content = JSON.parse(String(row.data)) as HomeContent;
  content.theme ??= "fresh";
  content.profile.avatarId ??= null;
  content.profile.aboutBody ??= DEFAULT_ABOUT_BODY;
  content.profile.tags = Array.isArray(content.profile.tags)
    ? Array.from(
        new Set(
          content.profile.tags
            .map((tag) => String(tag ?? "").trim())
            .filter(Boolean)
            .slice(0, 8),
        ),
      )
    : [];
  content.social.xiaohongshu ??= "";
  content.social.bilibili ??= "";
  content.friends ??= [];
  content.location ??= { ...DEFAULT_LOCATION };
  for (const article of content.articles || []) {
    article.category ??= "";
    article.tags ??= [];
    article.author ??= "";
    article.url ??= "";
    article.attachments = Array.isArray(article.attachments)
      ? article.attachments.filter((item) => item && item.id)
      : [];
  }
  // 老数据没有分类/标签词表时，从现有文章里推导一份（之后由编辑页保存时落库）
  if (!Array.isArray(content.taxonomy)) {
    content.taxonomy = deriveTaxonomy(content.articles || []);
  } else {
    content.taxonomy = content.taxonomy.map((group) => ({
      name: String(group?.name ?? ""),
      tags: Array.from(
        new Set(
          (Array.isArray(group?.tags) ? group.tags : [])
            .map((tag) => String(tag ?? "").trim())
            .filter(Boolean),
        ),
      ),
    }));
  }
  content.labels = mergeLabels(content.labels);
  return { revision: Number(row.revision), content };
}
