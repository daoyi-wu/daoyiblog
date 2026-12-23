/**
 * 修复旧编辑器粘贴链接产生的坏格式：
 *   \[MagPie\]([http://usemagpie.ai)](http://usemagpie.ai) → [MagPie](http://usemagpie.ai)
 * 编辑页与阅读页共用，保证同一份 Markdown 两端语义一致；代码块内的行保持原样。
 */
const LEGACY_LINK_RE =
  /\\\[([^\]]+?)\\\]\(\[(https?:\/\/[^\s)\]]+)\)\]\((https?:\/\/[^\s)]+)\)/g;

export function fixLegacyLinks(markdown: string) {
  let inFence = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      return line.replace(
        LEGACY_LINK_RE,
        (_match, text: string, _inner: string, url: string) =>
          `[${text}](${url})`,
      );
    })
    .join("\n");
}
