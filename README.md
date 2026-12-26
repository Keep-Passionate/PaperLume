# 研光 PaperLume

在同一个 Windows 桌面窗口里，读懂一段原文，把证据放回上下文，再写成自己的论文。

PaperLume is a local-first PDF library and writing desk for Windows. It connects annotated passages, citation trails, bilingual writing suggestions and Git snapshots. The UI is in Simplified Chinese.

![研光书库与阅读入口](docs/screens/library.png)

右上角的太阳和月亮可以切换 **素白** 与 **曜黑**。在山水或银色光带上左右拖动，浏览接下来想读的论文。按空格展开[论文速览](docs/screens/peek.png)，用左右键切换，原来的阅读进度会保留。把论文拖到左边的分类就能归档，已有分类也会保留。

![素白书库](docs/screens/paper.png)

## 从一篇论文开始

1. 导入 PDF，或从 BibTeX、RIS、CSL JSON、Zotero RDF 和 Zotero 10 本机库选择书目。文件复制到本地，后台逐页建立全文索引。
2. 拖选文字或双击段落，翻译、高亮或添加批注。也可翻译单页和指定页段，维护术语表并查阅本机译文。
3. 用思维导图把问题、方法、结果和局限连到原页。沿纵向引用查看前序与后续工作，横向并排比较两至四篇论文。
4. 在原文选区点击 **摘录到写作台**。摘录带有文献和页码，可以随时跳回阅读器。
5. 在研究简报里写下问题和已有证据。助手可以建议大纲和开头，也可以按当前句段给出三种英文写法，逐条附上中文、适用场景和取舍。采纳前的稿件可从历史版本恢复。

![写作台与顶会原句](docs/screens/writing.png)

| 精读与批注 | 单篇思维导图 |
| --- | --- |
| ![精读](docs/screens/read.png) | ![思维导图](docs/screens/tree.png) |

截图中的个人书目和稿件为演示数据。顶会例句来自有原文链接的公开论文。[示例 PDF](web/public/sample.pdf) 由本项目编写。书库支持列表和[卡片视图](docs/screens/cards.png)。可在偏好设置中减少动效。[界面设计和动效](docs/art.md)

## 在 Windows 上构建

准备 Windows x64、Microsoft Edge WebView2 Runtime、.NET 10 SDK、Node.js 24 和 PowerShell 7。在仓库根目录执行下列命令。首次构建需要访问 npm 和 NuGet。

```powershell
.\tools\build.ps1 -Mode Release -Restore
.\tools\connect-windows.ps1
.\app\PaperLume.exe
```

第二条命令可选。它只对当前 Windows 用户创建桌面快捷方式、资源管理器右键菜单、“打开方式”和应用链接，保留原来的 PDF 默认程序。执行 `.\tools\connect-windows.ps1 -Remove` 可以移除这些入口，保留文献与稿件。

发布目录包含 .NET 运行时。请把整个 app 文件夹放到可写目录。默认书库位于 app 同级的 data 目录。先备份数据并退出程序，再更新 app。若使用 app/portable.flag，书库位于 app/data，升级前需单独保留。

## 阅读与写作快捷键

| 位置 | 操作 |
| --- | --- |
| 书库 | Ctrl + O 导入，Ctrl + K 搜索，Ctrl + J 进入写作台 |
| 阅读器 | Ctrl + F 搜索，Alt + T 翻译，Alt + H 高亮，F11 专注，方向键翻页。悬停页码条查看原页，松开鼠标跳页 |
| 写作台 | Ctrl + Enter 预览建议请求，Ctrl + S 保存，Ctrl + Shift + F 专注，双击章节标题可改名 |
| 联动 | 从文献菜单复制研光链接，或从桌面打开 `paperlume://library`、`paperlume://writing`、`paperlume://graph`、`paperlume://zotero` |

## 隐私与网络

- **本地数据**　文献、译文、草稿、摘录、写作历史、关系及索引保存在本机。数据库和备份 ZIP 未加密，可能包含私库摘录和回收站内容。请保存在可信的本地目录。
- **凭据**　按需读取 `OPENAI_API_KEY`。也可在设置中临时输入，使用 Windows DPAPI 保护密钥，或关联只含密钥的 TXT。关联方式只保护路径，原文件需自行妥善保管。密钥和认证缓存不进入书库备份。
- **OpenAI**　翻译默认使用 [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) 中等思考。写作默认 Max，可改为低、中、高或极高。应用通过 [Responses API](https://developers.openai.com/api/docs/guides/streaming-responses) 发起请求，设置 `store: false`。翻译发送选定文字和术语。写作发送预览中的简报、选段和当次确认的材料。网络调用会产生延迟，也可能计费。
- **私有仓库**　可通过 Git for Windows 的已登录账户只读查看 GitHub 提交，或选择本地 Git 仓库的 HEAD。按行摘录，不执行仓库脚本。勾选摘录后，所选文字才会出现在发送预览里。[写作与证据说明](docs/writing.md)
- **论文检索**　书库和精选例句可以离线使用。主会检索按用户选择读取 ACL Anthology、PMLR 与 NeurIPS 公开论文集，关键词在本地匹配。外部原文链接使用系统浏览器打开。
- **Zotero**　仅访问本机回环地址。启用本机接口后，本机其他程序也能读取 Zotero。只读核对不申请写入权限。实际写入需要预览、确认和 Zotero 自身的授权，后续同步遵从 Zotero 设置。[交换格式与授权说明](docs/exchange.md)

## 使用范围

扫描件缺少文字层时须先做 OCR。复杂公式和多栏排版要核对原页。引用发现只生成候选关系，横向比较单独标注。写作建议需要作者核查数据、引用和会议规范。每条研光书目管理一份 PDF，冲突或多份附件需人工选择。

## 运行测试

下面的检查使用隔离的合成样本。浏览器测试需要本机安装 Edge，PDF 测试还需要 Python、ReportLab 和 Pillow。调试版使用独立的测试书库。仅在测试脚本启动调试版时按需启用回环调试端口。

```powershell
.\tools\build.ps1 -Mode Debug -Restore
dotnet run --project tests/StorageTests -c Release
dotnet run --project tests/TranslationTests -c Release
.\web\node_modules\.bin\vitest.cmd run tests/exchange.test.ts tests/lookup.test.ts tests/writing.test.ts --exclude "work/**"
node tests/exchange-worker.mjs
node tests/pdf/smoke.mjs
node tests/mind/smoke.mjs
node tests/notes/smoke.mjs
node tests/network.mjs
Push-Location web
node desktop-test.mjs
node interaction-test.mjs
node restart-test.mjs
node workflow-test.mjs
node showcase.mjs
Pop-Location
```

查看[本地存储](docs/storage.md)、[阅读器](docs/pdf.md)、[思维导图](docs/mind.md)和[全库图谱](docs/network.md)的设计与测试边界。
