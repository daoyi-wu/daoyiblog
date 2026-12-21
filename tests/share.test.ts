import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import request from "supertest";
import { openDatabase } from "../server/db";
import { createSiteAuth } from "../server/auth";
import { createApp } from "../server/app";
import { seed } from "../server/seed";

test("文章分享链接带专属预览信息，普通页面保持通用标题", async () => {
  const folder = await mkdtemp(join(tmpdir(), "hejia-share-"));
  const db = openDatabase(join(folder, "site.db"));
  const uploads = join(folder, "uploads");
  const staticDir = join(folder, "static");
  await mkdir(staticDir, { recursive: true });
  await seed(db, uploads, resolve("assets/demo"));
  const row = db
    .prepare("SELECT data FROM site_content WHERE id=1")
    .get() as { data: string };
  const content = JSON.parse(row.data);
  content.profile.name = "DaoYi";
  content.articles = [
    {
      ...content.articles[0],
      id: "share-1",
      title: '分享测试 & "标题"',
      summary: "这是分享摘要",
      coverId: content.articles[0].coverId || null,
    },
  ];
  db.prepare("UPDATE site_content SET data=? WHERE id=1").run(
    JSON.stringify(content),
  );
  await writeFile(
    join(staticDir, "index.html"),
    '<!doctype html><html><head><meta\n name="description"\n content="站点通用描述"\n/>\n<title>个人空间</title></head><body></body></html>',
  );
  const app = createApp(db, {
    auth: await createSiteAuth(db, {
      secret: "test-secret-for-share-meta-tests-32chars",
      setupToken: "test-token",
      baseURL: "http://127.0.0.1:4999",
      trustedOrigins: ["http://127.0.0.1:4999"],
      secure: false,
    }),
    uploads,
    secret: "test-secret-for-share-meta-tests-32chars",
    staticDir,
    weather: async () => ({ available: false }),
    locations: async () => [],
  });

  const detail = await request(app)
    .get("/articles?item=share-1")
    .set("Host", "wudaoyi.fun")
    .expect(200);
  assert.equal(detail.headers["cache-control"], "no-cache");
  assert.match(
    detail.text,
    /<title>分享测试 &amp; &quot;标题&quot; · DaoYi<\/title>/,
  );
  assert.match(detail.text, /<meta name="description" content="这是分享摘要" \/>/);
  assert.match(detail.text, /<meta property="og:type" content="article" \/>/);
  assert.match(
    detail.text,
    /<meta property="og:title" content="分享测试 &amp; &quot;标题&quot;" \/>/,
  );
  assert.match(
    detail.text,
    /<meta property="og:url" content="http:\/\/wudaoyi\.fun\/articles\?item=share-1" \/>/,
  );
  assert.match(detail.text, /<meta property="og:image" content="http:\/\/wudaoyi\.fun\/api\/media\//);
  assert.doesNotMatch(detail.text, /站点通用描述|<title>个人空间<\/title>/);

  const other = await request(app).get("/articles").set("Host", "wudaoyi.fun").expect(200);
  assert.match(other.text, /<title>个人空间<\/title>/);
  assert.match(other.text, /站点通用描述/);
  assert.doesNotMatch(other.text, /og:title/);

  const unknown = await request(app).get("/articles?item=nope").expect(200);
  assert.doesNotMatch(unknown.text, /og:title/);
  db.close();
});
