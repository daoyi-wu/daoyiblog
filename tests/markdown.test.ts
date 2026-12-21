import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "../client/src/components/Markdown";

test("有序列表与无序列表使用各自的标签", () => {
  const { html } = parseMarkdown("1. 甲\n2. 乙\n\n- 丙\n- 丁");
  assert.match(html, /<ol>\s*<li>甲<\/li>\s*<li>乙<\/li>\s*<\/ol>/);
  assert.match(html, /<ul>\s*<li>丙<\/li>\s*<li>丁<\/li>\s*<\/ul>/);
});

test("列表项之间夹空行仍属于同一个列表", () => {
  const { html } = parseMarkdown("- 甲\n\n- 乙\n- 丙\n\n尾段");
  assert.equal((html.match(/<ul>/g) || []).length, 1);
  assert.match(html, /<ul>\s*<li>甲<\/li>\s*<li>乙<\/li>\s*<li>丙<\/li>\s*<\/ul>/);
  assert.match(html, /<\/ul>\s*<p>尾段<\/p>/);
});

test("切换列表类型时正确闭合旧列表", () => {
  const { html } = parseMarkdown("- 甲\n1. 乙");
  assert.match(html, /<ul>\s*<li>甲<\/li>\s*<\/ul>\s*<ol>\s*<li>乙<\/li>\s*<\/ol>/);
});

test("表格列宽按比例换算且单元格实体不双重转义", () => {
  const { html } = parseMarkdown(
    '| <div style="width:55px">A &amp; B</div> | <div style="width:110px">C</div> |\n| --- | --- |\n| **甲** | 乙 |\n',
  );
  assert.match(html, /<col style="width:33\.33%" \/>/);
  assert.match(html, /<col style="width:66\.67%" \/>/);
  assert.match(html, /<th>A &amp; B<\/th>/);
  assert.match(html, /<td><strong>甲<\/strong><\/td>/);
  assert.doesNotMatch(html, /&lt;div/);
});

test("标题仍会生成可用于目录的 id", () => {
  const { html, headings } = parseMarkdown("## 一、适用说明\n\n### 治理级\n\n### 治理级");
  assert.equal(headings.length, 3);
  assert.equal(headings[2].id, headings[1].id + "-2");
  assert.match(html, /<h3 id="治理级-2">治理级<\/h3>/);
});
