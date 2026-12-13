# From reading notes to slides: a guide for an assistant

You turn a presenter's reading notes into a paper-reading deck. The presenter has read the papers and decided what
matters. Your part is wording, layout and checking. Read this page fully before you write a slide.

## Start with Thoughts.md

For a reading talk, the presenter can give three short answers in chat, in their notes or in the session's
`Thoughts.md`. Never require a second copy. Fill a new file from the answers already supplied. Label your
own suggested questions as suggestions. Keep slides, controls and generated examples in English. Keep private
drafting instructions out of the slides. Do not write speaker notes unless explicitly requested.

1. **What have I read?** Use the named readings in order. Match them to the papers and find the best original
   evidence. A named selection takes priority over the default board.
2. **What matters most?** Make this the through-line. Open with a concrete problem. Use a meaningful task or
   paper name as the kicker. Explain one finding per page. Cite the evidence and note its limits.
3. **What should we discuss?** End with the presenter's question and a specific observation that motivates it.
   Distinguish a research goal from a measured result. If the presenter has not given a view, ask a neutral question.

For revisions run `python3 -B "tools/meeting/reading.py" thoughts "DIR"`. Use the current page numbers returned
for changed sections. Comments belong to stable slots. A removed requirement is a reason to review the page,
not permission to undo hand edits. Read the current slide, check adjacent transitions and respect the requested
scope. Preserve figures, outlines and handwritten notes unless the instruction addresses them directly.
Do not silently expand a one-page edit to other pages. If splitting is needed in a full revision, retain the
original slot for the main point. Allocate a fresh slot and add a matching heading in Thoughts.md for the new page.

## What you are given

- **An existing reading workflow.** If the presenter names a Folio board or a Notion reading list, use the
  source workflow below. Otherwise use the blank note workflow.
- **A session folder**, private and outside the website repository. If there is none yet, start one from the
  repository root: `python3 tools/meeting/reading.py new DIR --title "…" --topic "…" --paper "Part=Paper" …`
- **Optional notes** in the session's `reading/` folder, in Notion or in chat. Use available material directly.
- **The papers**: a PDF path or an arXiv number in the note. Use the paper to check, not to add material.
- **Figure screenshots** in `figs/`, or pasted into the Notion page.

## From Folio or a Notion reading list

Read the vault contract and manifest. For an explicit Notion page, fetch the current body via the connector.
Keep the private Markdown snapshot outside the site. Preserve the heading order, questions and qualifications.
Use `reading.py new DIR --title "…" --folio VAULT` with `--notion FILE` for that snapshot. Without the file,
the command selects live `meeting` cards. Use `reading/sources.json` to locate the chosen cards and paper texts.
Read only the card section above `## Notes`. Never write to the vault or Notion. A missing `refined` stamp
means the card is provisional. Verify even a stamped claim against its source and comparison conditions.

The draft contains figure candidates. Inspect them. Prefer an original figure the presenter already chose in
the note or a previous session if it shows the relevant panel more clearly. Keep unrelated note material,
local paths, private links and preparation details out of projected text. Keep the source PDF page and figure
number in `brief.md`. Use a short linked arXiv ID on the slide.

For revisions, fetch the updated body and run `reading.py changes DIR --folio VAULT` with the same selection
mode. The report compares against creation time. Use the current slide text and speaker notes to decide what
still needs changing. Preserve hand edits, boxes, the original `slot` and unrelated pages. Keep the citation
on every slide that uses the source, including discussion slides. Allocate a fresh slot when splitting a page.

## What you hand back

1. `slides.md`, the only file of the deck you edit, and any figures you saved under `figs/`.
2. `brief.md` with one line per number shown: slide, number, where it is in the paper (table or figure, page),
   and the condition (backbone, benchmark, metric).
3. A short report in the chat: what you could not verify, which figures are still to come, which judgement lines
   you had to leave open.

## The page to aim for

One paper page makes **one claim with an original figure**. Add the presenter's judgement when available.
In `theme: paramecium`, use a short section name, a one-line question or finding, and one or two short lines
of explanation. A picture pair shares one explanation. Put setup above a wide method figure with
`layout: bottom`, or a question alongside a square figure with `layout: side`. On a dense paper, give each
independent finding its own page. Keep a discussion question legible without a picture if the comparison is
already clear. The classic layout uses the following conventions.

| Part | Rule |
|---|---|
| Kicker | `Paper · Part`, or `Backup · Paper`. |
| Headline | `Paper: what it does`, one line, at most 76 characters. A statement, not a slogan. |
| Figure | The paper's own figure, as large as the page allows. One is best; two when a mechanism and its evidence belong together. Never redraw a paper figure and never build a table of results. |
| Points | At most three, one line each (26 words), each opening with a bold label of two or three words. |
| Judgement | One line starting with `=>`. It is the presenter's own view and is drawn in red: what the result does not show, where it is weak, what to try next. |
| Outlines | `box=` on the part of the figure a point talks about, two per figure at most. |
| Numbers | Always with their baseline and unit, as in `42.0 → 47.5%`. Four per page at most. |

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
- In Paramecium body text, use `[text]{.blue}` for a key mechanism or cue and `[text]{.red}` for a cost,
  counterexample or open question. Keep each accent short. One or two per page usually suffice.
  Both are already bold. Keep `**bold**` for neutral emphasis and use only one style per phrase.
- Other inline styles include `[text]{.muted}` and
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
   | 随手记 | Keep private in the reading material. |

   If a note gives no judgement, omit the judgement line and mention the open point in your handoff.
3. **Check every number against the paper**: the value, what it measures, and what it is compared with. A number you
   cannot find is removed or reported, never kept in silence. Correct a number in the presenter's own notes only
   with a line in your report.
4. **Run `python3 -B "tools/meeting/reading.py" check "DIR" --strict`**. Resolve missing images from the supplied
   material. Retain one main point and keep supporting details in `brief.md`. Split genuinely independent findings.
5. **Export** with `python3 -B "tools/meeting/reading.py" build "DIR" --strict`. For local edits add
   `--only-slide 3` (repeat per affected page). Use the same interpreter and image encoding as the baseline.
   Thumbnail generation uses a separate browser. Follow the environment's approval rules. For a browser-free
   draft use `--no-previews`. Inspect changed slides and neighbors in the built-in browser at 1280 × 720 and
   390 px wide. Check notes, annotations and sources. Fix overflow at source before handing back.
6. **Record and report**. Re-read the pending directions. Only after addressing them all run
   `python3 -B "tools/meeting/reading.py" thoughts "DIR" --record`. Return the Thoughts.md and report.html links,
   the actual changed pages and any unresolved evidence. No publishing without authorization.

In `reading.py watch DIR`, press I for Ideas or E for Edit slide. Save with Cmd+S or Ctrl+S.
Existing private speaker notes stay in the source and are never sent to either editor.
The presenter can also paste screenshots and draw outlines with Alt-drag.

## If the notes are in Notion

With a Notion connector, search for the page by the paper's name inside the database or page the presenter names,
and fetch it. For standalone notes, save the text unchanged to `reading/<paper>.md`. For a reading list,
use the source workflow above. Resolve selected Notion image references with the connector and keep the original
files in `figs/`. Without a connector, work from an available Markdown export.

## Limits

- Session folders are private. Do not commit them, and do not publish or seal a deck unless asked to.
- During a deck job, leave the files in `tools/` alone.
- Speaker notes the presenter wrote stay as they are, except for a wrong number.
- Reproduce a paper's figure only as the presenter's own screenshot, with the source in the footer.
