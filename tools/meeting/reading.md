# 读论文汇报模板

读论文组会用这套流程：读的时候随手记笔记，助手按笔记排出 `slides.md`，你在浏览器预览里贴图、画框、改措辞，最后一条命令导出离线的 `report.html`。

每一页的样子是固定的：**一张论文原图、一句话说清它做了什么、一行自己的判断**。图占页面的大部分，文字不超过三条，不放结果表。

## 从笔记到 Slides

| 步骤 | 谁做 | 做什么 |
|---|---|---|
| 1. 读论文 | 你 | 每篇一份笔记：一句话、看哪张图、要点、我的判断、数字、随手记。写在场次目录的 `reading/` 里，或写在 Notion 里。标题见 [reading-note.md](reading-note.md)，不必每栏都填。 |
| 2. 排版 | 助手 | 按 [reading-agent.md](reading-agent.md) 把笔记变成 `slides.md`：定标题、压缩要点、对着论文核数字、跑 `check`。没有截图的图先留空框。 |
| 3. 微调 | 你 | 开 `watch`，逐页过一遍：在空框那页直接粘贴截图，按住 Alt 拖一下画红框，改不顺的句子。 |
| 4. 导出 | 你 | `build` 生成带缩略图的单文件 `report.html`。 |

让助手干活时这样说即可：

- Claude Code（在 `Next` 目录下）：`/reading-slides 用 reading/ 里的笔记排这场的 Slides`。
- 其他助手：`先读 tools/meeting/reading-agent.md，然后把 <场次目录>/reading/ 里的笔记排成 slides.md`。
- 笔记在 Notion 时，把页面或数据库的名字告诉助手。它会先把原文存一份到 `reading/`，再开始排。

## 命令

都在 `academic-homepage/` 仓库根目录运行。场次目录放在仓库外的私有位置（如 `../meeting-work/...`）。

```sh
# 新建一场：生成 slides.md 骨架和每篇论文一份空笔记（同名目录已存在时会停下）
python3 tools/meeting/reading.py new "../meeting-work/ExampleTopic/2026-12-01-paper-reading" \
  --title "Example paper reading" --topic "Example topic" \
  --paper "Read=TimeProbe" --paper "Model=PaperB" --paper "Eval=PaperC"

# 边改边看：保存 slides.md 或 figs/ 里的图就自动刷新，停在当前页
python3 tools/meeting/reading.py watch "../meeting-work/ExampleTopic/2026-12-01-paper-reading" --editor cursor

# 检查：哪一页字太多、哪张图还没有、哪张截图太小，都带行号列出来
python3 tools/meeting/reading.py check "../meeting-work/ExampleTopic/2026-12-01-paper-reading"

# 导出最终的离线单文件 report.html（带逐页缩略图）
python3 tools/meeting/reading.py build "../meeting-work/ExampleTopic/2026-12-01-paper-reading"

# 模板更新后，把共享样式和脚本同步到已有场次（本场自己加的样式保留）
python3 tools/meeting/reading.py refresh "../meeting-work/ExampleTopic/2026-12-01-paper-reading"
```

`--editor` 支持 `vscode`、`cursor`、`zed`、`sublime`。

## 在预览里能做的事

| 操作 | 效果 |
|---|---|
| 保存 `slides.md` | 页面自动刷新，停在当前页。 |
| 粘贴或拖入一张图片 | 存进 `figs/`。当前页有空框时填进空框，否则在这一页加一行图。 |
| 按住 Alt 在图上拖动 | 画一个红框，同时把 `box="…"` 写回这张图所在的那一行。 |
| Alt + 单击红框的边 | 删掉这个红框。 |
| Alt + 单击标题、要点或图 | 跳到 `slides.md` 的对应行（没有指定 `--editor` 时复制 `slides.md:行号`）。 |
| `N` | 展开或收起这一页的中文讲稿。 |

顶部小条显示当前页的行号。这一页超出画布、字数超了、图还没有，都会在小条里提示。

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

Note:
这一页的中文讲稿：先指哪里，哪两个数一起看，用哪句话接下一页。
```

### 版式自动排

先写图、再写要点，不用写任何分栏标记，版式由图的形状决定：

| 这一页的图 | 排法 |
|---|---|
| 一张宽图（宽是高的两倍以上） | 图横跨上方，文字在下。 |
| 一张偏方的图 | 图在左，文字在右。 |
| 两张图 | 并排成一行，高度对齐，文字在下。 |
| 一张很长的横幅加一张小图 | 横幅在上，小图和文字在下面并排。 |

想指定时写 `layout: top`、`side`、`row` 或 `stack`。自动结果不合适时再手动分栏：单独一行的 `===` 表示上面是通栏区域，单独一行的 `+++` 表示换一栏，`split: 47/53` 和 `hero-split: 60/40` 设宽度比例。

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
| `=> 一句话` | 自己的判断，红色，带箭头。 |
| `**加粗**`、`[红色]{.red}`、`[灰色]{.muted}` | 行内强调。 |
| `[1,000×]{.big}` | 没有图的页面上放一个大数字。 |
| `### 标签 · 补充说明` | 栏内小节标题。 |
| `^ 说明文字` | 灰色小号脚注。 |
| `> **Limit** 内容` | 结论条。 |
| `steps: on` | 按块分步出现（写在顶部或单页）。 |
| `Note:` | 之后到这一页结束都是讲稿，同时导出到 `notes.md`。 |

表格仍然可以写（标准 Markdown 表格），只建议用在备份页。

### 字数上限

`check` 和预览顶部小条按这些上限提醒：有图的页面全页 75 词，每条要点 26 词，要点加判断最多 4 条，标题 76 个字符。两个汉字算一个词。超出的内容挪到 `Note:` 里讲。

截图在 1080p 投影上被放大超过 1.3 倍时也会提醒。先把 PDF 放大再截。

## 动效与演示

- 正常向前翻页进入一页时，图和文字依次轻柔进入。跳页、回翻、打印、生成缩略图以及系统开启「减少动态效果」时，直接呈现完整终态。
- 演示按键：`→` / 空格 / `Page Down` 前进，`←` / `Page Up` 后退，`F` 全屏演示（只留当前页），`Home` / `End` 跳首尾页。
- 发布到 `GroupMeeting` 后同样支持分步与全屏。发布命令见 [制作和发布组会 Slides](../slides.md)。

## 交稿前核对

1. 运行 `check`，列表为空，或只剩你决定保留的项。
2. 每个数字对着论文 PDF 核一遍，出处和条件记在本场的 `brief.md` 里。
3. 在 `watch` 里翻遍所有页面，确认 1280 × 720（开、关缩略图侧栏）下没有溢出，图是页面上最大的东西。
4. 运行 `build` 生成 `report.html`，断网试翻一次。
