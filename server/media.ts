import { randomUUID } from "node:crypto";
import { mkdir, unlink, copyFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

// Windows 下 libvips 文件句柄缓存会让临时文件/清理删除报 EBUSY，这里关闭操作缓存
sharp.cache(false);
import { fileTypeFromFile } from "file-type";
import { parseFile } from "music-metadata";
import type { DatabaseSync } from "node:sqlite";
type Pictures = Awaited<ReturnType<typeof parseFile>>["common"]["picture"];

async function writeAudioCover(
  uploads: string,
  id: string,
  pictures: Pictures,
) {
  const filename = `${id}-cover.webp`;
  const target = join(uploads, filename);
  // Prefer the front cover, but try another embedded picture if it is invalid.
  const ordered = [...(pictures || [])].sort(
    (a, b) =>
      Number(b.type === "Cover (front)") - Number(a.type === "Cover (front)"),
  );
  for (const picture of ordered) {
    if (!picture.data.length || picture.data.length > 10 * 1024 * 1024)
      continue;
    try {
      const image = sharp(Buffer.from(picture.data), {
        limitInputPixels: 40_000_000,
        failOn: "error",
      });
      const meta = await image.metadata();
      if (
        !meta.format ||
        !["jpeg", "png", "webp"].includes(meta.format) ||
        (meta.pages || 1) > 1
      )
        continue;
      await image
        .rotate()
        .resize({
          width: 800,
          height: 800,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 88 })
        .toFile(target);
      return filename;
    } catch {
      await removeFiles([target]);
    }
  }
  return "";
}

export function createAudioCoverReader(db: DatabaseSync, uploads: string) {
  const pending = new Map<string, Promise<string>>();
  return (id: string): Promise<string> => {
    const row = db
      .prepare("SELECT kind,filename,thumb FROM media WHERE id=?")
      .get(id);
    if (!row || row.kind !== "audio") return Promise.resolve("");
    // NULL means an older upload has not been checked; empty means no usable cover.
    if (row.thumb !== null) return Promise.resolve(String(row.thumb));
    const existing = pending.get(id);
    if (existing) return existing;
    const job = (async () => {
      let pictures: Pictures;
      try {
        pictures = (await parseFile(join(uploads, String(row.filename)))).common
          .picture;
      } catch {
        return "";
      }
      const cover = await writeAudioCover(uploads, id, pictures);
      db.prepare("UPDATE media SET thumb=? WHERE id=?").run(cover, id);
      return cover;
    })().finally(() => pending.delete(id));
    pending.set(id, job);
    return job;
  };
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function removeFiles(paths: string[]) {
  await Promise.all(paths.map((p) => unlink(p).catch(() => {})));
}
export async function importImage(
  db: DatabaseSync,
  uploads: string,
  path: string,
) {
  const format = await fileTypeFromFile(path);
  if (
    !format ||
    !["image/jpeg", "image/png", "image/webp"].includes(format.mime)
  )
    throw new HttpError(400, "照片仅支持 JPEG、PNG 或 WebP，请选择有效图片。");
  const id = randomUUID();
  const filename = `${id}.webp`,
    thumb = `${id}-thumb.webp`,
    card = `${id}-card.webp`;
  await mkdir(uploads, { recursive: true });
  try {
    const pipeline = sharp(path, {
      limitInputPixels: 40_000_000,
      failOn: "error",
    });
    const meta = await pipeline.metadata();
    if ((meta.pages || 1) > 1)
      throw new HttpError(400, "暂不支持动画图片，请上传静态照片。");
    // 全图：最长边 2400px，详情页封面与正文图用；质量提高到 q90
    const result = await pipeline
      .rotate()
      .resize({
        width: 2400,
        height: 2400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90 })
      .toFile(join(uploads, filename));
    // 缩略图：800px，列表页与卡片用
    await sharp(join(uploads, filename))
      .resize({
        width: 800,
        height: 800,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toFile(join(uploads, thumb));
    // 卡片封面：800px 宽，按卡片比例居中裁切（比例与卡片现状一致）
    await sharp(join(uploads, filename))
      .resize({
        width: 800,
        height: Math.round(800 / (190 / 124)),
        fit: "cover",
        position: "centre",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toFile(join(uploads, card));
    db.prepare(
      "INSERT INTO media(id,kind,filename,thumb,card,mime,width,height) VALUES(?,?,?,?,?,?,?,?)",
    ).run(
      id,
      "image",
      filename,
      thumb,
      card,
      "image/webp",
      result.width,
      result.height,
    );
    return id;
  } catch (error) {
    await removeFiles([
      join(uploads, filename),
      join(uploads, thumb),
      join(uploads, card),
    ]);
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "图片无法解码或尺寸过大，请更换文件。");
  }
}
export async function importAttachment(
  db: DatabaseSync,
  uploads: string,
  path: string,
  originalName: string,
  mime: string,
) {
  const id = randomUUID();
  const filename = `${id}.bin`;
  await mkdir(uploads, { recursive: true });
  await copyFile(path, join(uploads, filename));
  db.prepare(
    "INSERT INTO media(id,kind,filename,mime,width,height) VALUES(?,?,?,?,?,?)",
  ).run(id, "attachment", filename, mime || "application/octet-stream", null, null);
  return { id, name: originalName };
}

export async function importAudio(
  db: DatabaseSync,
  uploads: string,
  path: string,
) {
  const type = await fileTypeFromFile(path);
  if (
    !type ||
    ![
      "audio/mpeg",
      "audio/wav",
      "audio/x-wav",
      "audio/mp4",
      "audio/x-m4a",
      "video/mp4",
    ].includes(type.mime)
  )
    throw new HttpError(400, "音乐仅支持有效的 MP3、M4A 或 WAV 文件。");
  let duration: number;
  let pictures: Pictures;
  let metadata;
  try {
    metadata = await parseFile(path);
  } catch {
    throw new HttpError(400, "无法读取音频信息，请确认文件完整。");
  }
  pictures = metadata.common.picture;
  duration = metadata.format.duration || 0;
  if (!Number.isFinite(duration) || duration <= 0)
    throw new HttpError(400, "无法读取音频时长，请更换文件。");
  if (duration > 21_600)
    throw new HttpError(400, "音频超过 6 小时，请更换文件。");
  if (!metadata.format.numberOfChannels)
    throw new HttpError(400, "音频没有有效声道，请更换文件。");
  if (metadata.format.hasVideo)
    throw new HttpError(400, "这是带画面的视频文件，请只上传纯音频。");
  // 不再用 ffmpeg 全量/抽样解码校验：大文件极慢且容易误判。
  // 上面的元数据解析已确认格式、时长、声道，足以判定文件有效；
  // 能否正常播放交给浏览器的音频解码器处理。
  const id = randomUUID();
  const ext =
    type.mime.includes("mp4") || type.mime.includes("m4a")
      ? "m4a"
      : type.mime.includes("wav")
        ? "wav"
        : "mp3";
  const filename = `${id}.${ext}`;
  await mkdir(uploads, { recursive: true });
  try {
    await copyFile(path, join(uploads, filename));
    const cover = await writeAudioCover(uploads, id, pictures);
    db.prepare(
      "INSERT INTO media(id,kind,filename,mime,duration,thumb) VALUES(?,?,?,?,?,?)",
    ).run(
      id,
      "audio",
      filename,
      ext === "m4a" ? "audio/mp4" : ext === "wav" ? "audio/wav" : "audio/mpeg",
      duration,
      cover,
    );
    return id;
  } catch (error) {
    await removeFiles([
      join(uploads, filename),
      join(uploads, `${id}-cover.webp`),
    ]);
    throw error;
  }
}
