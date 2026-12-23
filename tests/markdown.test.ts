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

test("表格列宽按最小列宽兜底后等比换算，单元格实体不双重转义", () => {
  const { html } = parseMarkdown(
    '| <div style="width:55px">A &amp; B</div> | <div style="width:170px">C</div> |\n| --- | --- |\n| **甲** | 乙 |\n',
  );
  // 55px 低于最小列宽 80px，被抬到 80；170 保持 → 80:170
  assert.match(html, /min-width:250px/);
  assert.match(html, /<col style="width:32\.00%" \/>/);
  assert.match(html, /<col style="width:68\.00%" \/>/);
  assert.match(html, /<th>A &amp; B<\/th>/);
  assert.match(html, /<td><strong>甲<\/strong><\/td>/);
  assert.doesNotMatch(html, /&lt;div/);
});

test("无列宽表格按列数 × 最小列宽兜底横向滚动", () => {
  const { html } = parseMarkdown("| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n");
  assert.match(html, /min-width:240px/);
  assert.doesNotMatch(html, /<colgroup>/);
});

test("表格单元格列宽与居中可共存", () => {
  const { html } = parseMarkdown(
    '| <div style="width:120px; text-align:center">表头</div> | 普通 |\n| --- | --- |\n| 内容 | 普通 |\n',
  );
  assert.match(html, /min-width:240px/);
  assert.match(html, /<col style="width:50\.00%" \/>/);
  assert.match(html, /<th style="text-align:center">表头<\/th>/);
});

test("高亮 ==文字== 在阅读页渲染为 mark，行内代码里的 == 不受影响", () => {
  const { html } = parseMarkdown("==重点内容== 与 `a == b` 还有 x === y");
  assert.match(html, /<mark>重点内容<\/mark>/);
  assert.match(html, /<code>a == b<\/code>/);
  assert.doesNotMatch(html, /<mark>[^<]*a == b/);
  assert.match(html, /x === y/);
});

test("高亮与加粗可双向叠加", () => {
  const { html } = parseMarkdown("==**重点**== 和 **==加粗高亮==**");
  assert.match(html, /<mark><strong>重点<\/strong><\/mark>/);
  assert.match(html, /<strong><mark>加粗高亮<\/mark><\/strong>/);
});

test("阅读页解析白名单内的文字颜色 span，非标准色不生效", () => {
  const { html } = parseMarkdown(
    '正常 <span style="color:#4a6b12">深绿文字</span> 与 <span style="color:#ff00ff">非标准色</span> 与 <span style="color:#4a6b12">==**叠加**==</span>',
  );
  assert.match(html, /<span style="color:#4a6b12">深绿文字<\/span>/);
  assert.doesNotMatch(html, /<span style="color:#ff00ff">/);
  assert.match(html, /<span style="color:#4a6b12"><mark><strong>叠加<\/strong><\/mark><\/span>/);
});

test("行内与独立行公式渲染成 KaTeX，代码块内的 $ 不受影响", () => {
  const { html } = parseMarkdown(
    "行内 $a+b=c$ 与 `x = $1$`\n\n$$ a+b=c $$\n\n$$\n\\frac{1}{2}\n$$",
  );
  assert.match(html, /<span class="math-inline">[\s\S]*?katex[\s\S]*?<\/span>/);
  assert.match(html, /<div class="math-block">[\s\S]*?katex-display[\s\S]*?<\/div>/);
  assert.match(html, /<code>x = \$1\$<\/code>/);
  assert.equal((html.match(/class="math-block"/g) || []).length, 2);
});

test("旧坏格式链接在阅读页统一修复为标准超链接", () => {
  const { html } = parseMarkdown(
    "\\[MagPie\\]([http://usemagpie.ai)](http://usemagpie.ai)就是负责",
  );
  assert.match(
    html,
    /<a href="http:\/\/usemagpie\.ai" target="_blank" rel="noreferrer">MagPie<\/a>/,
  );
});

test("标题 1-6 级都能解析并进入目录", () => {
  const { html, headings } = parseMarkdown(
    "# 一\n\n## 二\n\n### 三\n\n#### 四\n\n##### 五\n\n###### 六",
  );
  assert.deepEqual(headings.map((h) => h.level), [1, 2, 3, 4, 5, 6]);
  assert.match(html, /<h4 id="四">四<\/h4>/);
  assert.match(html, /<h5 id="五">五<\/h5>/);
  assert.match(html, /<h6 id="六">六<\/h6>/);
});

test("标题仍会生成可用于目录的 id", () => {
  const { html, headings } = parseMarkdown("## 一、适用说明\n\n### 治理级\n\n### 治理级");
  assert.equal(headings.length, 3);
  assert.equal(headings[2].id, headings[1].id + "-2");
  assert.match(html, /<h3 id="治理级-2">治理级<\/h3>/);
});

test("目录标题去掉行内 Markdown 标记，正文标题保留加粗", () => {
  const { html, headings } = parseMarkdown("## **（一）基本的前置概念**\n\n### 带 `行内代码` 的标题");
  assert.equal(headings[0].text, "（一）基本的前置概念");
  assert.equal(headings[1].text, "带 行内代码 的标题");
  assert.match(html, /<h2[^>]*><strong>（一）基本的前置概念<\/strong><\/h2>/);
});

test("连续图片行按实际张数分栏（2–4 栏），单张图片仍走普通段落", () => {
  const { html } = parseMarkdown(
    "![一](/api/media/a)\n![二](/api/media/b)\n![三](/api/media/c)\n![四](/api/media/d)\n![五](/api/media/e)\n",
  );
  // 5 张 → 一行 4 栏 + 折行后的 1 张单图
  assert.equal((html.match(/<div class="img-grid"/g) || []).length, 1);
  assert.match(html, /<div class="img-grid" style="--cols:4">/);
  assert.equal((html.match(/<img /g) || []).length, 5);
  assert.match(html, /<div class="img-grid" style="--cols:4"><img src="\/api\/media\/a" alt="一" loading="lazy" \/>/);
  assert.equal(parseMarkdown("![一](/api/media/a)\n![二](/api/media/b)").html.match(/--cols:2/)?.[0], "--cols:2");
  assert.equal(parseMarkdown("![一](/api/media/a)\n![二](/api/media/b)\n![三](/api/media/c)").html.match(/--cols:3/)?.[0], "--cols:3");
  // 编辑器保存时图片之间夹多个空行，仍视为同一网格
  const spaced = parseMarkdown("![一](/api/media/a)\n\n\n\n![二](/api/media/b)").html;
  assert.equal((spaced.match(/<div class="img-grid"/g) || []).length, 1);
  assert.match(spaced, /--cols:2/);
  assert.equal((spaced.match(/<img /g) || []).length, 2);
  // 图片之间隔了正文则不合并
  const split = parseMarkdown("![一](/api/media/a)\n\n一段正文\n\n![二](/api/media/b)").html;
  assert.equal((split.match(/<div class="img-grid">/g) || []).length, 0);
  const single = parseMarkdown("![单张](/api/media/x)").html;
  assert.doesNotMatch(single, /img-grid/);
  assert.match(single, /<img src="\/api\/media\/x" alt="单张" \/>/);
});

test("代码块渲染成带语言标签/复制/行号的卡片，且顶部无空行", () => {
  const { html } = parseMarkdown("```python\n3<5 and 5>3  # 注释\n```");
  assert.match(html, /<div class="code-block">/);
  assert.match(html, /<span class="code-lang">python<\/span>/);
  assert.match(html, /<button type="button" class="code-copy" title="复制代码">复制<\/button>/);
  assert.match(html, /<span class="code-line">/);
  assert.match(html, /<code><span class="code-line">/); // 开头紧跟代码行，无前导换行
  assert.match(html, /class="hljs-comment"/);
  assert.match(html, /class="hljs-keyword"/);
  assert.doesNotMatch(html, /&lt;pre&gt;/);
});

test("表格单元格可独立居中，不影响同一行其它单元格", () => {
  const { html } = parseMarkdown(
    '| <div style="text-align:center">表头</div> | 普通 |\n| --- | --- |\n| <div style="text-align:center">内容</div> | 普通 |',
  );
  assert.match(html, /<th style="text-align:center">表头<\/th>/);
  assert.match(html, /<th>普通<\/th>/);
  assert.match(html, /<td style="text-align:center">内容<\/td>/);
  assert.match(html, /<td>普通<\/td>/);
});
