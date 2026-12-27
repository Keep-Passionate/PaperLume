# 研光 PaperLume

一张工作台对应一个研究方向。打开它就能接着读上次的 PDF、查阅证据、处理 Codex 答复，或继续写一节论文。

PaperLume is a local-first research workspace for Windows. Read papers, track evidence and draft a manuscript with live math, local PDF typesetting and an optional Codex integration. The interface is in Simplified Chinese.

![黑色工作台，论文和协作稿](docs/screens/atlas-home.png)

从书库进入 **科研工作台**，新建研究项目，添加要精读的论文。把鼠标移到一篇论文上，图中会标出它的引用和对照关系。按 **浏览路线** 可依次查看每站的核对问题。用 **GitHub** 连接只读的仓库快照，可并排核对两个分支或比较上次同步前后的改动。点击太阳或月亮切换 **曜黑** 与 **素白**。切出窗口或停止操作 30 秒后，工作台、书库和研究脉络中的装饰动画会暂停。再次操作即可继续播放，任务进度照常显示。也可在偏好设置中减少动效。

![素白工作台](docs/screens/atlas-light.png)

启动页出现后可以直接选阅读、写作或书库，也可以按数字键 1、2、3。研光在准备界面期间读取工作台，打开后进入你选好的位置。

### 从一条问题追到两篇原文

阅读项目论文时点 **思维导图**。有导读的论文默认显示 **研究脉络**。左侧按精读顺序列出页码，中间的问题跟随当前项目，右侧可切换本篇引用、引用本篇和横向对照。点一条关系，先看它的来源与理由，再选 **核对引用页** 或 **并排对读**。引用页属于引用方，横向对照只说明两篇工作有值得比较的地方。

把相关论文 **设为中心**，可以继续沿着关系探索。顶部的路径可以退回任意显示的节点。点 **规划路线** 会把经过的原文和页码放进可编辑草案，跳过缺少本地 PDF 的位置，最多保留 30 站。保存才会新增路线。**复制提纲** 可取得 Markdown 格式的问题、精读提示和关系。**请 Codex 核查** 先打开可编辑的提问，用户自行决定是否分享。

切到 **原文结构** 查看目录、批注与手写节点。没有目录时可按页浏览。手工节点保存在本地。按 Esc 或点 **返回阅读** 可继续当前 PDF。核对同一篇的引文时，原有侧栏、缩放和精读路线都会保留。

### 同时看原文和译文

打开一篇 PDF，按 `Alt + B` 进入 **双语联读**。**原版对照** 保留 PDF 排版，向下滚动时跟读所在栏的译文。**双栏文本** 让原文和译文在同一行并排显示。按 `Alt + ↑ / ↓` 逐组移动，点组号可回到 PDF。按 `F11` 仍可同时阅读两种语言。遇到复杂表格，优先核实原件的行列与数字。

切换视图和翻页只查本机。若同一篇、同一页、同一原文和目标语言有旧设置下的整页译文，联读会注明历史版本。要按当前设置重译，须主动点击翻译。详情见 [阅读与缓存](docs/pdf.md)。

打开任意精读路线，点 **路线导图**。同一篇论文的阅读站点放在同一分支。选择分支可查看具体页码、问题和已经记录的引用或方法对照，也可以并排打开两篇原文。**请 Codex 补读** 会生成一条可编辑的请求。

### 从讨论到稿件

- 按 `Ctrl + K` 搜索当前项目的手稿、批注、论文全文、讨论和补充资料。按 `Ctrl + Shift + K` 可从其他页面呼出。选中一段稿件再打开，能直接用选段检索。
- 同一篇论文可以在不同项目里有不同的 **项目导读**。先看要核对的问题、起读页和限制，再点 **追问 Codex** 讨论。速览里的左右方向键按当前页签的顺序翻篇。
- 在项目搜索中把一个 PDF 结果固定到左栏，再找第二处，点 **对读**。两栏可以单独翻页、缩放、找词和翻译。把两个选段存成一条记录，之后可从同一对页码继续。
- 选中稿件中的一句话，点 **关联依据**。在论文内找出对应原句，写清支持、对照、方法、背景或局限。按 `Ctrl + Shift + E` 检查手稿中改动过的句子和有歧义的摘录。
- 在文献关系的引用依据里点 **核对文后出处**，可跳到引用方论文的原句和文后题名。全文匹配只用于定位，作者、年份和结论仍要核实。
- 在文献关系里点 **找路径**，从当前论文选一个终点。可以只顺着参考文献往前读，也可以查谁引用谁、借横向对照找可比的实验。每一步都有自己的出处或比较理由。

- 在 **继续研究** 预览项目交接。可以只看精读、写作或待办，再带着目标进入 Codex 对话。
- **项目资料** 汇集本项目论文的代码、数据和会议附件。打开一篇论文，标题栏可直接回到它的资料。
- 打开项目的 **精读路线**，按问题跳转不同论文的具体页码。按 `Ctrl + ← / →` 上一站或下一站。可请 Codex 规划路线，也可以自己编排。
- 在 **补充资料** 单独收录报告、附录和会议海报。提供 GitHub 固定提交链接后，可以直接读论文代码，选几行连同出处保存为本地证据或准备一个问题。
- 在原文上选中一句话，把页码、原句和问题一起交给 Codex。答复可以作为素材放进选定的稿件。每个项目有独立的待办、阅读清单与手稿。跨项目共读同一篇论文时，工作台会分别记住进度。
- [连接 Codex](docs/codex.md) 后，可以从对话保存研究决定、带中文导读的文献和段落建议。手工稿的改动由你确认，协作稿允许按版本续写。研光收到变更后更新窗口。点击 **回传** 可直接查看新到的资料。
- 同一段落可以比较多种写法。展开上下文和逐词改动，检查中译、优点、局限和附带的文献出处。点页码读完原文，返回后会保留先前选中的写法。
- 按 `Ctrl + Shift + L` 进入 [LaTeX 写作](docs/tex.md)。在左侧编辑正文，右侧跟随光标预览公式、图片和引用。按 `Ctrl + /` 补全命令。需要检查分页时按 `Ctrl + Shift + B`，使用本机 XeLaTeX 生成单栏或双栏 PDF。按 `F4` 定位光标对应的 PDF 段落，按住 `Ctrl` 点击排版稿正文回到源码。

在阅读器的 **翻译工具** 里设置字号与字体、查找历史译文、选择多页翻译或存为笔记。开启随页缓存后，翻页只查本机。点击翻译或使用快捷键才会请求模型。保存项目证据后可以从原页继续讨论。

![本机 LaTeX 预览](docs/screens/atlas-typeset.png)

## 从一篇论文开始

![研光书库与阅读入口](docs/screens/library.png)

1. 导入 PDF，或从 BibTeX、RIS、CSL JSON、Zotero RDF 和 Zotero 10 本机库选择书目。文件复制到本地，后台逐页建立全文索引。
2. 拖选文字或双击段落，翻译、高亮或添加批注。也可翻译单页和指定页段，维护术语表并查阅本机译文。翻页自动查找匹配的本地译文。分段一致时可以按段对照，点段号跳到原页。
3. 用思维导图把问题、方法、结果和局限连到原页。沿纵向引用查看前序与后续工作，横向并排比较两至四篇论文。
4. 在原文选区点击 **摘录到写作台**。摘录带有文献和页码，可以随时跳回阅读器。
5. 在排版预览的 **引用** 列表中点 **原文**，先保存当前手稿，再读本地 PDF。点返回可继续写作。
6. 在研究简报里写下问题和已有证据。助手可以建议大纲和开头，也可以按当前句段给出三种英文写法，逐条附上中文、适用场景和取舍。采纳前的稿件可从历史版本恢复。

![写作台与顶会原句](docs/screens/writing.png)

| 精读与批注 | 单篇思维导图 |
| --- | --- |
| ![精读](docs/screens/read.png) | ![思维导图](docs/screens/tree.png) |

截图中的个人书目和稿件为演示数据。顶会例句来自有原文链接的公开论文。[示例 PDF](web/public/sample.pdf) 由本项目编写。书库支持列表和[卡片视图](docs/screens/cards.png)。按空格展开[论文速览](docs/screens/peek.png)，左右键切篇。拖入分类即可归档。[界面设计和动效](docs/art.md)

## 在 Windows 上构建

准备 Windows x64、Microsoft Edge WebView2 Runtime、.NET 10 SDK、Node.js 24 和 PowerShell 7。在仓库根目录执行下列命令。首次构建需要访问 npm 和 NuGet。

```powershell
.\tools\build.ps1 -Mode Release -Restore
.\tools\connect-windows.ps1
.\app\PaperLume.exe
```

第二条命令可选。它只对当前 Windows 用户创建桌面快捷方式、资源管理器右键菜单、“打开方式”和应用链接，保留原来的 PDF 和 TeX 默认程序。执行 `.\tools\connect-windows.ps1 -Remove` 可以移除这些入口，保留文献与稿件。

发布目录包含 .NET 运行时。请把整个 app 文件夹放到可写目录。默认书库位于 app 同级的 data 目录。先备份数据并退出程序，再更新 app。若使用 app/portable.flag，书库位于 app/data，升级前需单独保留。

## 阅读与写作快捷键

| 位置 | 操作 |
| --- | --- |
| 工作台 | Alt + Home 回到工作台，Ctrl + K 搜索 |
| 书库 | Ctrl + O 导入，Ctrl + K 搜索，Ctrl + J 进入写作台 |
| 阅读器 | Ctrl + F 搜索，Alt + T 翻译，Alt + B 双语联读，Alt + ↑ / ↓ 切换对照组，Alt + H 高亮，F11 专注，方向键翻页。悬停页码条查看原页，松开鼠标跳页 |
| 写作台 | Ctrl + Enter 预览建议请求，Ctrl + S 保存，Ctrl + Shift + F 专注，双击章节标题可改名 |
| 联动 | 从文献菜单复制研光链接，或从桌面打开 `paperlume://library`、`paperlume://writing`、`paperlume://graph`、`paperlume://zotero` |

## 隐私与网络

- **本地数据**　文献、译文、草稿、摘录、写作历史、关系及索引保存在本机。数据库和备份 ZIP 未加密，可能包含私库摘录和回收站内容。请保存在可信的本地目录。
- **凭据**　按需读取 `OPENAI_API_KEY`。也可在设置中临时输入，使用 Windows DPAPI 保护密钥，或关联只含密钥的 TXT。关联方式只保护路径，原文件需自行妥善保管。密钥和认证缓存不进入书库备份。
- **OpenAI**　翻译默认使用 [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) 中等思考。写作默认 Max，可改为低、中、高或极高。应用通过 [Responses API](https://developers.openai.com/api/docs/guides/streaming-responses) 发起请求，设置 `store: false`。翻译发送选定文字和术语。写作发送预览中的简报、选段和当次确认的材料。网络调用会产生延迟，也可能计费。
- **Codex**　启用本机 MCP 后，连接的客户端可以按项目读取论文、批注、共享素材及已关联稿件。这些资料可能进入模型上下文。独立手稿和标为仅本机的资料不会通过接口返回。
- **私有仓库**　可通过 Git for Windows 的已登录账户只读查看 GitHub 提交，或选择本地 Git 仓库的 HEAD。点击同步后可以查看上次快照以来的文件和行级变化。按行摘录，不执行仓库脚本。勾选摘录后，所选文字才会出现在发送预览里。[写作与证据说明](docs/writing.md)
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
dotnet run --project tests/TypesetTests -c Release
.\web\node_modules\.bin\vitest.cmd run tests/exchange.test.ts tests/lookup.test.ts tests/graph.test.ts tests/writing.test.ts tests/typeset.test.ts --exclude "work/**"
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
node workspace-test.mjs
node workspace-gallery.mjs
Pop-Location
```

查看[本地存储](docs/storage.md)、[阅读器](docs/pdf.md)、[思维导图](docs/mind.md)和[全库图谱](docs/network.md)的设计与测试边界。
