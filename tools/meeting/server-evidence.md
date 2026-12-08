# 从服务器整理组会

第一次给 Agent 项目名、本机 SSH 别名和服务器上的结果目录。以后可以直接说「给这个项目开新场，讲最近的同预算实验，六分钟」。你也可以点名一个 run、沿用某条基线、排除尚未完成的任务，或要求先看提纲。现有训练程序和目录结构可以照常使用。

作者给项目定了长期口径时，Agent 可在私有项目的 `project.md` 记下指标定义、常用对照或要保密的结果。新场沿用这些约定。只适用于本次的时长、取舍和待补实验记入该场的 `brief.md`。判断「上次以来」时，优先选择作者实际讲过的场次或材料包。

## 绑定项目与开新场

以下命令由 Agent 从网站仓库运行。示例中的项目名、SSH 别名、结果目录和场次名均替换为作者指定的值。项目保存在网站仓库旁的私有工作区。

```sh
project="../meeting-work/ExampleProject"
session="$project/week-02"
python3 "tools/meeting/server_evidence.py" bind "$project" \
  --host "research-server" --root "/research/example/results"
python3 "tools/meeting/build_deck.py" new "$session" \
  --title "ExampleProject" --focus "Compare the new model with its matched baseline."
```

绑定会在本机项目目录写入 `server-source.json`，只记录 SSH 别名和结果根目录。执行取材时才连接服务器。同项目下一期沿用绑定，另建场次目录。本机需要能通过该别名非交互登录，且已识别主机密钥。远端使用 Python 3 读取结果目录。实验来源可能分布在两处，例如论文在本机、最新评测在服务器。把本机目录交给新场的 `--source`，服务器材料按下节选取。

绑定真实结果目录的绝对路径。扫描会跳过软链接、隐藏项、模型权重和缓存。通常一个实验项目的评测输出目录就足够。单个文件的收取上限为 64 MiB，大型媒体可选择已导出的关键帧或短片。对仍在写入的汇总文件，等该次评测落盘后重新扫描和收取。

## 在清单里选证据

首次用 `scan` 查看候选路径、大小和修改时间。如果有上次取材的场次，以它的最近一次材料包为参照找变化，也可将 `--since` 指向具体材料包。`scan` 依据相对路径、大小和修改时间发现变化。实验是否完成以评测汇总、状态记录或实际样本数为准。

```sh
python3 "tools/meeting/server_evidence.py" scan "$project"
# 下一期只看与既有场次的差异
python3 "tools/meeting/server_evidence.py" scan "$project" --since "$project/week-01"
# 候选很多时先读评测汇总，按需翻页
python3 "tools/meeting/server_evidence.py" scan "$project" --match "*/metrics.csv" --limit 20 --offset 0
```

先按这次要回答的问题挑选实验。讲方法改动就取原图、设置和同条件基线。讲最近进展就挑有结论的汇总表，以及能解释一个异常的曲线或样例。根据服务器实际返回的相对路径收取文件。例如要判断一个改动是否有效，指标和两侧配置应一起落到本场。

```sh
python3 "tools/meeting/server_evidence.py" collect "$project" "$session" \
  "baseline/metrics.csv" "baseline/config.json" \
  "new-run/metrics.csv" "new-run/config.json" "new-run/comparison.png"
```

命令返回本场的 `evidence/<id>/` 材料包。`files/` 按远端相对路径保存选中的文件，`sources.json` 记录取材时间、SSH 来源、文件路径和 SHA-256，`inventory.json` 保存当时的候选元数据，供下一期比较。同场再次收取变化的结果或增补配置时会产生独立材料包，相同选择、内容及元数据可复用同一包。

## 从原表到演示

1. 从所选材料包的 `files/` 读取指标和配置。按指标名、单位、数据切分、模型版本、预算以及影响结论的种子或样本数核对比较条件。仍在运行的任务可介绍已覆盖范围。缺少同条件基线时标注待补对照。
2. 把每个拟讲判断连回具体材料。私有 `brief.md` 可写「结果页用 `evidence/<id>/files/new-run/metrics.csv` 的 `split=validation` 行、`accuracy` 列，同包基线取同名切分，文件指纹见 `evidence/<id>/sources.json`」。将 `<id>` 换成实际采集回执里的目录名。单元格有派生差值时记下参照和减法方向。演示里只保留读者需要的条件、单位和出处。
3. 先给提纲时，列出每页要说明的判断、依据和仍待补齐的材料。要求完整演示时，从本场来源生成英文 Web Slides，检查投屏、手机和 Notes。只读过但这次未讲的实验，可在 brief 留下 run 名与原因，下期仍可通过完整清单选取。
4. 交付可编辑源稿与本机预览。需要共享时沿用现有加密发布流程，真实服务器路径、原始指标和 SSH 绑定都留在私有工作区。[组会制作与发布](../slides.md)
