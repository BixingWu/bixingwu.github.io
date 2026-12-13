# 读论文汇报模板

平时照常写 Obsidian 或 Notion。组会前，在场次目录的 **`Thoughts.md`** 写下读了什么、什么最重要、想讨论什么。可以只贴一个链接，已有的笔记不用重写。告诉助手「按 Thoughts.md 做一场十分钟组会」，助手会核对论文、挑图、编写英文页面、检查排版并导出。

| 想做的事 | 从哪里开始 |
|---|---|
| 交代重点或改某一页 | 改 `Thoughts.md` 中对应段落，或在本地预览按 `I`。可以写「图和红框不动，只讲第一个结果」。保存后请助手按文件改稿。 |
| 立即修改原句 | 在预览按 `E`，改完按 ⌘S。当前页直接写入 `slides.md`，预览留在原页。 |
| 在官网编辑强调色 | 在已配对的浏览器点铅笔，选中文字或把光标放进已有强调词，点 Blue、Red、Bold 或 Clear。Save 只更新已连接的本地稿。 |
| 临场记录 | 底栏的 Slide notes 单独保存在这台设备上。 |
| 演示 | 打开导出的 `report.html`，按 `F` 全屏。离线版不含备稿意见、中文讲稿和编辑工具。 |

自然语言修改由助手处理。保存 `Thoughts.md` 不会自动覆写幻灯片。直接改过 `slides.md` 后，要重新导出离线版。

## 已有笔记时

可以直接说「按 Notion 这页的顺序做一次十分钟读论文组会，重点讲我最后的问题」。下次说「我改了第二节，只更新受影响的页，保留现有框和讲稿」即可。

| 在哪里改 | 用途 |
|---|---|
| Obsidian 的 Meeting 看板 | 把候选论文移到 `meeting`。没给指定笔记时，按卡片名排序起稿。工具读取卡片当前状态，不改状态，不使用 `## Notes` 个人区。 |
| Notion 的专题页 | 每篇用一个同级标题，下面保留 arXiv 书签，正文照常写。指定这一页时按书签顺序取文，不受看板筛选限制。助手通过连接器读取正文快照，按需取你选的图片。 |
| 现有场次的 `Thoughts.md` | 保留纸面判断和限定条件。本轮只处理新增要求，按固定编号定位，重排后仍对应同一页。 |

### 助手操作

从网站仓库运行。输入是本地 Folio 路径和可选的 Notion 正文 Markdown 文件。后者可以是助手从连接器获取的正文，也可以是导出文件。私有笔记、图片和场次都保存在网站仓库外。

```sh
# 按指定的阅读笔记新建。省略 --notion 时取 Meeting 看板。
python3 -B "tools/meeting/reading.py" new "../meeting-work/Example/reading" \
  --title "How does memory affect perception?" --topic "Visual memory" \
  --folio "../../Folio" --notion "../meeting-work/Example/selection.md"

# 再取一次笔记正文后，定位自建场以来发生变化的来源和当前页码
python3 -B "tools/meeting/reading.py" changes "../meeting-work/Example/reading" \
  --folio "../../Folio" --notion "../meeting-work/Example/selection.md"
```

`new --folio` 生成带原图候选、arXiv 链接和固定 `slot` 的骨架。图来自卡片的 `cover`。脚本只用 arXiv 链接匹配论文，无法匹配或编号冲突时指出问题。助手再读正文、核对原文、选更合适的图和写英文页面。只在笔记里记一次判断即可。

`changes` 比较 `reading/sources.json` 记录的初始卡片、默认图和 Notion 章节指纹，沿着当前 `source:` 的 arXiv 链接找到引用页。它只列差异，不会改稿、更新基准、访问云端或替换你另选的图。拆成多页时保留每一页的出处。插页用这场从未用过的 `slot`，重排时旧页带着自己的编号移动。

Notion 每节优先识别 arXiv 书签，没有书签时取该节全部 arXiv 链接。没有任何链接的独立章节按全场问题处理，修改后提示复核所有选文。

### Paramecium 版式

新建场次采用 `theme: paramecium`。旧场次先在副本上运行 `refresh`，再在文件顶部设置该项即可试用。省略它沿用经典版式。

- 封面用报告类型、题目、姓名日期和可选小图。正文用一行灰色 Economica 小节、一行 Open Sans 粗题，Lato 正文。小节代替右上的阶段条，页脚实线下只留短项目名、论文链接和页码。
- 先选观众要看的地方。第 59 页的对照图共用一段解释。第 60 页先解释、再看整张方法图，写 `layout: bottom`。第 61 页把问题放在图旁，写 `layout: side`。第 62–64 页连续读同一张表，每页只强调一个发现。
- 常规读论文一篇一页。关键比较条件留在页面上，补充证据放进 `brief.md`。两个独立发现可以拆页。讨论页可用 `kicker: Discussion`，不必配图。用 `[短语]{.red}`、`[短语]{.blue}` 或图上的框强调局部。没有自己的判断就留白。

## 只改一页

助手先读 [改稿流程](reading-agent.md) 和这场的 `Thoughts.md`。运行 `thoughts` 可按当前页码查看上次核对后的改动。只要求修改第 3 页时，用同一 Python 和图片编码配置执行以下命令。

```sh
python3 -B "tools/meeting/reading.py" thoughts "../CurrentMeeting"
python3 -B "tools/meeting/reading.py" build "../CurrentMeeting" --strict --only-slide 3
python3 -B "tools/meeting/reading.py" thoughts "../CurrentMeeting" --record
```

`--only-slide` 对比上一次导出的 HTML 与讲稿指纹，越界时保留上版 HTML。可重复指定多个页码。首次交付整稿时省略它。只有在本轮所有要求都已处理、画面也核对过后才执行 `--record`。它只记录各段指纹，不改原文。

标题末尾的 `<!-- slot:3 -->` 跟随内容，不跟随序号。旧场次运行 `thoughts` 可补一份初始文件，未固定编号的页先由助手核对历史笔记号。每次新增页面要用未用过的编号。使用预览的 `I` 时，新页会自动补上对应的小节。

## 命令

都在 `academic-homepage/` 仓库根目录运行。场次目录放在仓库外的私有位置（如 `../meeting-work/...`）。

```sh
# 新建场次。如果材料还没定，省略 --paper，从三个问题开始。
python3 -B "tools/meeting/reading.py" new "../meeting-work/ExampleTopic/2026-12-01-paper-reading" \
  --title "Example paper reading" --topic "Example topic" \
  --paper "Read=TimeProbe" --paper "Model=PaperB" --paper "Eval=PaperC"

# 边改边看：保存 slides.md 或 figs/ 里的图就自动刷新，停在当前页
python3 -B "tools/meeting/reading.py" watch "../meeting-work/ExampleTopic/2026-12-01-paper-reading" --editor cursor

# 检查：哪一页字太多、哪张图还没有、哪张截图太小，都带行号列出来
python3 -B "tools/meeting/reading.py" check "../meeting-work/ExampleTopic/2026-12-01-paper-reading"

# 导出最终的离线单文件 report.html（带逐页缩略图）
python3 -B "tools/meeting/reading.py" build "../meeting-work/ExampleTopic/2026-12-01-paper-reading" --strict

# 模板更新后，把共享样式和脚本同步到已有场次（本场自己加的样式保留）
python3 -B "tools/meeting/reading.py" refresh "../meeting-work/ExampleTopic/2026-12-01-paper-reading"
```

`--editor` 支持 `vscode`、`cursor`、`zed`、`sublime`。

`build` 会把 PNG 图转成无损 WebP 再嵌入，图片部分一般能小一半左右。每张图都逐像素核对，色彩配置也一并带上；只有完全一致、而且确实更小的才换，其余照原样嵌入 PNG。这一步需要 Pillow（`python3 -m pip install pillow`），没装时 PNG 原样嵌入，并会提示一行。`watch` 预览不做转换，保存后刷新不受影响。

## 在预览里能做的事

| 操作 | 效果 |
|---|---|
| 右下角铅笔（Edit）或 `E` | 编辑当前页 Markdown，按 ⌘S / Ctrl+S 保存，Esc 取消。若其他地方已改稿，复制当前草稿后取消并重新打开。改顺序或跨页编辑时直接改文件。 |
| Add a note… | 在当前浏览器中记录本页的演讲笔记。 |
| `I` | 给当前页留修改要求，保存到 `Thoughts.md`。 |
| 手机上点 Enlarge figure | Paramecium 版式可横向查看原图和标记。点 Fit figure 回到整图。 |
| 保存 `slides.md` | 页面自动刷新，停在当前页。 |
| 粘贴或拖入一张图片 | 存进 `figs/`。当前页有空框时填进空框，否则在这一页加一行图。 |
| 按住 Alt 在图上拖动 | 画一个红框，同时把 `box="…"` 写回这张图所在的那一行。 |
| Alt + 单击红框的边 | 删掉这个红框。 |
| Alt + 单击标题、要点或图 | 跳到 `slides.md` 的对应行（没有指定 `--editor` 时复制 `slides.md:行号`）。 |

底栏的 Issues 会列出超出画布、篇幅过长或缺图的提示。模板按实际换行、图注和剩余空间调整间距与字号。仍放不下时，助手将补充证据移入 `brief.md`，或按独立发现拆页，保留原图、出处和原有笔记编号。

## `slides.md` 写法

文件顶部是整场设置，之后每页用单独一行的 `---` 分开。一页的写法：

```markdown
---
stage: Read
kicker: Paper · Read
source: [TimeProbe · arXiv:0000.00000](https://arxiv.org/abs/0000.00000) · Fig. 3, Fig. 5
title: Read · TimeProbe

## TimeProbe: Video Models Lose the Clock After Sixty Seconds

![TimeProbe Figure 3: probe accuracy against clip length](figs/timeprobe_fig3.png){box="62 18 30 40"}

![TimeProbe Figure 5: layer-wise temporal readout](figs/timeprobe_fig5.png)

- **Probe**: a linear read-out of elapsed time from each layer, on frozen models.
- **Drop**: accuracy falls **91.0 → 34.5%** between 30 s and 120 s clips.

=> The probe is linear. A model may still keep time in a form this test cannot read.

```

### 版式自动排

先写图、再写要点，不用写任何分栏标记，版式由图的形状决定：

| 这一页的图 | 排法 |
|---|---|
| 一张宽图（宽是高的两倍以上） | Paramecium 按写作顺序安排。图片放在文字最后就通栏置底，否则置顶。 |
| 一张偏方的图 | 图在左，文字在右。 |
| 两张图 | 并排成一行，高度对齐，文字在下。 |
| 一张很长的横幅加一张小图 | 横幅在上，小图和文字在下面并排。 |

需要指定时写 `layout: top`、`bottom`、`side`、`row` 或 `stack`。手动分栏时，单独一行的 `===` 表示上面是通栏区域，单独一行的 `+++` 表示换一栏，`split: 47/53` 和 `hero-split: 60/40` 设宽度比例。

### 常用标记

| 写法 | 效果 |
|---|---|
| `stage: Read` | 点亮右上角阶段条里的对应项（来自顶部的 `stages:`）。 |
| `kicker: Paper · Read` | 标题上方的灰色小字。 |
| `source: [名字 · arXiv:编号](链接) · Fig. 3` | 右下角页脚里可点击的论文出处。 |
| `title: Read · TimeProbe` | 缩略图侧栏里的短名称。 |
| `## 标题` | 这一页的标题，一行以内。封面用 `# 标题`。 |
| `![说明](figs/x.png)` | 论文原图。文件还不存在时显示空框，等你粘贴。 |
| `![说明](figs/x.png "图注")` | 图下方加一行灰色图注。 |
| `{box="x y w h"}` | 接在图的后面，在图上画红框。四个数是左、上、宽、高，按图的百分比。可以写多个。 |
| `{tag="x y 文字"}` | 在图上的这个位置写一句红色批注。 |
| `- **标签**: 内容` | 要点。最多三条，每条一行。 |
| `=> 一句话` | 自己的判断。经典版整行红色，Paramecium 版仅箭头标红。 |
| `**加粗**`、`[蓝色]{.blue}`、`[红色]{.red}`、`[灰色]{.muted}` | Paramecium 正文的红蓝短语自带粗体，无需嵌套。蓝色标出方法或关键线索，红色留给代价、反例或追问。 |
| `[1,000×]{.big}` | 没有图的页面上放一个大数字。 |
| `### 标签 · 补充说明` | 栏内小节标题。 |
| `^ 说明文字` | 灰色小号脚注。 |
| `> **Limit** 内容` | 结论条。 |
| `steps: on` | 按块分步出现（写在顶部或单页）。 |
| `Note:` | 兼容旧稿。已有讲稿保存在本地，预览编辑器不会显示或改写它。新稿默认不写讲稿。 |

表格仍然可以写（标准 Markdown 表格），只建议用在备份页。

### 字数上限

`check` 和预览底栏会检查篇幅。有图的页面全页 75 词，每条要点 26 词，要点加判断最多 4 条，标题 76 个字符。两个汉字算一个词。

截图在 1080p 投影上被放大超过 1.3 倍时也会提醒。先把 PDF 放大再截。

## 动效与演示

- 正常向前翻页进入一页时，图和文字依次轻柔进入。跳页、回翻、打印、生成缩略图以及系统开启「减少动态效果」时，直接呈现完整终态。
- 演示按键：`→` / 空格 / `Page Down` 前进，`←` / `Page Up` 后退，`F` 全屏演示（只留当前页），`Home` / `End` 跳首尾页。
- 发布到 `GroupMeeting` 后同样支持分步与全屏。发布命令见 [制作和发布组会 Slides](../slides.md)。
- 分享链接默认只读。在线阅读页只在已配对的浏览器配置中显示铅笔和个人笔记。切换 Chrome 配置或清除网站数据后需要重新配对。用目标浏览器在本场链接末尾加 `#browser-id` 并重新加载，解锁后把显示的公开摘要填入 `hugo.toml` 的 `[params.slide_editors]` 对应项目（小写）并重新部署。每个项目只认一个摘要。浏览器配对仅控制界面，本地文件仍需单独授权。
- 在已配对的桌面 Chrome 点铅笔，选中本场的 `slides.md`，编辑当前页文字后按 ⌘S / Ctrl+S。首次写入时允许保存。网页读回文件后才提示已保存。修改只写到所选源稿，分享版本需要另行构建和发布。调整图、布局或 Markdown 结构时请用本地预览。
- 浏览器只记文件句柄。Disconnect file 会断开关联并恢复共享版画面，保留磁盘上的修改。共享设备上可在编辑框内用 Lock on this device 同时清除已记住的访问码和关联。

## 交稿前核对

1. 运行 `check`，列表为空，或只剩你决定保留的项。
2. 每个数字对着论文 PDF 核一遍，出处和条件记在本场的 `brief.md` 里。
3. 在 `watch` 里翻遍所有页面，确认 1280 × 720（开、关缩略图侧栏）下没有溢出，图是页面上最大的东西。
4. 运行 `build` 生成 `report.html`，断网试翻一次。
