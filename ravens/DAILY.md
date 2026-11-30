# Daily raven run (playbook for the scheduled task)

You are producing today's Huginn & Muninn report. Follow these steps exactly. Use the agents in `.claude/agents/`. Keep every agent inside its search budget.

## 0. Date
Today's date is the date in the time zone given in the task prompt (default UTC). Call it TODAY (YYYY-MM-DD). If `ravens/data/TODAY.json` already exists, stop: today's report is done.

## 1. Huginn (first, alone)
Run the `huginn` agent with TODAY. It returns `{overview, stories[7], threads_to_watch, notes}`.

## 2. In parallel, in a single message, launch all five:
- `muninn`: pass Huginn's numbered stories. It returns, per story, `{story, yesterday, backstory, precedent, timeline[{date,event}], sources}`, plus `overview`, `on_this_day {year, event, why_it_matters}` and `notes`.
- `upsc-lens`: pass Huginn's numbered stories (headline + summary).
- `fsot-lens`: pass the same.
- `india-desk`
- `washington-desk`

If one fails, carry on without it. The page handles missing parts.

## 3. Odin's counsel (you write this)
From Huginn and Muninn only, write:
- `overview`: one paragraph of 4–5 sentences on the pattern linking today's stories
- `omens`: 3–4 items `{title, detail}`, each naming the stories it connects
- `method`: "Huginn searched today's news first. Muninn then flew one memory flight per story, in parallel, to find what led up to it, while the UPSC and FSOT researchers wrote exam lenses and desks. Odin's counsel combines both ravens' reports. The ravens use live web search, so check early figures against the linked sources."

Use only facts that appear in the reports.

## 4. Write `ravens/data/TODAY.json`
```json
{
  "date": "TODAY",
  "generated_at": "<ISO timestamp>",
  "huginn": {"date": "TODAY", "overview": "", "stories": [], "threads_to_watch": [], "notes": ""},
  "muninn": {"date": "<yesterday>", "overview": "", "on_this_day": {}, "memories": [], "notes": ""},
  "exam": {
    "upsc": {"lenses": [], "desk": [], "notes": "<india-desk notes>"},
    "fsot": {"lenses": [], "desk": [], "notes": "<washington-desk notes>"}
  },
  "counsel": {"overview": "", "omens": [], "method": ""}
}
```
Write public-facing text: no "I couldn't find…". Turn agent caveats into plain notes such as "Coverage for 29 November was thin, so…".

## 5. Check and publish
1. Run `node ravens/validate.mjs ravens/data/TODAY.json`. Fix anything it reports and run it again until it passes.
2. Run `node ravens/build.mjs` to make sure the site builds.
3. Commit only `ravens/data/TODAY.json` with the message `Ravens' report for TODAY` and push. Don't commit `site/`.

GitHub Actions moves the report to `main` and publishes the site and app.
