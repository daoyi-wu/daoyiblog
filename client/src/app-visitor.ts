// App 内的「固定访客」资料：无需注册，只存在这台手机的 localStorage 里，不上传。
export type VisitorProfile = {
  /** 4 位访客编码，显示为「访客 No.2047」 */
  no: string;
  /** 相册选的自定义头像（压缩后的 dataURL） */
  photo: string | null;
  /** 「随机换一个」选中的牛头底色；null 表示默认 */
  tint: string | null;
  /** 我的页上的那句名言 */
  motto: string;
  /** 首次打开 App 的日期 YYYY-MM-DD，用来算「已共同度过 N 天」 */
  joinedAt: string;
};

export type VisitorMessage = {
  id: string;
  body: string;
  name: string;
  no: string;
  createdAt: string;
};

const STORAGE_KEY = "daoyiblog:visitor:v1";
const SENT_KEY = "daoyiblog:visitor:messages:v1";

export const AVATAR_TINTS = [
  "#f3f4e8",
  "#fde7cf",
  "#dceff0",
  "#dfe7f1",
  "#ebe2f4",
  "#f8dbe8",
  "#e7f0c9",
];

const MOTTOS = [
  "慢慢来，比较快。",
  "把经验，沉淀为产品。",
  "保持好奇，答案会自己找上门。",
  "今天比昨天多懂一点点。",
  "先完成，再完美。",
  "把复杂的事，说简单。",
  "认真生活，顺手记录。",
];

const pad = (n: number) => String(n).padStart(2, "0");

export function localDay(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function makeProfile(): VisitorProfile {
  return {
    no: String(Math.floor(1000 + Math.random() * 9000)),
    photo: null,
    tint: null,
    motto: MOTTOS[Math.floor(Math.random() * MOTTOS.length)],
    joinedAt: localDay(),
  };
}

function normalize(raw: unknown): VisitorProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.no !== "string" || !/^\d{4}$/.test(value.no)) return null;
  return {
    no: value.no,
    photo: typeof value.photo === "string" && value.photo ? value.photo : null,
    tint: typeof value.tint === "string" && value.tint ? value.tint : null,
    motto:
      typeof value.motto === "string" && value.motto
        ? value.motto
        : MOTTOS[0],
    joinedAt:
      typeof value.joinedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.joinedAt)
        ? value.joinedAt
        : localDay(),
  };
}

export function readVisitor(): VisitorProfile {
  try {
    const saved = normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
    if (saved) return saved;
  } catch {
    // 存储不可用或内容损坏时，退回一份新的访客资料
  }
  const fresh = makeProfile();
  saveVisitor(fresh);
  return fresh;
}

export function saveVisitor(profile: VisitorProfile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // 无痕模式等场景下存不进去也不影响本次使用
  }
}

export function pickTint(avoid: string | null) {
  const pool = AVATAR_TINTS.filter((tint) => tint !== avoid);
  return pool[Math.floor(Math.random() * pool.length)];
}

/** 首次打开到今天是第几天（当天算第 1 天） */
export function daysTogether(joinedAt: string) {
  const start = new Date(`${joinedAt}T00:00:00`);
  if (Number.isNaN(start.getTime())) return 1;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.max(1, Math.floor((today.getTime() - start.getTime()) / 86400000) + 1);
}

export function readSentMessages(): VisitorMessage[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SENT_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is VisitorMessage =>
        !!item &&
        typeof item.id === "string" &&
        typeof item.body === "string" &&
        typeof item.createdAt === "string",
    );
  } catch {
    return [];
  }
}

export function appendSentMessage(message: VisitorMessage) {
  const list = [message, ...readSentMessages().filter((item) => item.id !== message.id)];
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // 存不下就只在本次会话里展示
  }
}

/** 把相册选的图片裁成正方形、缩到 256px 的 JPEG dataURL，方便存进 localStorage */
export async function fileToAvatar(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("请选择一张图片");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取图片失败，换一张试试"));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("这张图片打不开，换一张试试"));
    element.src = dataUrl;
  });
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (!side) throw new Error("这张图片打不开，换一张试试");
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法处理这张图片");
  context.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  return canvas.toDataURL("image/jpeg", 0.82);
}
