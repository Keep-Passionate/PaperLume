# 文献迁移与导出

PaperLume 从用户选择的本地文件读取书目。转换器不访问 Zotero 数据库、原文目录或网络。它只返回书目字段和经过筛选的附件相对路径。桌面端在用户勾选导入 PDF 后，再按本次选择的导出目录检查并复制附件。导入不会修改 Zotero 中的原条目。

## 从 Zotero 迁移

1. 在 Zotero 中选择文献库或一个分类，使用导出功能并选择 Zotero RDF。需要附带笔记和 PDF 时，同时勾选导出笔记和导出文件。保留导出目录的结构，让 RDF 文件和附件文件夹留在一起。
2. 在 PaperLume 中选择导出的 RDF，先核对预览的文献数量和附件数量，再决定是否包含 PDF。从分类内导入时，会把文献加入当前分类，并保留书目中的原分类。仅转移书目时，也可以选择 CSL JSON、BibTeX 或 RIS。
3. 导入后，在文献库中抽查一篇含中文作者的论文、一篇多分类论文和一篇带附件的论文。确认题名、作者、PDF 和笔记后再扩大批次。保留原导出文件，以便日后核对其他字段。

| 文件 | 导入范围 | 注意事项 |
|---|---|---|
| Zotero RDF | 书目、作者、手工及自动标签、关联笔记、文献关系、分类和附件路径 | 嵌套分类保留为“上级 / 子级”名称。相关文献以标题记入笔记。每条挂接第一个符合条件的相对 PDF，其余相对 PDF 路径写入笔记。独立附件需要有可用的相对 PDF 路径。 |
| CSL JSON | 书目、作者、标签、日期和标识符 | 支持数组、单个对象及常见 Zotero 数据包装。作者以分号分隔保存。CSL 导出时保留完整显示名，不猜测姓名拆分。 |
| BibTeX | 书目、作者、宏、交叉引用、常用转义及相对附件 | 支持常见 BibTeX 与部分 BibLaTeX 字段。不会运行 TeX、展开用户编写的命令或载入外部文件。 |
| RIS | 书目、作者、关键词、备注及 L1 相对附件 | 支持常见重复字段、多行值和缺少末尾 ER 的记录。请使用 UTF-8 编码。 |

没有标题且缺少 DOI 和 arXiv 编号的记录会被跳过。只有标识符的记录先以标识符作为标题。用户可以稍后编辑题录。导入器只识别存储模型支持的字段，无法按原结构迁移卷期、页码、全部作者角色、独立笔记、PDF 批注坐标或文献之间的双向链接。富文本笔记会提取为纯文本。

## 选择导出格式

- BibTeX、RIS 和 CSL JSON 用于转移书目元数据。它们不会写入私人批注或本地附件路径。原文献类型没有独立存储，已有刊物或会议字段时采用通用期刊条目格式，其他记录使用一般条目格式。投稿前请核对原始出处的文献类型、卷期及页码。
- CSL JSON 还会在 categories 中写入分类，并在 custom.tags 中保存独立标签，方便包含逗号的标签按原值带回。
- Markdown 包含文献出处、DOI 和 arXiv 链接、分类、标签、摘要、摘录和批注。笔记按页码和创建时间排序。直接导出某篇论文时会包含这篇论文的全部笔记。
- 在“我的批注”中搜索后点击“导出笔记”，只导出匹配的笔记及对应题录。搜索也匹配论文标题，因此命中标题时会包含该论文的全部笔记。分享前请核对按钮上的匹配数量，并检查分类、标签与笔记中是否有不希望公开的内容。
- 需要保留 PDF、阅读进度或批注位置时，请使用文献库备份。

## 性能与安全

界面通过 web/src/exchange/client.ts 启动临时 Web Worker。解析和序列化在后台完成，转换结束即释放工作线程。同步函数 parseBibliography 和 exportBibliography 可以用于单元测试。桌面端限制书目文件大小为 64 MB，较大的文献库可以按分类导出。

RDF 使用 saxes 解析 XML，不接受 DTD 或实体声明。附件只接受经过检查的相对 PDF 路径，拒绝 URL、绝对路径、目录跳转、设备名和其他可疑文件名。桌面层会再次验证目录范围、文件扩展名和重解析点。导出时会转义 TeX 和 Markdown 中的特殊语法，并在 RIS 字段内合并换行，避免原始文本创建额外的字段或条目。

## 可复核的测试

安装 web 的依赖后，在项目根目录运行以下命令。测试使用合成样本，不依赖真实 Zotero 数据。浏览器脚本用全新无头 Edge 实例载入内存中的 Vite 构建结果，阻止访问外部站点。它同时检查 Worker 的成功、失败与 RDF 解析路径，并单独报告 500 条示例的转换耗时。耗时不包含实际文件复制、文献入库或索引构建。

```powershell
.\web\node_modules\.bin\vitest.cmd run tests/exchange.test.ts
node tests/exchange-worker.mjs
```

## 格式依据

Zotero 的[官方 RDF 导出器](https://github.com/zotero/translators/blob/master/Zotero%20RDF.js)说明了分类、附件、文献关系与笔记的关联方式。RIS 和 BibTeX 的字段映射参照 [Zotero RIS](https://github.com/zotero/translators/blob/master/RIS.js) 和 [Zotero BibTeX](https://github.com/zotero/translators/blob/master/BibTeX.js)。CSL JSON 的标准字段与自定义属性依据 [CSL 输入数据规范](https://github.com/citation-style-language/schema/blob/master/schemas/input/csl-data.json)。
