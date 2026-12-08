# 添加或修订 Web 论文

给 Agent 选定版本的论文目录、PDF 或公开原文链接即可。有原始插图、BibTeX 或 LaTeX 源码时优先使用。Agent 从稿本核对完整引文、抽取图表，选最能说明方法的 pipeline 图，并按论文简称拟定短地址。你可以指定其他图、地址、附录范围或外链。正文、作者顺序、单位、实验限定和引用编号以选定版本为准。

## 新论文

在网站仓库运行以下命令，将 `example-paper` 换成稳定的英文短地址。下文按已安装在 PATH 的 `hugo` 书写。Bixing 本机使用仓库旁的固定可执行文件，新建命令是 `../.tools/hugo new content --kind paper "paper/example-paper/index.md"`，预览用 `../.tools/hugo server --buildDrafts`，正式构建用 `../.tools/hugo --minify`。

```sh
hugo new content --kind paper "paper/example-paper/index.md"
```

新作品使用独立短地址；先核对它与现有论文的简称、目录都能区分。创建后在 `content/paper/example-paper/index.md` 填一次元数据，放入 `pipeline.png` 和 `citation.bib`，再录入选定版本的正文。首页、`/paper/` 和文章页会同时生成对应入口。可先预览草稿，再按作者决定发布。

| 填写位置 | 内容 |
| --- | --- |
| `title`、`description`、`date` | 完整题名、论文目录用的一句简介、此版本的真实日期 |
| `params.publication` | 必填 `short_name`、`venue`、按原文顺序的 `authors`、描述图中输入输出的 `figure_alt`。预印本的 `venue` 写实际来源 |
| 图和 BibTeX | `figure` 和 `bibtex` 可指定同目录的其他文件名。首页 pipeline 预览支持 PNG、JPEG 和 WebP。论文中的 SVG 可保留矢量原图 |
| 资源按钮 | `pdf` 支持完整 URL 或目录内文件名。原文入口填 `url` 和 `source_label`（如 arXiv、OpenReview 或 Publisher），有公开代码时填 `code` |
| 作者与版本 | 按需填写 `params.affiliations`、与作者一一对应的 `byline_marks`、`author_note`、`version`、`license_name` 和 `license_url`。首页的共同一作姓名可带 `*` |

### 正文与图表

按论文顺序写正文。每个二级标题自动进入目录。给重要小节一个稳定的锚点，如 `## Method {#method}`。使用 `appendix-` 开头的锚点可将附录收在同一个目录项下。

图和数据文件放在该论文目录。以下原生 Hugo 短代码支持点击放大、可访问描述及图注。把 `params.overview_id` 设为 `fig-method`，读者即可从 pipeline 跳到原文对应位置。

```md
{{< paper-figure src="figures/method.svg" id="fig-method" alt="…" label="Figure 2." caption="…" >}}
```

图号可用 `label` 单独标示，图注保留稿本的条件和图例解释。PNG、JPEG 和 WebP 正文图自动生成适配屏幕的预览，放大时打开原图。结果表使用 Markdown 表头和对齐符号 `---:` 排数字列。量纲写到表头、实验条件写到表旁，宽表在手机上可横向阅读。

有表号、表注或需要从正文跳转时，用 `{{< paper-table id="tab-results" label="Table 1." caption="原稿表注" >}}` 和 `{{< /paper-table >}}` 包住普通 Markdown 表。首列是模型或实验条件时可加 `rowlabels="true"`，手机横向查数时行名固定。键盘可聚焦表格区域。较短的无标题表可直接使用 Markdown。

比较结果时，在表头保留单位和指标方向，数值列用 `---:` 右对齐。按原文给具体数值加 `**粗体**`，阅读页在明暗模式下用同一强调色显示这些数值。例如 HuPER 表 1 的 EpaDB 强调 Wav2Vec2Phoneme 的 9.59，Avg. 强调 HuPER 的 8.82。以稿本逐列核对可以保留这种例外。

已有带公式、参考文献和表格的 HTML 时，把审核后的正文片段放进 `assets/papers/example-paper/body.html`。将 `index.md` 中的样例正文替换成一行 `{{< paper-fulltext >}}`。去掉导出网页的外壳、远程脚本和追踪代码。保留 MathML、真实表头、引用链接与原始图注。插图仍放在 `content/paper/example-paper/`。宽表可套用正文已有的 `.paper-scroll`，可放大的原图使用 `<a href="figures/result.svg" data-figure-zoom>…</a>`。

从原文生成目录，在标题或章节锚点变化后重新运行同一条命令。

```sh
python3 "tools/paper-contents.py" "assets/papers/example-paper/body.html"
```

脚本依次读取 `h2`，优先使用标题自身的 ID，其次使用所在 `section` 或 LaTeXML 摘要块的 ID，写入正文旁的 `contents.json`。遇到缺失或重复的锚点，先修正 HTML 再生成。同一源稿重跑会得到相同目录。

只改一项显示名称时，在 `params` 下写 `contents_titles: [{id: S3, title: Method}]`。它在重新生成目录后仍生效。要选取部分章节或调整顺序，可直接给出完整的 `params.contents`，如 `[{id: abstract1, title: Abstract}, {id: S3, title: Method}]`，阅读器优先使用这份目录。条目中的 `appendix: true` 会将对应章节放到附录分组。

### 预览与公开

**试两种讲法或版式。** 当作者说“先试”“做 A/B”时，Agent 先把当前网站的 Hugo 源和在用素材复制到仓库旁的私有目录。这样候选也带上工作区里尚未提交的作者改动。每个候选保留独立可编辑源。以下以 HuPER 为例，从网站仓库运行：

```sh
paper_work="$(cd .. && pwd)/paper-work"
mkdir -p "$paper_work"
paper_trial="$(mktemp -d "$paper_work/huper-review.XXXXXX")"
mkdir "$paper_trial/base"
rsync -rLR "hugo.toml" "CNAME" ".nojekyll" "style.css" "site.js" \
  "archetypes" "assets" "content" "layouts" "tools/slides-template.html" "$paper_trial/base/"
cp -R "$paper_trial/base" "$paper_trial/A"
cp -R "$paper_trial/base" "$paper_trial/B"
```

在 A、B 中各自编辑。从网站仓库用 `../.tools/hugo --source "$paper_trial/B" --buildDrafts --destination "$paper_trial/render-B"` 生成 B 的预览，A 同理。若网站增加了 Hugo 输入目录，一并复制。把候选名、可编辑路径和预览随本次改稿交给作者。

选原稿时沿用现有工作区即可。选 B 时，Agent 对照 `base` 与 `B`，只将作者选中的源文件差异和素材应用到当前工作区。同一个文件里后来新增的作者修改也要保留；有重叠时先核对该处。用合并后的实际阅读页核验目录、图和旧锚点。提交时按本次获准的差异暂存。

完成资料后运行 `hugo server --buildDrafts`。检查首页作者和会议标记、论文目录、正文小节跳转、图的原尺寸、外链及 BibTeX 下载。在手机宽度查看最长的表格和公式。对照原稿检查图表、定量结论和最后一节，避免将节选当成全文。

Agent 可将 Hugo 预览构建到一个临时目录，一次核对阅读页所有页内跳转、本地图片（含响应式尺寸）、PDF 与 BibTeX 等本地链接。下面以 HuPER 为例。

```sh
preview_dir="$(mktemp -d)"
../.tools/hugo --buildDrafts --minify --destination "$preview_dir"
python3 "tools/check-paper.py" "$preview_dir/paper/huper/index.html"
```

修订时先将上次验收的阅读页 `index.html` 留在临时目录。检查新版时加 `--previous "/private/work/previous-huper.html"`，可发现正文和目录同时改名后失效的旧锚点。作者可以重排、缩短目录或改显示名，保留原页面中被链接的目标及具名小节、图表的锚点即可。检查器从 Hugo 的 canonical 地址识别同源绝对链接，仅读取构建文件，站外来源另行核对。

公开前将该稿的 `draft` 设为 `false`，运行 `hugo --minify` 检查正式构建。项目现有发布方式是推送到 GitHub Pages 的 `main`。在获得本次发布授权后再提交和推送。仓库本身公开，私有稿、未发表实验和共享口令保存在仓库外。

## 修订已有论文

保留目录名和被链接的小节、图表 ID。新格式的稿件直接修改对应目录的正文、图片或引用文件。作者与外链只改该稿的 front matter。新版本需要重新核对图号、引文和版本标注。

AHA 和 HuPER 沿用已有结构。首页元数据在 `content/_index.md` 的 `publications`，阅读页参数和原图在 `content/paper/<slug>/`，导入的正文和目录在 `assets/papers/<slug>/`。其中 PDF 与 arXiv 链接沿用各自的版本号。

暂无网页阅读版、只有项目页的论文（如 Ocula）只在 `content/_index.md` 的 `publications` 加一条记录，首页和 `/paper/` 会同时列出。`project` 填项目页地址，`url`、`pdf`、`code`、`bibtex` 有则填。`figure` 指向 `assets/` 下的图，并写明 `figure_width` 和 `figure_height`；图不是 pipeline 时用 `figure_label` 说明它是什么（如 `overview`），放大按钮按此朗读。`summary` 是 `/paper/` 目录里的一句简介。标题链接依次取阅读页、`project`、`url`。

局部修订先用 `contents.json` 定位章节。图表可用 `rg -n -o '<figure id="[^"]+"'` 在该稿的 `body.html` 中查找。拿到 ID 后，只读这一处的可见文字及原稿行列。例如查看 HuPER 表 1 的实验条件、单位、表头和数值：

```sh
python3 "tools/paper-contents.py" "assets/papers/huper/body.html" --context S6.T1
```

同一命令可读取段落、公式、图注等已有 ID。每次最多显示 1600 个正文字符，超过时按提示追加 `--offset` 继续。核对表格优先选包含图注和脚注的外层 `figure`，修改只落到输出行列所指的源节点。
