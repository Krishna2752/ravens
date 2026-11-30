# Huginn & Muninn

A daily report from Odin's two ravens, published as a website you can install as an Android app.

- **Huginn** (Thought) brings back today's news on history, culture and geopolitics.
- **Muninn** (Memory) explains each story: what happened yesterday, the backstory, the historical precedent, and a timeline. Muninn also adds "On this day".
- **Exam modes** (switch at the top of the stories): **UPSC GS** and **FSOT** add syllabus tags, an India or US policy angle, what to revise, facts to remember, practice questions, and a daily India desk or Washington desk.
- **Muninn's weekly review** (`review.html`) re-quizzes you on the past 7 days of questions, with the ones you missed first. Answers are saved on your phone.

## How the daily update works
1. Each morning a **Claude Code scheduled task** (on your Claude subscription, with no API key) follows [ravens/DAILY.md](ravens/DAILY.md). It runs the agents in `.claude/agents/`, writes `ravens/data/<date>.json`, checks it with `ravens/validate.mjs`, and pushes it to a `claude/…` branch.
2. **GitHub Actions** (free) moves the report to `main` (`ingest.yml`), then builds and publishes the site and app to GitHub Pages (`deploy.yml`).
3. The app picks up the new report the next time you open it, and keeps the last one for reading offline.

## One-time setup
1. **Create a GitHub repository** and push this folder to it. The easiest way is to install the GitHub CLI (`winget install GitHub.cli`), run `gh auth login`, and let Claude create and push the repo.
2. In the repository, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. **Connect GitHub to Claude Code on the web**: install the Claude GitHub App on the repository, or run `/web-setup`.
4. **Create the scheduled task** (`/schedule` in Claude Code): daily, with network access set to **Full**, and the prompt `Follow ravens/DAILY.md. Time zone: <yours>.`

## Install on Android (Redmi / HyperOS)
1. Open the site's link (`https://<username>.github.io/<repo>/`) in **Chrome**.
2. Tap **Install the Ravens app** at the bottom of the page, or use Chrome's ⋮ menu → **Add to home screen** → **Install**.
3. On Xiaomi phones, if no icon appears, go to **Settings → Apps → Manage apps → Chrome → Other permissions** and allow **Home screen shortcuts**, then install again.

The app opens full-screen from its own icon. Long-press the icon for a shortcut straight to the weekly review.

## Local commands
```
node ravens/build.mjs                          # rebuild site/ from saved reports
node ravens/validate.mjs ravens/data/<date>.json   # check a report
npx serve site                                 # preview at http://localhost:3000 (the app features need http, not file://)
```

## Optional: API-key mode
`ravens/fly.mjs` and the manual `api-fly.yml` workflow run the same pipeline through the Anthropic API instead of the scheduled task. This needs an `ANTHROPIC_API_KEY` secret and pay-as-you-go billing.
