# 制作和发布组会 Slides

每个项目有一个固定入口，如 `/GroupMeeting/Ocula/`。总览显示公开项目名，报告、图片与逐页预览保存在同一份密文中。

## 新项目或新一场组会

给 Agent 本次材料和一句方向即可。新项目取一个私有项目目录，同一项目的下一场在该项目下另开场次目录。比如要讲 Ocula 新实验，Agent 从网站仓库运行：

```sh
python3 "tools/meeting/build_deck.py" new "../meeting-work/Ocula/2026-11-30-ablation" \
  --title "Ocula" --focus "Which change accounts for the gain?" \
  --source "/private/work/experiments"
```

工具建立本场的 `brief.md`、`meeting.json`、可编辑英文封面及本场专用的 `layout.css`，遇到同名目录会停止。`--source` 可重复，记录原材料位置。`--focus` 保留作者的本场方向。Agent 从原稿选图表，依读论文、讲方法或汇报结果决定第一页和后续页数，并按顺序把源页加入清单。期次之间各有独立的预览文件和 Notes。发布时再选择私链及项目入口。

读论文时从 [Thoughts.md、Obsidian 或 Notion 起稿](meeting/reading.md)。你只需写材料、重点和想讨论的问题。要微调一页，在本地预览按 `I` 打开 Ideas 留下要求，按 `E` 打开 Edit slide 直接改稿。助手按[改稿流程](meeting/reading-agent.md)核对、排版和导出。实验和补充材料需要原生结果表、视频或复杂交互时，沿用下方的 HTML 做法。

## 编排和构建

实验存放在服务器时，Agent 可以从项目已绑定的结果目录选材，把本场采用的文件保存在私有场次目录，再按下面的方式编成 Web Slides。已有本地论文、图表仍可直接使用。[服务器取材与来源核对](meeting/server-evidence.md)

在网站仓库外保存本场材料。可以把几页写在同一 HTML 文件，也可以用 `slides/01-method.html`、`slides/02-result.html` 这样的文件名编排。每页是一个 `<section class="slide">`。正文题名写在 `h1` 或 `h2` 中，侧栏默认沿用该题名，需要短名称时加 `data-slide-title`。看[可编辑的 HuPER 示例](meeting/huper-example.html)可以直接找到方法图、双图和表格的写法。

对于会继续编辑的报告，Agent 在私有目录保存一份 `meeting.json`。其中列出本场实际用到的 HTML 及顺序。旧草稿可以留在目录里。相对路径以清单所在目录为起点。例如：

```json
{
  "title": "Research meeting",
  "slides": ["cover.html", "method.html", "results.html"],
  "output": "report.html"
}
```

从网站仓库构建本地预览：

```sh
python3 "tools/meeting/build_deck.py" --project "/private/work/Ocula/meeting.json"
```

有本场专用样式或交互时，可在清单中加 `css` 或 `js` 路径。只改文案、图或实验值时，编辑对应 HTML 或媒体并重复运行同一条命令。新增页或调整顺序时，更新清单。项目构建会检查每页的笔记编号。若出现冲突，报错会指出两页的位置，供 Agent 在发布前修正。

临时报告也可以直接指定材料。输入目录中的 `.html` 按文件名排序，输出放在源页目录外。

```sh
python3 "tools/meeting/build_deck.py" --title "Ocula · Research meeting" \
  --slides "/private/work/Ocula/slides" --output "/private/work/Ocula/report.html"
```

### 接到局部改稿时

用 `--outline` 列出在用的页码、标题、笔记编号和源文件行号。这个命令只读源片段。一个 HTML 里有多页时，也能定位到指名的那一页。

知道页号时，直接用 `--project 清单 --context N` 读取该页原生 HTML。输出标明源文件及范围，内嵌媒体折叠，长页按提示使用 `--offset` 续读。编辑指向的源文件。已有同类表或图时沿用本场页；首次选版式可用 `--slides tools/meeting/huper-example.html --context N` 读取图封面、方法图、并排比较、结果表或跨数据集差值表中的一页（依次为 1–5）。

```sh
python3 "tools/meeting/build_deck.py" --project "/private/work/Ocula/meeting.json" --outline
```

作者说“只改第 8 页”时，让上次认可的单文件作为基准。想先试一种讲法时，先按下一节复制可编辑源，然后对候选清单运行这一命令。下例中的页码指基准稿。生成的 HTML 可以直接试讲。

```sh
python3 "tools/meeting/build_deck.py" --project "/private/work/Ocula/meeting.json" \
  --compare "/private/work/Ocula/report.html" --only-slide 8 \
  --output "/private/work/Ocula/candidate.html"
```

若指令是“追加结果，方法页锁定”，用 `--keep-slide 3` 替换 `--only-slide 8`，其中 3 为旧稿方法页。前者允许在别处插页并保留方法页的内容和笔记身份。两种限定都检查公共样式和播放器是否发生变化。只传 `--compare` 则列出改动、增加、移除和顺移的页，供作者自由改动整稿。比较涵盖源 HTML 和内嵌素材，忽略派生缩略图。排版仍用实际浏览器验收。

在旧报告中间插页前，Agent 先用旧稿的 `--outline` 记下将顺移的页。给其中沿用默认页号的页补上原笔记编号，再插入新页。例如，原方法页为第 3 页时，先写 `data-note-page="3"`。这样它移到第 4 页后仍带着原来的 Notes。

### 试稿、看差异和选版

若作者希望试一个方向并保留原稿，先为候选创建独立可编辑源。从网站仓库运行下面的命令。原版可直接当 A，只有确实需要两种新讲法时才分别创建两份。副本包含在用的片段、样式、脚本和片段引用的媒体。

```sh
python3 "tools/meeting/build_deck.py" --project "/private/work/Ocula/meeting.json" --fork "/private/work/Ocula/options/B"
```

编辑 B 的源页并将结果构建为其私有目录里的 `review.html`。展示给作者时保留这份文件、对应源稿和文件指纹。若继续尝试新修改，可从 B 再分出一个选项。只看第 8 页时，从网站仓库运行以下命令，生成 1280 × 720 的单页图。A、B 用同一页和尺寸展示，涉及视频或动画时给能播放的演示预览。

```sh
node "tools/meeting/render_previews.cjs" --slide 8 "/private/work/Ocula/options/B/review.html" "/private/work/Ocula/options/B/page-8.png"
shasum -a 256 "/private/work/Ocula/options/B/review.html"
```

作者选中 B 后，Agent 以其 `meeting.json` 作为本场选定稿的编辑入口，并在根目录的 `brief.md` 记下相对路径。对照当时展示的 HTML 可以确认后续可编辑源与它一致，命令只读取文件：

```sh
python3 "tools/meeting/build_deck.py" --project "/private/work/Ocula/options/B/meeting.json" \
  --check-against "/private/work/Ocula/options/B/review.html"
```

落实已获授权的发布时，直接封装当时展示的 HTML，在原打包命令上加 `--expect-sha256` 和展示时留下的指纹。它会核对实际用于加密的全部字节。同名文件已被覆盖时，用展示时保留的版本恢复交付。原分享链接由本场根目录保管。

图片、GIF、视频、poster、字幕与音频可在源 HTML 中使用普通相对路径。脚本按各片段的目录查找这些文件，打包时内嵌，并生成逐页缩略图。显式排序可重复传 `--slides`。本场的额外样式可用 `--css`，其中用到的字体、背景图等资源应自行内嵌。需要重做证据页时修改源 HTML并重新组装。成品保留同一套翻页、预览与 Notes。

例如，先用仓库里的公开样稿熟悉操作。输出位置可换成本场私有目录。

```sh
python3 "tools/meeting/build_deck.py" --title "HuPER · Paper discussion" \
  --slides "tools/meeting/huper-example.html" --output "../meeting-work/HuPER-example.html"
```

带缩略图的构建使用 Node.js 和 Playwright，优先用本机 Chrome。若沙箱拦截启动，可允许此次本机渲染后重跑原命令。快速文字预览可加 `--no-previews`。先在电脑和手机上试讲，核对实际数字、图轴、标题和逐页笔记。演示中播放的短片保留原始时间、条件和播放控件。

### 宽幅方法图与连续观察

方法图可沿用 HuPER 范例第 2 页的 `wide-diagram`。手机先显示完整输入与输出，读者勾选 “Enlarge diagram” 后可在图内横滑查看标签。复用时给图的滚动区域一个本场唯一的 ID，让复选框的 `aria-controls` 指向它。多段轨迹逐帧对比时，投屏可让列表示观察步，手机可转为每行一步，将片段名置于对应列头，并注明时间间隔和图例。

### 加入动态证据

先选一个足以说明比较条件的静态帧。连续轨迹有助于理解结果时，再将本场媒体目录中的短片放进同一证据框。需要暂停的 GIF 可以导出为 MP4，并保留原时间尺度。下例默认停在封面，观众按播放后才开始运动。方向键与触摸拖动交给原生视频控件，离开该页时播放器暂停，返回后可以从原处继续。

```html
<figure class="paper-figure">
  <video controls playsinline preload="metadata" poster="../media/trajectory-frame.png"
         aria-label="Tracked trajectory over the evaluation window"
         onkeydown="event.stopPropagation()" onpointerdown="event.stopPropagation()">
    <source src="../media/trajectory.mp4" type="video/mp4">
  </video>
  <figcaption>One trajectory over the evaluation window, shown at recorded speed.</figcaption>
</figure>
```

用同尺寸的原实验静态帧做 poster。生成的侧栏与高清单页预览都显示这帧。验收时在离线演示和加密预览中检查播放、暂停及跨页恢复；有语音说明时再提供字幕。

## 选择发布方式

在网站仓库运行以下命令，需 Node.js 18 或以上版本。用实际项目名与私有文件路径替换示例。

**首次发布**会创建项目入口和共享口令。把终端显示的完整链接保存为仓库外的 `private-link.txt`。

```sh
node tools/seal-slides.mjs --project Ocula "/private/work/report.html"
```

**修订或续讲同一份报告**时，沿用原链接、口令和逐页备注。打包器先用保存的链接核验旧报告，然后原子替换密文。备注默认按页号保存。需要插页或重排时，让移动的旧页沿用原笔记编号，例如把原第 4 页移到第 6 页时，在其 `section` 上写 `data-note-page="4"`。新页选用这场报告历次版本中都未用过的正整数。每页的笔记编号必须唯一，页脚仍显示实际页码。

```sh
node tools/seal-slides.mjs --project Ocula --revise-with "/private/work/private-link.txt" "/private/work/report.html"
```

**发布下一场组会**时，用 `--replace` 在同一项目地址生成新口令和独立的笔记空间。保存这次命令输出的新链接。

```sh
node tools/seal-slides.mjs --project Ocula --replace "/private/work/next-report.html"
```

确认发布后，提交该项目在 `content/GroupMeeting/` 下的清单与密文变更。项目名区分大小写，可用字母、数字和内嵌连字符，以字母开头。同一项目同时只运行一次打包命令。进程中断后如果出现锁提示，确认打包器已退出，再移除提示中的空锁目录。

需使用独立的随机地址时，省略 `--project`。此时发布生成的 `content/slides/<id>/`，报告可通过私链打开。

组会之外的加密页面可用 `--page Route` 发布到 `/Route/`。它不出现在首页。要在 `/GroupMeeting/` 的列表里给它一个入口，在 `content/GroupMeeting/_index.md` 的 `params.private_pages` 加一项：`name` 是列表和上锁页显示的名称，`path` 是页面路径（如 `/OculaPage`），可选的 `kind` 替换左侧的「Private page」标注。

## 演示与分享

- 点击缩略图、页码或方向键跳页。桌面会记住当前报告的预览栏开合，手机选页后回到正文。
- 点击底部笔记栏直接记录。笔记按报告和页码保存在当前设备；换设备或开始新场次前可复制需要的文字。
- 点击底栏右侧的链接图标即可复制私链，复制成功时图标会变为对勾。接收者从封面开始；要从第 2 页开始，可把链接的 `#p=` 改为 `#2&p=`。剪贴板不可用时，页面提供手动复制。
- 口令输满 12 位即自动解锁；在上锁页任意位置粘贴口令或完整私链也能打开。口令默认以圆点显示，点输入框右侧的眼睛可以查看。
- 浏览器成功解锁后会记住该报告的口令，并从地址栏收起口令片段。持有完整链接的人可以阅读和转发。在共享设备上，解锁前取消「Remember on this device」，或讲完后点底栏最右的锁：本机不再保存口令，页面回到上锁状态，笔记保留。
- 点底栏的全屏图标只留当前页，缩略图栏自动让开，按 `Esc` 退出后恢复。读论文模板的演示稿里按 `F` 也可以。不提供网页全屏的浏览器（如 iPhone）不显示该图标。

密文使用 AES-256-GCM，每次写入生成新的 IV。密钥由口令经 PBKDF2-SHA256 的 600,000 轮迭代派生，附加认证数据绑定报告 ID。
