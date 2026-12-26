# 研光的两种外观

[素白](screens/paper.png) 面向长时间阅读。纸面用偏暖的白，正文用深墨色，题名和导读使用衬线体。书库右侧的山脊由多层等高线构成，朱红色的太阳和几只飞鸟给视线一个落点。打开论文后，图景退场，正文、译文和批注各自保持可读的行宽。

[曜黑](screens/library.png) 用近黑的底色和银白色字形。鼠标靠近右侧时，三层曲线会沿着指针移动，交叠处形成明亮的折面。松开拖动时，论文标题和曲线一起换到下一篇。拖动只切换推荐位，进入阅读器才会更新打开记录。

## 交互细节

- 右上角的太阳或月亮用于切换外观。支持 View Transitions 的运行时会从按钮位置向外展开。连续切换间隔短于 3.5 秒，或窗口的实际像素数超过 419 万时，保留按钮动效并直接换色，减少整窗截图的开销。偏好设置里可关闭动效。
- 窗口失去焦点、隐藏或连续 30 秒没有操作时，首页背景、路线光点和书库画布暂停。窗口重新获得焦点或收到操作时继续。翻译、写作和文件读取的进度仍会更新。
- 论文封面中的年份与出版物来自题录，线条根据题名生成。它是书库里的识别标记，不代表出版社封面。
- 在列表中按空格打开[速览](screens/peek.png)。按左右键翻查相邻条目，按 Esc 回到原来的位置。速览里的摘要翻译需要主动点击。
- 悬停在阅读器上方的页码条，可以提前查看原页。拖动期间只预览，松开后跳转。最多保留六幅缩略图，快速滑过时会取消过期请求。

## 在本机绘制

[Scenes.tsx](../web/src/Scenes.tsx) 用 Canvas 绘制山脊、飞鸟和银色曲线。[Shelf.tsx](../web/src/Shelf.tsx) 处理标题、封面和手势。[Appearance.tsx](../web/src/Appearance.tsx) 处理主题与减少动效偏好。[PageTrail.tsx](../web/src/PageTrail.tsx) 把页码、批注和原页缩略图放在一起。

插画离开可见区域、窗口隐藏或系统要求减少动画时，连续绘制会停止。交互、文字、PDF 和按钮均由各自的组件渲染。两套外观都可以离线使用，不会加载第三方脚本、在线字体或远程图片。

## 设计参考

构图和用色参考了 [DesignMD 的 Paper](https://designmd.in/d/paper)、[HorizonX 的 Liquid Surface](https://horizonx.so/shaders/liquid-surface) 与 [PANO 的艺术指导示例](https://pano.vasa.works/item/website-styles/art-direction-design)。在研光中分别用留白、连续曲面和克制的焦点色实现这些方向。图形代码为项目自行编写。

早期基于静态插画的设计和生成提示词可在 [0.3 版设计记录](https://github.com/Keep-Passionate/PaperLume/blob/e0d7c4ffe1138ed334a747253bd855ebe3dfabc7/docs/art.md) 查阅。
