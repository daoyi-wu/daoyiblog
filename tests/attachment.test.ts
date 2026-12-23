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

test("附件可上传、下载，保存后对访客公开", async () => {
  const folder = await mkdtemp(join(tmpdir(), "hejia-attach-"));
  const db = openDatabase(join(folder, "site.db"));
  const uploads = join(folder, "uploads");
  const staticDir = join(folder, "static");
  await mkdir(staticDir, { recursive: true });
  await writeFile(join(staticDir, "index.html"), "<!doctype html><title>x</title>");
  await seed(db, uploads, resolve("assets/demo"));
  const auth = await createSiteAuth(db, {
    secret: "attachment-test-secret-0123456789",
    setupToken: "attachment-test-token",
    baseURL: "http://127.0.0.1:4999",
    trustedOrigins: ["http://127.0.0.1:4999"],
    secure: false,
  });
  const app = createApp(db, {
    auth,
    uploads,
    secret: "attachment-test-secret-0123456789",
    staticDir,
    weather: async () => ({ available: false }),
    locations: async () => [],
  });
  const admin = request.agent(app);
  const guest = request.agent(app);

  // 用 setup 建管理员
  await admin
    .post("/api/setup")
    .set("Origin", "http://127.0.0.1:4999")
    .send({
      token: "attachment-test-token",
      email: "attach@test.com",
      password: "attachment-pass-123",
    })
    .expect(201);

  await admin
    .post("/api/auth/sign-in/email")
    .set("Origin", "http://127.0.0.1:4999")
    .send({ email: "attach@test.com", password: "attachment-pass-123" })
    .expect(200);

  // 上传附件
  const uploaded = await admin
    .post("/api/media?kind=attachment")
    .attach("file", Buffer.from("hello attachment"), {
      filename: "说明文档.txt",
      contentType: "text/plain",
    })
    .expect(201);
  assert.equal(uploaded.body.kind, "attachment");
  assert.equal(uploaded.body.name, "说明文档.txt");
  assert.ok(uploaded.body.id);
  assert.equal(uploaded.body.size, Buffer.byteLength("hello attachment"));
  const id = uploaded.body.id as string;

  // 未保存为文章附件前，访客拿不到
  await guest.get(`/api/media/${id}`).expect(404);

  // 把附件挂到文章并保存
  const home = (await admin.get("/api/home").expect(200)).body;
  home.content.articles[0].attachments = [
    { id, name: "说明文档.txt", size: uploaded.body.size, mime: "text/plain" },
  ];
  await admin.put("/api/home").send(home).expect(200);

  // 访客可公开读取
  const pub = await guest.get(`/api/media/${id}`).expect(200);
  assert.equal(pub.text, "hello attachment");

  // 带 download=1 时返回下载头（原始文件名）
  const dl = await guest.get(`/api/media/${id}?download=1`).expect(200);
  const disposition = String(dl.headers["content-disposition"] || "");
  assert.match(disposition, /attachment/);
  assert.match(disposition, /filename\*=UTF-8''/);
  assert.ok(decodeURIComponent(disposition).includes("说明文档.txt"));

  db.close();
});
