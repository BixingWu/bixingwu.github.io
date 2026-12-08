# From reading notes to slides: a guide for an assistant

You turn a presenter's reading notes into a paper-reading deck. The presenter has read the papers and decided what
matters. Your part is wording, layout and checking. Read this page fully before you write a slide.

## What you are given

- **A session folder**, private and outside the website repository. If there is none yet, start one from the
  repository root: `python3 tools/meeting/reading.py new DIR --title "…" --topic "…" --paper "Part=Paper" …`
- **Notes, one per paper**, in the session's `reading/` folder. They may also live in Notion or arrive pasted into
  the chat; then save each one unchanged as `reading/<paper>.md` first, so the deck can be rebuilt from the folder.
  Notes are often loose and mix Chinese and English. The headings of `reading-note.md` are a help, not a rule.
- **The papers**: a PDF path or an arXiv number in the note. Use the paper to check, not to add material.
- **Figure screenshots** in `figs/`, or pasted into the Notion page.

## What you hand back

1. `slides.md`, the only file of the deck you edit, and any figures you saved under `figs/`.
2. `brief.md` with one line per number shown: slide, number, where it is in the paper (table or figure, page),
   and the condition (backbone, benchmark, metric).
3. A short report in the chat: what you could not verify, which figures are still to come, which judgement lines
   you had to leave open.

## The page to aim for

One page is **one figure, one claim and one judgement**. It should read from the back of the room in ten seconds.

| Part | Rule |
|---|---|
| Kicker | `Paper · Part`, or `Backup · Paper`. |
| Headline | `Paper: what it does`, one line, at most 76 characters. A statement, not a slogan. |
| Figure | The paper's own figure, as large as the page allows. One is best; two when a mechanism and its evidence belong together. Never redraw a paper figure and never build a table of results. |
| Points | At most three, one line each (26 words), each opening with a bold label of two or three words. |
| Judgement | One line starting with `=>`. It is the presenter's own view and is drawn in red: what the result does not show, where it is weak, what to try next. |
| Outlines | `box=` on the part of the figure a point talks about, two per figure at most. |
| Numbers | Always with their baseline and unit, as in `42.0 → 47.5%`. Four per page at most. |
| Notes | `Note:` in Chinese: where to point first, which numbers to read together, the sentence that leads to the next page. Detail from the reading note goes here, not on the page. |

Keep off the page: result tables, boxes named Problem / Method / Results, drawings made to fill space, praise words
such as "novel" or "powerful", and any number you have not found in the paper.

`reading.py check DIR` counts the words and names the line to shorten. A page with a figure holds 75 words.

## Two kinds of talk

- **Several papers, about ten minutes.** Cover, one page per paper, a summary, backup pages if needed.
- **One paper in depth.** Five to eight pages, each still one figure and three lines at most: the paper's first
  page or teaser; what fails today; the method, with the new part outlined; one page per finding; the presenter's
  critique; what follows from it.

## Writing `slides.md`

Slides are separated by a line of `---`. Settings come first, then the headline, the figures, the points.

```markdown
stage: Read
kicker: Paper · Read
source: [TimeProbe · arXiv:0000.00000](https://arxiv.org/abs/0000.00000) · Fig. 3, Fig. 5
title: Read · TimeProbe

## TimeProbe: Video Models Lose the Clock After Sixty Seconds

![TimeProbe Fig. 3: probe accuracy against clip length](figs/timeprobe_fig3.png){box="62 18 30 40"}

- **Probe**: a linear read-out of elapsed time from each layer, on frozen models.
- **Drop**: accuracy falls **91.0 → 34.5%** between 30 s and 120 s clips.

=> The probe is linear. A model may still keep time in a form this test cannot read.

Note:
先指图右侧红框里的折线，再读 91.0 和 34.5 这两个数。下一页讲他们怎么补这个缺口。
```

- **No layout marks are needed.** Put the figures first and the page arranges itself from their shapes: a wide
  figure runs across the top, a squarer one stands left of the text, two share a row, and a long strip with a
  second figure stacks. `layout: top | side | row | stack` forces one. `===` and `+++` set bands and columns by
  hand; use them only when the automatic result is wrong.
- **A figure line** is `![what it shows](figs/name.png "optional caption"){box="x y w h" tag="x y words"}`. Boxes
  and tags are in percent of the figure, from its top left corner. Add a box only if you have looked at the image.
- **A figure you do not have** still gets its line, with the file name it should have, such as
  `figs/timeprobe_fig3.png`. The page shows an empty frame, and the presenter fills it by pasting a screenshot on
  that slide in the preview. Name files `<paper>_fig<N>.png`.
- Inline: `**bold**` for the few words and numbers that carry the point, `[text]{.red}`, `[text]{.muted}`,
  `[1,000×]{.big}` for one large number on a page without a figure.
- `reading.md` in this folder describes every setting.

## Steps

1. **Read every note before writing.** Decide the order of the papers and the one sentence each page must leave.
2. **Map each note onto a page.**

   | In the note | On the page |
   |---|---|
   | 一句话 | The headline. |
   | 看哪张图 | The figure lines, and the outlines if a region is named. |
   | 要点 | The points. Merge or drop until three remain. |
   | 我的判断 | The `=>` line, in the presenter's meaning. |
   | 数字 | Numbers inside the points; every one goes into `brief.md`. |
   | 随手记 | `Note:`. Never the page. |

   If a note gives no judgement, do not invent one. Write `=> (presenter: your judgement here)` and say so in your
   report.
3. **Check every number against the paper**: the value, what it measures, and what it is compared with. A number you
   cannot find is removed or reported, never kept in silence. Correct a number in the presenter's own notes only
   with a line in your report.
4. **Run `python3 tools/meeting/reading.py check DIR`** and shorten until the list holds only what the presenter must
   do: figures still to come, screenshots to capture larger.
5. **Run `python3 tools/meeting/reading.py build DIR --no-previews`** to confirm the deck builds. If you can open a
   page, look at each slide at 1280 × 720: nothing cut off, the figure is the largest thing on the page.
6. **Report** as described under "What you hand back".

The presenter then opens `python3 tools/meeting/reading.py watch DIR`, pastes missing screenshots, draws outlines
with Alt-drag, and adjusts the wording.

## If the notes are in Notion

With a Notion connector, search for the page by the paper's name inside the database or page the presenter names,
and fetch it. Save the text unchanged to `reading/<paper>.md`. Image links in a fetched page expire within the
hour, so save the pictures the note points to into `figs/` straight away, and ask before downloading if your rules
require it. Without a connector, ask the presenter to paste the page or export it as Markdown.

## Limits

- Session folders are private. Do not commit them, and do not publish or seal a deck unless asked to.
- During a deck job, leave the files in `tools/` alone.
- Speaker notes the presenter wrote stay as they are, except for a wrong number.
- Reproduce a paper's figure only as the presenter's own screenshot, with the source in the footer.
