/**
 * 正文文字颜色标准色板（全部取自阅读界面非代码块元素的现有颜色；代码块 One Dark 配色不参与）。
 * value 为 null 表示「默认 / 清除颜色」，渲染回正文色 var(--ink)。
 */
export const TEXT_COLORS: { name: string; value: string | null }[] = [
  { name: "默认", value: null },
  { name: "灰", value: "#7b7d75" },
  { name: "深绿", value: "#4a6b12" },
  { name: "主题绿", value: "#779b1c" },
  { name: "橙棕", value: "#7a4a1e" },
  { name: "红", value: "#b23a2f" },
  { name: "紫", value: "#4a3a6e" },
  { name: "蓝", value: "#2c4a6e" },
  { name: "青", value: "#1f5a5e" },
  { name: "橄榄黄", value: "#6b5a1f" },
  { name: "酒红", value: "#6e3a4a" },
  { name: "墨绿", value: "#4b5a1e" },
];

export const TEXT_COLOR_WHITELIST = new Set(
  TEXT_COLORS.map((item) => item.value?.toLowerCase()).filter(
    (value): value is string => Boolean(value),
  ),
);

export function isAllowedTextColor(value: string | null | undefined) {
  return Boolean(value && TEXT_COLOR_WHITELIST.has(value.toLowerCase()));
}

/** 把浏览器规范化后的 rgb(...) 或 #hex 映射回标准色板 hex；不在白名单返回 null */
const RGB_RE = /^rgb\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)$/i;
export function normalizeTextColor(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const raw = value.trim().toLowerCase();
  const rgb = RGB_RE.exec(raw);
  let hex = raw;
  if (rgb) {
    const channels = rgb.slice(1, 4).map(Number);
    if (channels.some((n) => n < 0 || n > 255)) return null;
    hex = `#${channels.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  }
  return isAllowedTextColor(hex) ? hex : null;
}
