# PaperLume

在本机收藏论文、对照译文，并从一段批注追溯到一组相关研究。

PaperLume is a local-first Windows desktop reader for PDF annotation, streaming translation, editable mind maps and citation trails. The interface is in Simplified Chinese.

![湖光书库](docs/screens/light.png)

## 从阅读到整理

- **收集**　拖入 PDF、选择文件夹，或从 Zotero RDF、BibTeX、RIS 和 CSL JSON 导入书目。程序在本机查重，复制附件并在后台建立全文索引。
- **精读**　双击段落或框选文字，选择高亮、笔记或翻译。侧栏可切换译文、批注和目录。按 F11 进入专注模式。
- **翻译**　支持选文、单页、指定页段、手动输入和术语表。结果逐步显示，已完成的译文保存在本机。可以中途停止。
- **梳理**　从目录与笔记建立单篇思维导图，编辑节点后跳回原页。在文献关系中追踪引用、查看全库图谱，或将至多四篇文章并排比较。
- **迁出**　支持 BibTeX、RIS、CSL JSON 和 Markdown 笔记。可把数据库快照与附件一起备份到 ZIP。

## 选择阅读空间

在书库首页可以手动切换近期阅读和推荐的文章。彩色小书封由会议信息和年份排版生成，仅用于快速识别文献。右上角的调色板可以直接切换外观。程序分别记住三种外观的列表或卡片选择。系统开启减少动态效果时，界面也会简化动效。

| 秋刊 · 编号目录 | 星轨 · 卡片浏览 |
| --- | --- |
| ![秋刊](docs/screens/paper.png) | ![星轨](docs/screens/dark.png) |
| **精读与高亮** | **单篇思维导图** |
| ![精读](docs/screens/read.png) | ![思维导图](docs/screens/tree.png) |

以上为桌面应用截图，书目为演示数据。[内置练习 PDF](web/public/sample.pdf) 由本项目编写。[湖面插画与提示词](docs/art.md) 记录了首页素材的来源。

## 在 Windows 上构建

使用 Windows x64、Microsoft Edge WebView2 Runtime、.NET 10 SDK、Node.js 24 和 PowerShell 7。在仓库根目录运行下列命令。首次构建需要访问 npm 与 NuGet。

```powershell
.\tools\build.ps1 -Mode Release -Restore
.\app\PaperLume.exe
```

发布目录包含 .NET 运行时。保留整个 app 文件夹。请将它放在可写目录下，默认书库位于 app 同级的 data 目录。更新时先关闭程序并备份数据，再替换程序文件。若在首次启动前于 app 内放置 portable.flag，将使用 app/data，这种情况下需另外保留该目录。

## 本地数据与翻译

文献库、文件副本、阅读进度、索引、批注、关系和完成的译文存放在本机。书库和备份 ZIP 未加密，包含回收站中文献和本地译文，请保管好它们。恢复时先退出程序，将备份解压到新的空数据目录，保留原目录，核对文件后再切换。

翻译可选。此版本默认使用 [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra)，推理强度为 low。偏好设置中可切换模型。应用优先读取 Windows 环境变量 `OPENAI_API_KEY`，也能通过偏好设置在本机临时输入、用 Windows DPAPI 保存密钥，或关联仅含密钥的 TXT 文件。关联方式只加密保存文件路径，原 TXT 仍需自行保护。密钥和路径配置不进入备份。请勿在仓库、截图、书目和问题报告中放置密钥。

用户发起翻译时，桌面进程将指定的文本、术语表及翻译参数发到 OpenAI Responses API，设置 `store: false`。测试按钮使用内置短句。网络延迟与费用取决于服务和调用量。离线时可阅读、整理和查看已保存的译文。翻译能力使用 [OpenAI 流式响应](https://developers.openai.com/api/docs/guides/streaming-responses)。

## 限制

- 扫描版 PDF 缺少文字层时需要先做 OCR。多栏版式、公式和表格的提取顺序可能需要人工核对。
- 引用发现仅在本地库中匹配候选文献，须经人工确认。横向对照关系单独标注。没有引用记录不代表论文从未被引用。
- Zotero 迁移采用导出文件。每条记录可关联一份 PDF。完整格式与字段范围见[导入导出说明](docs/exchange.md)。

## 运行测试

下面的检查使用隔离的合成样本。浏览器测试需要本机安装 Edge，PDF 测试还需要 Python、ReportLab 和 Pillow。调试版使用独立的测试书库。仅在测试脚本启动调试版时按需启用回环调试端口。

```powershell
.\tools\build.ps1 -Mode Debug -Restore
dotnet run --project tests/StorageTests -c Release
dotnet run --project tests/TranslationTests -c Release
.\web\node_modules\.bin\vitest.cmd run tests/exchange.test.ts tests/lookup.test.ts --exclude "work/**"
node tests/exchange-worker.mjs
node tests/pdf/smoke.mjs
node tests/mind/smoke.mjs
node tests/notes/smoke.mjs
node tests/network.mjs
Push-Location web
node desktop-test.mjs
node restart-test.mjs
node showcase.mjs
Pop-Location
```

查看[本地存储](docs/storage.md)、[阅读器](docs/pdf.md)、[思维导图](docs/mind.md)和[全库图谱](docs/network.md)的设计与测试边界。
